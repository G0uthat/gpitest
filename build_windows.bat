@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul || (echo Instala Python 3.12 x64 en el equipo de compilacion. & exit /b 1)
if not exist .venv\Scripts\python.exe py -3.12 -m venv .venv || exit /b 1
set "PY=.venv\Scripts\python.exe"
"%PY%" -m pip install -r requirements.txt || exit /b 1
"%PY%" -m unittest discover -p "test_*.py" || exit /b 1
if not exist "ocr_runtime\tesseract.exe" (
 if not exist "%ProgramFiles%\Tesseract-OCR\tesseract.exe" (
  echo Instala Tesseract en el equipo de compilacion o coloca su distribucion completa en ocr_runtime.
  echo No se generara una version sin OCR.
  exit /b 1
 )
 xcopy "%ProgramFiles%\Tesseract-OCR\*" "ocr_runtime\" /E /I /Y >nul || exit /b 1
)
if not exist "ocr_runtime\tessdata\eng.traineddata" (echo Falta eng.traineddata & exit /b 1)
"ocr_runtime\tesseract.exe" --version || exit /b 1
set "DNDOPT="
"%PY%" -c "import tkinterdnd2" >nul 2>nul && set "DNDOPT=--collect-all tkinterdnd2"
"%PY%" -m PyInstaller %DNDOPT% --noconfirm --clean --windowed --onefile --name GPI_ERCON --add-data "ocr_runtime;ocr_runtime" --collect-data reportlab --collect-all pymupdf app.py || exit /b 1
echo Ejecutable generado: dist\GPI_ERCON.exe
echo Ejecutando prueba del EXE compilado...
call verificar_windows.bat || exit /b 1
echo Para validar el Excel real, ejecuta verificar_windows.bat con su ruta.
endlocal
