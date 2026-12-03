# GPI & ERCON V5 — Fase 0

## Alcance

Reorganización de la presentación sobre la V4 original, kit visual y ventana del sistema. Las fases 1–5 no están incluidas en esta entrega. Los flujos administrativos existentes se conservan; no se cambia el cálculo ni la interpretación de datos.

### Cambios de interfaz

- `app.py`, `base_ui.py`, `office_ui.py`: puntos de entrada ligeros y compatibilidad con los imports anteriores.
- `ui/application.py`: composición de las capas de interfaz. Conserva el orden de las implementaciones heredadas para evitar perder comportamientos de V4.
- `ui/shell.py`: ventana, ciclo de vida, autenticación preexistente y despacho de pantallas.
- Pantallas independientes: `ui/inicio.py`, `ui/sueldos.py`, `ui/personal.py`, `ui/asistencia.py`, `ui/calendario.py`, `ui/documentos.py`, `ui/ajustes.py`, `ui/historial.py`, `ui/reportes.py`, `ui/papelera.py`, `ui/configuracion.py`. Historial y reportes comparten la tabla de sueldos, sin duplicar su lógica. `ui/periodos.py`, `ui/intercambio.py`, `ui/componentes.py` contienen funciones de presentación comunes.
- `ui/kit.py`: tipografía Segoe UI, paletas y espaciados, botones primario/secundario/peligro, etiquetas de estado, toast, estado vacío, formulario con campos tipados (texto, lista, casilla, fecha, entero y decimal), validación en línea y selector mensual de fecha. Se integra el nuevo diálogo genérico conservando exactamente los campos de texto y valores devueltos a los llamadores antiguos. Los formularios específicos se convertirán en la fase 4; los toasts y etiquetas se conectarán progresivamente en las fases correspondientes.
- `ui/window.py`: elimina la barra de título manual y `overrideredirect(True)`. El marco, redimensionamiento, maximización y minimización los controla el sistema. F11 conserva maximizar/restaurar. DPI awareness de Windows se solicita antes de crear Tk, con alternativas per-monitor/system-aware y sin sobrescribir un contexto ya establecido.
- `ui_style.py`, `chrome.py`: adaptadores de compatibilidad; su implementación vive en `ui/`.
- Botones y filtros de la tabla se distribuyen en filas en función del ancho real disponible. La jerarquía de acciones y las columnas visibles se rediseñarán en la fase 3.
- Se eliminaron las cadenas de instrucciones separadas por punto y coma y se dividieron las líneas extensas de UI. Se conservan algunos métodos de diálogo largos y las rutas de compatibilidad históricas; serán simplificados al rediseñar las pantallas correspondientes.

### Integridad

Los siguientes archivos son idénticos byte por byte a los de la V4: `motor.py`, `storage.py`, `ocr.py`, `security.py`, `services.py`, `office.py`, `template_io.py`, `importer.py`, plantilla Excel, dependencias, script de compilación y tests originales. SHA-256 en `evidencias/integridad_v4.json`. No se añade una dependencia de ejecución. No hay nuevos campos, migraciones ni cambios en reglas salariales.

## Pruebas realizadas

Entorno Linux, Python 3.13.5, Tk, Tesseract, Xvfb con Openbox y configuración estándar (sin reglas que fuerzan maximización y eliminan decoraciones). La versión de compilación objetivo se mantiene en Python 3.12 para Windows.

| Prueba | Resultado |
|---|---|
| 28 tests originales, antes y después | 28/28 |
| 8 tests de validación y paletas nuevos | 8/8 |
| verification.py: caso ficticio | Aprobado; OCR 5/5 días y 11 marcaciones, total S/ 2,509.26 |
| verification.py: caso real | Aprobado; 22 vínculos, 20 personas, 25 documentos; 22 borradores de la primera captura; total histórico S/ 42,072.26 sin cambios |
| verify_ui_phase0.py: abrir base preexistente ficticia | Dump de SQLite idéntico antes y después de abrir y navegar |
| Recorrido por 11 módulos a 1280x780 y 900x650 | 22 aperturas sin errores de callback |
| F11 y marco nativo | Maximizar/restaurar confirmados por el gestor de ventanas |
| Formularios y selector de fecha | Valores devueltos correctamente; validación, cancelar y restaurar foco modal |
| Acciones y filtros al reducir ancho | Todos visibles; tabla conserva desplazamiento horizontal |

