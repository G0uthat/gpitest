@echo off
setlocal
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0verificar_windows.ps1" -Workbook "%~1"
exit /b %ERRORLEVEL%
