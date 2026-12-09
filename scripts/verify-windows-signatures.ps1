param(
  [Parameter(Mandatory=$true)][string]$Version,
  [Parameter(Mandatory=$true)][string]$Publisher
)
$ErrorActionPreference = 'Stop'
$files = @(
  'release/win-unpacked/GPI-Updater.exe',
  'release/win-unpacked/GPI ERCON Gestion.exe',
  "release/GPI-ERCON-Gestion-Setup-$Version.exe"
)
foreach ($file in $files) {
  $sig = Get-AuthenticodeSignature -LiteralPath $file
  if ($sig.Status -ne 'Valid' -or -not $sig.SignerCertificate -or -not $sig.TimeStamperCertificate) {
    throw "Firma no válida o sin sello de tiempo: $file ($($sig.Status))"
  }
  $cn = $sig.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false)
  if ($cn -cne $Publisher) { throw "El editor del archivo no coincide con el editor autorizado: $file" }
  Write-Host "Firma verificada: $file"
}