`verification.py` solo se adapta en la verificación del marco (antes exigía `overrideredirect(True)`), comprobación del ancho y redirección de la ubicación de pruebas al nuevo paquete. No se reducen las comprobaciones salariales, de OCR ni de persistencia. Las pruebas de aceptación originales siguen ejercitando los datos reales sin incorporarlos al ZIP. Las imágenes de prueba son exclusivamente sintéticas.

Evidencias: `evidencias/tests.txt`, `evidencias/verificacion_real_y_ficticia.json`, `evidencias/verificacion_ui.json`, `evidencias/integridad_v4.json` y tres PNG. Las dos capturas principales incluyen el marco nativo real de Openbox; el área cliente mide exactamente 1280x780 y 900x650. El tamaño del PNG incluye los píxeles de decoración.

### Cómo ejecutar y compilar en Windows

1. Descomprime en una carpeta nueva. Conserva un respaldo de los datos de V4 antes de sustituir el programa. El directorio de datos por defecto no cambia (`%LOCALAPPDATA%\GPI_ERCON`). Evita abrir V4 y V5 sobre la misma base simultáneamente.
2. Comprueba `py -3.12 --version` y la instalación de Tesseract. Ejecuta `run_windows.bat` para abrir desde fuente, o abre CMD en la carpeta y ejecuta `build_windows.bat` para crear `dist\GPI_ERCON.exe`. El script de compilación original conserva el OCR empaquetado y ejecuta `verificar_windows.bat` al terminar.
3. Se puede verificar también el Excel real en tu equipo con `verificar_windows.bat "C:\ruta\tu_archivo.xlsx"`. Mantén los datos personales fuera de repositorios y registros públicos.

No hay EXE precompilado en esta entrega. No se ejecutaron pruebas nativas de Windows, PyInstaller en Windows, escalado a 125/150%, Alt+Tab, barra de tareas ni Snap. La lógica para DPI se implementó, pero su comportamiento requiere comprobación en Windows.

### Reproducir las pruebas

```
python -m unittest discover -p "test_*.py"
python verification.py --self-test --report resultado.json --workbook "ruta-al-excel-original.xlsx"
```

Prueba de UI y capturas en Linux con Xvfb, Openbox y xwininfo (herramientas exclusivas de prueba, no requisitos de la aplicación):

```
xvfb-run -a -s '-screen 0 1440x1000x24' sh -c 'openbox --sm-disable --config-file /etc/xdg/openbox/rc.xml & sleep 1; python verify_ui_phase0.py --report ui_resultado.json --screenshots capturas'
```

### Pendientes de fases posteriores

- Fase 1: navegación agrupada y contraíble, estado activo, encabezado unificado, barra de estado y atajos adicionales.
- Fase 2: Inicio guiado y flujo mensual.
- Fase 3: jerarquía de acciones, estados visuales, detalle lateral, tabla, papelera.
- Fase 4: migración de formularios a los controles tipados, asistentes, calendario de asistencia y arrastrar/soltar documentos.
- Fase 5: activar modo oscuro en todas las pantallas y guardarlo en configuración; mensajes amigables, ayudas y primer uso. La paleta ttk oscura existe y fue probada en el kit, pero no está habilitada como tema global porque aún hay widgets Tk con colores explícitos.

Los conteos de clics del antes y después se medirán al completar los flujos de las fases posteriores. En la fase 0 no se afirma una reducción de clics no medida.
