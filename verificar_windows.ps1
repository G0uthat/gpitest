param([string]$Workbook = '', [string]$Exe = "$PSScriptRoot\dist\GPI_ERCON.exe", [string]$Report = "$PSScriptRoot\prueba_windows.json")
$ErrorActionPreference='Stop'
if (!(Test-Path -LiteralPath $Exe)) { throw 'Compila primero con build_windows.bat.' }
$Report=[System.IO.Path]::GetFullPath($Report)
if (Test-Path -LiteralPath $Report) { Remove-Item -LiteralPath $Report }
$arguments='--self-test --report "'+$Report+'"'
if ($Workbook) { $Workbook=(Resolve-Path -LiteralPath $Workbook).Path; $arguments+=' --workbook "'+$Workbook+'"' }
$p=Start-Process -FilePath $Exe -ArgumentList $arguments -PassThru
if (!$p.WaitForExit(180000)) { Stop-Process -Id $p.Id -Force; throw 'La prueba superó 3 minutos.' }
if (!(Test-Path -LiteralPath $Report)) { throw "El EXE terminó sin informe. Código: $($p.ExitCode)" }
Get-Content -LiteralPath $Report -Raw
if ($p.ExitCode -ne 0 -or !(Get-Content -LiteralPath $Report -Raw | ConvertFrom-Json).passed) { exit 1 }
exit 0
