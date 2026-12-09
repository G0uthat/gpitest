using System.Diagnostics;
using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Drawing;
using System.Windows.Forms;

namespace GpiUpdater;

internal static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        if (args.Contains("--self-test")) return SelfTest();
        using var mutex = new Mutex(true, @"Local\GPI_ERCON_GPS_Updater", out bool first);
        if (!first) return 0;
        ApplicationConfiguration.Initialize();
        try { Application.Run(new Launcher()); return 0; }
        catch (Exception e) { MessageBox.Show(e.Message, "GPI Updater", MessageBoxButtons.OK, MessageBoxIcon.Warning); return 1; }
    }

    static int SelfTest()
    {
        try {
            void Check(bool ok) { if (!ok) throw new Exception("Launcher test failed"); }
            Check(UpdateService.Parse("v5.5.0-beta.3")!.Value.CompareTo(UpdateService.Parse("5.5.0-beta.2")!.Value) > 0);
            Check(UpdateService.Parse("5.5.0")!.Value.CompareTo(UpdateService.Parse("5.5.0-beta.9")!.Value) > 0);
            Check(UpdateService.Parse("5.4.9")!.Value.CompareTo(UpdateService.Parse("5.5.0-beta.2")!.Value) < 0);
            Check(UpdateService.Parse("GPI") is null && UpdateService.Parse("v5.5.0-rc.1") is null);
            Check(UpdateService.ValidDigest("sha256:" + new string('a',64)));
            Check(!UpdateService.ValidDigest("sha256:" + new string('z',64)));
            Check(UpdateService.AssetUrl("5.5.0-beta.3").Host == "github.com");
            var appearance=Appearance.Load();
            Check(appearance["bg"].ToArgb()!=appearance["text"].ToArgb());
            foreach(var company in new[]{"gpi","ercon","gps"}) {
                using var logo=Appearance.Logo(company);
                Check(logo is not null && logo.Width>0);
            }
            return 0;
        } catch { return 1; }
    }
}

internal readonly record struct ReleaseVersion(int Major,int Minor,int Patch,int? Beta) : IComparable<ReleaseVersion>
{
    public int CompareTo(ReleaseVersion o) {
        int c=Major.CompareTo(o.Major); if(c!=0)return c;
        c=Minor.CompareTo(o.Minor); if(c!=0)return c;
        c=Patch.CompareTo(o.Patch); if(c!=0)return c;
        if(Beta==null)return o.Beta==null?0:1;
        if(o.Beta==null)return -1;
        return Beta.Value.CompareTo(o.Beta.Value);
    }
    public override string ToString()=> $"{Major}.{Minor}.{Patch}" + (Beta is int n?$"-beta.{n}":"");
}

internal sealed record UpdateOffer(string Version,long Size,string Digest);
internal static class UpdateService
{
    internal const string Releases="https://github.com/G0uthat/gpitest/releases";
    static readonly HttpClient Http=new(new HttpClientHandler { AllowAutoRedirect=true, AutomaticDecompression=DecompressionMethods.None }) { Timeout=Timeout.InfiniteTimeSpan };
    static UpdateService() { Http.DefaultRequestHeaders.UserAgent.ParseAdd("GPI-Updater/1.0"); }
    internal static ReleaseVersion? Parse(string? value) {
        var m=Regex.Match(value??"", @"^v?(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(?:-beta\.(0|[1-9]\d{0,5}))?$", RegexOptions.CultureInvariant);
        if(!m.Success)return null;
        return new(int.Parse(m.Groups[1].Value),int.Parse(m.Groups[2].Value),int.Parse(m.Groups[3].Value),m.Groups[4].Success?int.Parse(m.Groups[4].Value):null);
    }
    internal static bool ValidDigest(string? value)=>Regex.IsMatch(value??"", @"^sha256:[a-fA-F0-9]{64}$");
    internal static string AssetName(string version)=>"GPI-ERCON-Gestion-Setup-"+version+".exe";
    internal static Uri AssetUrl(string version)=>new($"{Releases}/download/v{version}/{AssetName(version)}");

