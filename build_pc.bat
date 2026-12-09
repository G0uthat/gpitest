@echo off
setlocal EnableExtensions
pushd "%~dp0"
if errorlevel 1 (
  echo ERROR: No se pudo abrir la carpeta del proyecto.
  pause
  exit /b 1
)
set "LOG=%CD%\build_pc.log"
set "STAGE=Comprobacion inicial"
>"%LOG%" echo GPI ERCON GPS - Compilacion Windows - %DATE% %TIME%
if errorlevel 1 (
  echo ERROR: No se pudo crear build_pc.log. Compruebe los permisos de esta carpeta.
  popd
  pause
  exit /b 1
)
echo ====================================================
echo GPI ERCON GPS - Compilacion del instalador Windows x64
echo ====================================================
echo Registro: "%LOG%"
if not exist "package.json" (
  >>"%LOG%" echo ERROR: Falta package.json. Coloque este BAT en la carpeta raiz del proyecto.
  goto :fail
)
where node >>"%LOG%" 2>&1
if errorlevel 1 goto :node_missing
where npm >>"%LOG%" 2>&1
if errorlevel 1 goto :npm_missing
node --version >>"%LOG%" 2>&1
if errorlevel 1 goto :fail
call npm --version >>"%LOG%" 2>&1
if errorlevel 1 goto :npm_missing
node -e "const [a,b]=process.versions.node.split('.').map(Number); console.log('Node '+process.version+' / '+process.arch); if(process.arch!=='x64') throw Error('Se requiere Node.js x64'); if(!((a===22 && b>=16)||a===24||a===26)) throw Error('Use Node.js 22.16+, 24 LTS o 26 LTS'); const db=new (require('node:sqlite').DatabaseSync)(':memory:'); db.exec('SELECT 1'); db.close(); console.log('SQLite: OK');" >>"%LOG%" 2>&1
if errorlevel 1 goto :fail

set "STAGE=1 de 6 - Instalacion de dependencias"
call :announce
if not exist "package-lock.json" goto :repair_lock
call npm ci --include=dev --include=optional --no-audit --no-fund --foreground-scripts >>"%LOG%" 2>&1
if not errorlevel 1 goto :deps_ready
findstr /I /C:"EUSAGE" "%LOG%" >nul
if errorlevel 1 goto :fail
findstr /I /C:"lock file" /C:"package-lock.json" "%LOG%" >nul
if errorlevel 1 goto :fail

:repair_lock
echo Archivo de dependencias incompleto. Se intentara reparar automaticamente.
>>"%LOG%" echo REPARACION: npm install con dependencias opcionales.
if not exist "package-lock.json" goto :install_deps
node -e "const fs=require('node:fs');const name='package-lock.pre-repair-'+Date.now()+'.json';fs.copyFileSync('package-lock.json',name,fs.constants.COPYFILE_EXCL);console.log('Copia original: '+name);" >>"%LOG%" 2>&1
if errorlevel 1 goto :fail
:install_deps
call npm install --include=dev --include=optional --no-audit --no-fund --foreground-scripts >>"%LOG%" 2>&1
if errorlevel 1 goto :fail
if not exist "package-lock.json" (
  >>"%LOG%" echo ERROR: npm no genero package-lock.json.
  goto :fail
)
>>"%LOG%" echo REPARACION: instalacion completada.
:deps_ready

set "STAGE=2 de 6 - Electron y empaquetador"
call :announce
node -e "const p=require('./package.json').devDependencies||{}; process.exit(p.electron==='44.12.2' && p['electron-builder']==='26.18.0'?0:1)" >>"%LOG%" 2>&1
if not errorlevel 1 if exist "node_modules\.bin\electron-builder.cmd" if exist "node_modules\electron\dist\electron.exe" goto :tools_ready
call npm install --include=dev --include=optional --save-dev --save-exact --no-audit --no-fund --foreground-scripts electron@44.12.2 electron-builder@26.18.0 >>"%LOG%" 2>&1
if errorlevel 1 goto :fail
:tools_ready
if not exist "node_modules\.bin\electron-builder.cmd" (
  >>"%LOG%" echo ERROR: No se encontro electron-builder local.
  goto :fail
)

set "STAGE=3 de 6 - Pruebas automatizadas"
call :announce
call npm test >>"%LOG%" 2>&1
if errorlevel 1 goto :fail

set "STAGE=4 de 6 - TypeScript y Vite"
call :announce
call npm run build >>"%LOG%" 2>&1
if errorlevel 1 goto :fail

set "STAGE=5 de 6 - Actualizador independiente (.NET 10 SDK)"
call :announce
call npm run build:launcher >>"%LOG%" 2>&1
if errorlevel 1 goto :fail

set "STAGE=6 de 6 - Instalador NSIS"
call :announce
call "node_modules\.bin\electron-builder.cmd" --win nsis --x64 --config electron-builder.json --publish never >>"%LOG%" 2>&1
if errorlevel 1 goto :fail
if not exist "release\*Setup*.exe" (
  >>"%LOG%" echo ERROR: No se encontro el instalador esperado en release.
  goto :fail
)
>>"%LOG%" echo COMPILACION COMPLETADA
>>"%LOG%" dir /b "release\*Setup*.exe"
echo.
echo COMPILACION COMPLETADA. Instalador en:
dir /b "release\*Setup*.exe"
echo Registro: "%LOG%"
popd
pause
exit /b 0

:node_missing
>>"%LOG%" echo ERROR: Node.js no se encontro en PATH.
goto :fail

:npm_missing
>>"%LOG%" echo ERROR: npm no se encontro o no pudo ejecutarse.
goto :fail

:announce
echo.
echo [%STAGE%] - Procesando. El detalle se escribe en build_pc.log.
>>"%LOG%" echo.
>>"%LOG%" echo ==== %STAGE% ====
exit /b 0

:fail
>>"%LOG%" echo.
>>"%LOG%" echo COMPILACION INTERRUMPIDA: %STAGE%
echo.
echo ====================================================
echo ERROR EN: %STAGE%
echo ====================================================
type "%LOG%"
echo.
echo Envie el archivo build_pc.log para identificar el error.
echo Registro: "%LOG%"
popd
pause
exit /b 1
