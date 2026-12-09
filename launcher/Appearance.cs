using System.ComponentModel;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows.Forms;

namespace GpiUpdater;

internal sealed class Appearance
{
    internal const string PreferenceFolder = "GPI-ERCON-GPS-appearance";
    readonly Dictionary<string,string> colors;
    internal string Mode { get; }
    internal string Brand { get; }
    internal bool ReduceMotion { get; }
    internal Color this[string key] => ColorTranslator.FromHtml(colors[key]);
    Appearance(Dictionary<string,string> colors,string mode,string brand,bool reduceMotion) {
        this.colors=colors; Mode=mode; Brand=brand; ReduceMotion=reduceMotion;
    }
    internal static Appearance Load() {
        string mode="dark", brand="unified"; bool reduce=false;
        try {
            var file=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),PreferenceFolder,"theme.json");
            if(File.Exists(file)&&new FileInfo(file).Length<=1024) {
                using var doc=JsonDocument.Parse(File.ReadAllText(file));var v=doc.RootElement;
                if(v.TryGetProperty("theme",out var t)&&t.GetString()=="light")mode="light";
                if(v.TryGetProperty("corporate",out var b)&&b.GetString() is string name && name is "gpi" or "ercon" or "gps" or "unified")brand=name;
                if(v.TryGetProperty("reduceMotion",out var r)&&r.ValueKind==JsonValueKind.True)reduce=true;
            }
        } catch { /* Appearance is optional; never prevent startup. */ }
        using var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("Gpi.Appearance")??throw new InvalidOperationException("Falta la paleta del producto");
        var palettes=JsonSerializer.Deserialize<Dictionary<string,Dictionary<string,string>>>(stream)!;
        return new Appearance(palettes[mode+"/"+brand],mode,brand,reduce);
    }
    internal static Bitmap? Logo(string brand) {
        using var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("Gpi.Logo."+brand);
        if(stream==null)return null;
        using var image=Image.FromStream(stream);return new Bitmap(image);
    }
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hWnd,int msg,IntPtr wParam,IntPtr lParam);
    internal static void Drag(Form form,MouseEventArgs e) {
        if(e.Button!=MouseButtons.Left)return;
        ReleaseCapture();SendMessage(form.Handle,0x00A1,(IntPtr)2,IntPtr.Zero);
    }
}

internal sealed class ThemedProgress : Control
{
    readonly Appearance appearance;
    readonly System.Windows.Forms.Timer timer=new(){Interval=35};
    int value, phase;
    ProgressBarStyle style;
    internal ThemedProgress(Appearance appearance) {
        this.appearance=appearance;
        SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);
        AccessibleRole=AccessibleRole.ProgressBar;AccessibleName="Progreso de actualización";
        timer.Tick+=(_,_)=>{phase=(phase+8)%160;Invalidate();};
    }
    [Browsable(false)]
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal int Value { get=>value;set {this.value=Math.Clamp(value,0,100);Invalidate();} }
    [Browsable(false)]
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal ProgressBarStyle Style { get=>style;set{style=value;timer.Enabled=value==ProgressBarStyle.Marquee&&!appearance.ReduceMotion;Invalidate();} }
    protected override void OnPaint(PaintEventArgs e) {
        base.OnPaint(e);var g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;
        using var track=new SolidBrush(appearance["surface-subtle"]);using var fill=new SolidBrush(appearance["primary"]);
        var rect=new RectangleF(0,0,Width,Height);if(Width<=0||Height<=0)return;
        using var shape=Rounded(rect);g.FillPath(track,shape);g.SetClip(shape);
        if(style==ProgressBarStyle.Marquee) {
            float w=Width*.26f;float x=appearance.ReduceMotion?0:(Width+w)*phase/160f-w;
            g.FillRectangle(fill,x,0,w,Height);
        } else if(value>0)g.FillRectangle(fill,0,0,Width*value/100f,Height);
        g.ResetClip();
    }
    static GraphicsPath Rounded(RectangleF r) {
        var p=new GraphicsPath();float d=Math.Min(r.Height,r.Width);
        p.AddArc(r.X,r.Y,d,d,90,180);p.AddArc(r.Right-d,r.Y,d,d,270,180);p.CloseFigure();return p;
    }
    protected override void Dispose(bool disposing) {if(disposing)timer.Dispose();base.Dispose(disposing);}
}

internal sealed class ThemeButton : Button
{
    protected override void OnSizeChanged(EventArgs e) {
        base.OnSizeChanged(e);
        if(Width<2||Height<2)return;
        float d=Math.Min(Math.Min(Width,Height),16f*DeviceDpi/96f);
        using var p=new GraphicsPath();
        p.AddArc(0,0,d,d,180,90);p.AddArc(Width-d,0,d,d,270,90);
        p.AddArc(Width-d,Height-d,d,d,0,90);p.AddArc(0,Height-d,d,d,90,90);p.CloseFigure();
        var previous=Region;Region=new Region(p);previous?.Dispose();
    }
}
