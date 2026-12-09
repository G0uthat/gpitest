# Actualizador independiente de Windows

El instalador NSIS contiene dos ejecutables: GPI-Updater.exe (WinForms, .NET 10 autocontenido) y GPI ERCON Gestion.exe (Electron), además de gpi-version.txt. El acceso directo GPI ERCON GPS apunta al actualizador. Los accesos antiguos al ejecutable Electron también redirigen al actualizador antes de abrir la base de datos.

Al iniciar, el actualizador consulta exclusivamente las Releases del repositorio G0uthat/gpitest. Las instalaciones estables consultan solo versiones estables; las beta admiten beta posteriores y estables posteriores. Si no hay una actualización, abre el programa. Si no hay conexión o la consulta falla, permite reintentar o abrir la versión local.

La descarga exige consentimiento y verifica el tamaño y el SHA-256 publicado por la API de GitHub. No ejecuta instaladores descargados ni desactiva las protecciones de Windows. Abre la carpeta del archivo verificado y cierra el actualizador; el usuario ejecuta el instalador normal y vuelve a iniciar GPI. La instalación silenciosa, la firma Authenticode y una infraestructura de actualización firmada aún no están implementadas. El hash detecta corrupción pero no sustituye la firma del editor.

No se cambia el nombre interno de Electron, su appId, ni las rutas de la base de datos. Haz respaldo antes de actualizar y no desinstales eliminando datos. El actualizador se actualiza como parte de cada nuevo instalador.

Compilación: en Windows con .NET 10 SDK y Node compatible, npm run build:launcher antes del empaquetado. GitHub Actions lo compila y ejecuta --self-test antes de generar la Release. El usuario final no necesita instalar .NET.

## Apariencia compartida

Beta 4 genera la paleta nativa desde los tokens de src/index.css durante la compilación. El launcher incluye los tres logos corporativos existentes, ventana sin marco, barra de progreso temática, botones de ventana propios y estados de actualización. Al abrir la aplicación, Electron guarda únicamente tres preferencias visuales (modo, tema corporativo y reducción de movimiento) en %APPDATA%/GPI-ERCON-GPS-appearance/theme.json. El launcher las lee al iniciar, sin acceder a la base administrativa ni a documentos. Si aún no existe el archivo, usa el tema oscuro unificado. Todos los cambios de tema se reflejan en el próximo arranque. La instalación sigue requiriendo autorización y se mantienen las protecciones existentes.
