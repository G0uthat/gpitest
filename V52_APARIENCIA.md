# GPI & ERCON V5.2 — Apariencia moderna

## Cambios

- Ventana principal sin barra de título convencional: controles propios de minimizar, maximizar/restaurar y cerrar; doble clic en el área del título y F11; desplazamiento desde el título.
- No se usa `overrideredirect` en la ventana principal. En Windows se conserva una ventana gestionada por el sistema, se retira `WS_CAPTION` y se solicita a DWM que oculte el borde visible (Windows 11 compatible); se mantienen los estilos de redimensionamiento y menú del sistema. En X11 se solicita ocultar las decoraciones mediante `_MOTIF_WM_HINTS`.
- Configuración → Apariencia → **Usar marco del sistema**: opción persistente que recupera el marco nativo. No altera los datos administrativos.
- Paletas claras y oscuras más neutras, barra lateral adaptada al tema, iconos monocromáticos, estados activos suaves, tarjetas sin contornos decorativos, controles planos. Se conservan los bordes necesarios de campos y el foco visible para navegación con teclado.
- Guía V5.1 y ayudas emergentes preservadas. Los diálogos modales mantienen el marco del sistema para favorecer su funcionamiento.

## Compilación

En Windows, descomprimir y ejecutar `build_windows.bat` con Python 3.12 y Tesseract disponibles. Si termina correctamente, el ejecutable se encuentra en `dist\GPI_ERCON.exe`. No se incluyen binarios precompilados ni información real de trabajadores.

## Límites de validación

Pruebas en Linux con Xvfb y Openbox con decoración normal. La rama Win32/DWM necesita validación en Windows (Alt+Tab, barra de tareas, ajuste a bordes, múltiples monitores, DPI 125/150 %, redimensionamiento y controles propios). El botón de maximizar personalizado no garantiza el menú de diseños Snap de Windows 11 al pasar el cursor. En sistemas sin soporte de los hints o DWM puede verse un contorno del sistema; la opción de marco nativo permite regresar al diseño tradicional. El tamaño de ventana se comprobó en dos resoluciones; no se afirma una prueba nativa de redimensionamiento Windows. El motor salarial, la persistencia, el OCR, la seguridad y formatos de intercambio permanecen intactos. No se añaden dependencias.

## Resultados de esta revisión

- 75/75 pruebas unitarias aprobadas.
- Regresiones gráficas 0–5 y guía V5.1 aprobadas.
- 44 aperturas de módulos: 11 módulos, 2 temas y 2 resoluciones; sin errores de callbacks.
- Extensiones exteriores X11 verificadas en 0 px; mover, minimizar, maximizar, restaurar y alternar marco comprobados. Preferencia de marco persistente tras reiniciar.
- Escenario real: 20 personas, 22 vínculos, 25 imágenes, total histórico S/ 42,072.26. Caso ficticio: S/ 2,509.26, 11 marcaciones OCR exactas. Ambas verificaciones aprobadas.
- Comparación SHA-256 con V5.1: 12 archivos protegidos idénticos (motor, almacenamiento, OCR, seguridad, servicios, office, importer, template_io, verification, plantilla, compilador y requisitos).
- Incidencias durante desarrollo: el gestor de ventanas inicial estaba configurado para maximizar todo; se utilizó un Openbox normal para las pruebas definitivas. El primer intento de ocultar el marco X11 usaba un tipo de propiedad incorrecto y se corrigió; se comprobó la extensión real del marco. No hay resultado nativo Windows.

Los informes reproducibles están en `evidencias/v52/`, y las comprobaciones de la ventana en `verify_ui_v52.py` (Linux/X11, requiere Xvfb/Openbox y herramientas X11 para las comprobaciones). Las capturas usan registros sintéticos.