    internal static async Task<UpdateOffer?> CheckAsync(ReleaseVersion installed,CancellationToken token) {
        using var req=new HttpRequestMessage(HttpMethod.Get,"https://api.github.com/repos/G0uthat/gpitest/releases?per_page=50");
        req.Headers.Accept.ParseAdd("application/vnd.github+json");
        using var response=await Http.SendAsync(req,HttpCompletionOption.ResponseHeadersRead,token);
        response.EnsureSuccessStatusCode();
        using var stream=await response.Content.ReadAsStreamAsync(token);
        using var doc=await JsonDocument.ParseAsync(stream,cancellationToken:token);
        var candidates=new List<(ReleaseVersion Version, JsonElement Data)>();
        foreach(var r in doc.RootElement.EnumerateArray()) {
            if(r.GetProperty("draft").GetBoolean())continue;
            var v=Parse(r.GetProperty("tag_name").GetString());
            if(v is not ReleaseVersion ver || ver.CompareTo(installed)<=0)continue;
            bool pre=r.GetProperty("prerelease").GetBoolean();
            if(pre!=(ver.Beta!=null) || (installed.Beta==null && pre))continue;
            candidates.Add((ver,r));
        }
        if(candidates.Count==0)return null;
        var best=candidates.OrderByDescending(x=>x.Version).First();
        string version=best.Version.ToString();
        foreach(var a in best.Data.GetProperty("assets").EnumerateArray()) {
            if(a.GetProperty("name").GetString()!=AssetName(version))continue;
            if(a.GetProperty("browser_download_url").GetString()!=AssetUrl(version).AbsoluteUri)continue;
            if(a.GetProperty("state").GetString()!="uploaded")continue;
            long size=a.GetProperty("size").GetInt64();
            string? digest=a.TryGetProperty("digest",out var hash)?hash.GetString():null;
            if(size<=0 || size>1_000_000_000 || !ValidDigest(digest))break;
            return new(version,size,digest!);
        }
        throw new InvalidDataException("La nueva Release aún no tiene un instalador verificable. Puedes consultar GitHub o abrir la versión instalada.");
    }

