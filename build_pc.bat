@echo off
setlocal enabledelayedexpansion

echo ==================================================
echo   GPI ^& ERCON - Compilacion PC Sin Bordes (.exe)
echo ==================================================

where npm >nul 2>&1
if errorlevel 1 (
  echo [ERROR] No se encontro Node.js / npm en el sistema.
  pause
  exit /b 1
)

set "TARGET=%~1"
if "%TARGET%"=="" set "TARGET=both"

echo [1/4] Instalando dependencias de la aplicacion...
call npm install
if errorlevel 1 exit /b 1

echo [2/4] Compilando interfaz web (dist/)...
call npm run build
if errorlevel 1 exit /b 1

echo [3/4] Preparando empaquetador Electron sin bordes...
call npm install --no-save electron electron-builder
if errorlevel 1 exit /b 1

echo [4/4] Generando ejecutable PC (%TARGET%)...
if /I "%TARGET%"=="portable" (
  call npx electron-builder --win portable --x64 --config electron-builder.json
) else if /I "%TARGET%"=="nsis" (
  call npx electron-builder --win nsis --x64 --config electron-builder.json
) else (
  call npx electron-builder --win portable nsis --x64 --config electron-builder.json
)

if errorlevel 1 (
  echo [ERROR] Fallo la generacion del ejecutable PC.
  pause
  exit /b 1
)

echo.
echo [LISTO] Ejecutables generados en la carpeta "release\":
dir /b release\*.exe 2>nul
echo.
endlocal