    internal static async Task<string> DownloadAsync(UpdateOffer offer,IProgress<int> progress,CancellationToken token) {
        string dir=Path.Combine(Path.GetTempPath(),"GPI-Updates",Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        string path=Path.Combine(dir,AssetName(offer.Version));
        try {
            using var response=await Http.GetAsync(AssetUrl(offer.Version),HttpCompletionOption.ResponseHeadersRead,token);
            response.EnsureSuccessStatusCode();
            using var input=await response.Content.ReadAsStreamAsync(token);
            using var hash=IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            long total=0; byte[] buffer=new byte[128*1024];
            await using(var output=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None,buffer.Length,true)) {
                int n; while((n=await input.ReadAsync(buffer.AsMemory(),token))>0) {
                    total+=n; if(total>offer.Size)throw new InvalidDataException("Tamaño inesperado.");
                    hash.AppendData(buffer,0,n); await output.WriteAsync(buffer.AsMemory(0,n),token);
                    progress.Report((int)(total*100/offer.Size));
                }
            }
            var actual=Convert.ToHexString(hash.GetHashAndReset());
            if(total!=offer.Size || !string.Equals("sha256:"+actual,offer.Digest,StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("La integridad del instalador no coincide. No se abrirá.");
            // Preserve Windows' normal internet-download security warnings.
            File.WriteAllText(path+":Zone.Identifier","[ZoneTransfer]\r\nZoneId=3\r\n");
            return path;
        } catch { try{Directory.Delete(dir,true);}catch{} throw; }
    }
}

internal sealed class Launcher : Form
{
    readonly Appearance appearance=Appearance.Load();
    readonly Label stateLabel=new();
    readonly Label status=new(), details=new(), versionLabel=new();
    readonly ThemedProgress progress;
    readonly Button primary=new ThemeButton(), secondary=new ThemeButton(), retry=new ThemeButton(), releases=new ThemeButton();
    readonly string root=AppContext.BaseDirectory;
    readonly CancellationTokenSource lifetime=new();
    ReleaseVersion installed;
    UpdateOffer? offer;
    bool busy, launching;
    string? downloaded;

    internal Launcher() {
        progress=new ThemedProgress(appearance);
        Text="GPI ERCON GPS | Actualizador"; StartPosition=FormStartPosition.CenterScreen;
        AutoScaleDimensions=new SizeF(96,96);AutoScaleMode=AutoScaleMode.Dpi;
        ClientSize=new Size(660,366); FormBorderStyle=FormBorderStyle.None;
        MaximizeBox=false;BackColor=appearance["bg"];ForeColor=appearance["text"];Font=new Font("Segoe UI",10);
        DoubleBuffered=true;
        var bar=new Panel(){BackColor=appearance["surface"]};bar.SetBounds(1,1,658,44);
        var brand=new Label(){Text="GPI  /  ERCON  /  GPS",Font=new Font("Segoe UI",10,FontStyle.Bold),ForeColor=appearance["text"],AutoSize=true,Location=new Point(16,12)};
        var section=new Label(){Text="ACTUALIZADOR",ForeColor=appearance["muted"],Font=new Font("Segoe UI",8,FontStyle.Regular),AutoSize=true,Location=new Point(190,14)};
        var minimize=new Button();var close=new Button();
        Setup(minimize,"—",572,4,40,false);Setup(close,"×",614,4,40,false);
        minimize.AccessibleName="Minimizar";close.AccessibleName="Cerrar";
        minimize.FlatAppearance.BorderSize=0;close.FlatAppearance.BorderSize=0;
        close.FlatAppearance.MouseOverBackColor=appearance["danger"];
        minimize.Click+=(_,_)=>WindowState=FormWindowState.Minimized;close.Click+=(_,_)=>Close();
        bar.Controls.AddRange([brand,section,minimize,close]);
        bar.MouseDown+=(_,e)=>Appearance.Drag(this,e);
        brand.MouseDown+=(_,e)=>Appearance.Drag(this,e);section.MouseDown+=(_,e)=>Appearance.Drag(this,e);
        var title=new Label(){Text="Gestión administrativa",Font=new Font("Segoe UI",19,FontStyle.Bold),AutoSize=true,Location=new Point(26,66)};
        versionLabel.SetBounds(28,105,600,23);versionLabel.ForeColor=appearance["muted"];
        int logoX=432;
        foreach(string company in new[]{"gpi","ercon","gps"}){
            var logo=new PictureBox(){Image=Appearance.Logo(company),SizeMode=PictureBoxSizeMode.Zoom,AccessibleName=company.ToUpperInvariant()};
            logo.SetBounds(logoX,66,62,32);logoX+=66;
            logo.Disposed+=(_,_)=>logo.Image?.Dispose();Controls.Add(logo);
        }
        var panel=new Panel(){BackColor=appearance["surface"]};panel.SetBounds(26,140,608,145);
        panel.Paint+=(_,e)=>{using var pen=new Pen(appearance["border"]);e.Graphics.DrawRectangle(pen,0,0,panel.Width-1,panel.Height-1);};
        stateLabel.Text="COMPROBACIÓN DE VERSIÓN";stateLabel.Font=new Font("Segoe UI",8,FontStyle.Bold);stateLabel.ForeColor=appearance["primary"];stateLabel.SetBounds(16,12,576,20);
        status.SetBounds(16,35,576,29);status.Font=new Font("Segoe UI",13,FontStyle.Bold);
        details.SetBounds(16,70,576,46);details.ForeColor=appearance["muted"];
        progress.BackColor=appearance["surface"];progress.SetBounds(16,124,576,7);progress.Style=ProgressBarStyle.Marquee;
        panel.Controls.AddRange([stateLabel,status,details,progress]);
        Setup(primary,"Comprobando…",26,299,230,true);
        Setup(secondary,"Abrir versión actual",266,299,178,false);
        Setup(retry,"Reintentar",454,299,180,false);
        Setup(releases,"Ver Releases",26,339,120,false);
        releases.Height=22;releases.FlatAppearance.BorderSize=0;releases.ForeColor=appearance["muted"];
        var footer=new Label(){Text="Canal de actualizaciones · GitHub",TextAlign=ContentAlignment.MiddleRight,ForeColor=appearance["muted"],Font=new Font("Segoe UI",8)};footer.SetBounds(310,339,324,22);
        Controls.AddRange([bar,title,versionLabel,panel,primary,secondary,retry,releases,footer]);
        Paint+=(_,e)=>{using var pen=new Pen(appearance["border-strong"]);e.Graphics.DrawRectangle(pen,0,0,ClientSize.Width-1,ClientSize.Height-1);};
        primary.Click+=async (_,_)=>await PrimaryAction();
        secondary.Click+=(_,_)=>OpenApp();
        retry.Click+=async (_,_)=>await Check();
        releases.Click+=(_,_)=>OpenLink();
        Shown+=async (_,_)=>{
            try {
                installed=UpdateService.Parse(File.ReadAllText(Path.Combine(root,"gpi-version.txt")).Trim())??throw new InvalidDataException("Versión local inválida.");
                versionLabel.Text="Actualizador independiente  •  "+installed;
                await Check();
            } catch(Exception e) { ShowFailure("No se pudo leer la versión",e.Message); retry.Enabled=false; primary.Enabled=false; }
        };
        FormClosing+=(_,_)=>lifetime.Cancel();
    }
    void Setup(Button b,string text,int x,int y,int width,bool main) {
        b.Text=text;b.SetBounds(x,y,width,34);b.FlatStyle=FlatStyle.Flat;
        b.FlatAppearance.BorderColor=appearance["border-strong"];b.FlatAppearance.BorderSize=main?0:1;
        b.BackColor=appearance[main?"primary":"surface"];b.ForeColor=appearance[main?"primary-text":"text"];
        b.FlatAppearance.MouseOverBackColor=appearance[main?"primary-hover":"hover"];b.FlatAppearance.MouseDownBackColor=appearance[main?"primary-hover":"selected"];
        b.Font=new Font("Segoe UI",9,FontStyle.Regular);b.Cursor=Cursors.Hand;
    }
    void SetBusy(bool value) {busy=value;primary.Enabled=!value;secondary.Enabled=!value;retry.Enabled=!value;releases.Enabled=!value;}
    void ShowFailure(string heading,string message) {
        if(IsDisposed || lifetime.IsCancellationRequested)return;
        SetBusy(false);stateLabel.Text="REVISAR CONEXIÓN O INSTALACIÓN";stateLabel.ForeColor=appearance["warning"];status.Text=heading;details.Text=message;progress.Style=ProgressBarStyle.Blocks;progress.Value=0;
        primary.Text="Reintentar";retry.Enabled=true;offer=null;downloaded=null;
    }
    async Task Check() {
        if(busy)return;
        SetBusy(true);offer=null;downloaded=null;stateLabel.Text="COMPROBACIÓN DE VERSIÓN";stateLabel.ForeColor=appearance["primary"];status.Text="Comprobando actualizaciones";
        details.Text="Consultando el canal de versiones en GitHub…";progress.Style=ProgressBarStyle.Marquee;
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);timeout.CancelAfter(TimeSpan.FromSeconds(12));
        try {
            offer=await UpdateService.CheckAsync(installed,timeout.Token);
            if(IsDisposed||lifetime.IsCancellationRequested)return;
            SetBusy(false);progress.Style=ProgressBarStyle.Blocks;progress.Value=100;
            if(offer==null) {
                stateLabel.Text="TODO AL DÍA";stateLabel.ForeColor=appearance["success"];status.Text="Tu aplicación está actualizada";details.Text="Abriendo GPI ERCON GPS…";primary.Text="Abrir aplicación";
                await Task.Delay(600,lifetime.Token);if(!IsDisposed)OpenApp();
            } else {
                stateLabel.Text="ACTUALIZACIÓN DISPONIBLE";stateLabel.ForeColor=appearance["primary"];status.Text="Nueva versión "+offer.Version;details.Text=$"Instalada: {installed}. Descarga: {offer.Size/1048576.0:F1} MB. Puedes actualizar o continuar por ahora.";
                primary.Text="Descargar actualización";progress.Value=0;
            }
        } catch(OperationCanceledException) {ShowFailure("Sin conexión o tiempo agotado","Puedes reintentar o abrir la versión actual sin perder tus datos.");}
        catch {ShowFailure("No se pudo verificar la Release","La versión instalada sigue disponible. Consulta GitHub o reintenta.");}
    }
    async Task PrimaryAction() {
        if(busy)return;
        if(downloaded!=null) {OpenFolder();return;}
        if(offer==null) {await Check();return;}
        var selected=offer;
        if(MessageBox.Show("Descargar el instalador desde GitHub y comprobar su SHA-256. Para instalarlo tendrás que autorizar la instalación normal de Windows. ¿Continuar?","Nueva versión",MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes)return;
        SetBusy(true);stateLabel.Text="DESCARGA EN CURSO";stateLabel.ForeColor=appearance["primary"];status.Text="Descargando "+selected.Version;details.Text="Verificando tamaño e integridad del archivo.";progress.Style=ProgressBarStyle.Blocks;progress.Value=0;
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);timeout.CancelAfter(TimeSpan.FromMinutes(15));
        try {
            downloaded=await UpdateService.DownloadAsync(selected,new Progress<int>(n=>{if(!IsDisposed)progress.Value=Math.Clamp(n,0,100);}),timeout.Token);
            if(IsDisposed||lifetime.IsCancellationRequested)return;
            SetBusy(false);progress.Value=100;stateLabel.Text="INTEGRIDAD VERIFICADA";stateLabel.ForeColor=appearance["success"];status.Text="Instalador verificado";details.Text="Abre la carpeta, cierra el actualizador e instala normalmente. Después inicia GPI otra vez.";
            primary.Text="Abrir instalador (carpeta)";retry.Enabled=false;
        } catch {ShowFailure("Descarga no completada","No se ejecutó ningún archivo. Puedes reintentar o abrir la versión instalada.");}
    }
    void OpenApp() {
        if(launching||busy)return;
        try {
            string exe=Path.Combine(root,"GPI ERCON Gestion.exe");
            if(!File.Exists(exe))throw new FileNotFoundException("No se encontró el programa. Reinstala desde GitHub.");
            launching=true;
            Process.Start(new ProcessStartInfo(exe,"--from-updater"){UseShellExecute=false,WorkingDirectory=root});
            Close();
        } catch(Exception e){launching=false;ShowFailure("No se pudo abrir GPI",e.Message);}
    }
    void OpenFolder() {
        if(downloaded==null)return;
        try {
            Process.Start(new ProcessStartInfo(Path.GetDirectoryName(downloaded)!){UseShellExecute=true});
            Close();
        } catch {ShowFailure("No se pudo abrir la carpeta","Puedes descargar el instalador desde GitHub Releases.");}
    }
    void OpenLink() {try{Process.Start(new ProcessStartInfo(UpdateService.Releases){UseShellExecute=true});}catch{MessageBox.Show(UpdateService.Releases);}}
}
