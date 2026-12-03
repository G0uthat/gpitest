# GPI & ERCON V5 — Fase 1

## Alcance

Entrega acumulativa de las fases 0 y 1. La fase 1 se desarrolla sobre el ZIP entregado en la fase 0, no sobre una reconstrucción del motor o de la base de datos. Se modifica exclusivamente la capa de presentación y la navegación.

### Cambios

- Barra lateral organizada en **Diario**, **Control** y **Administración**, con los 11 módulos originales. Iconos monocromos de líneas generados localmente con Pillow (dependencia existente). El módulo activo conserva un fondo azul más claro. Se puede contraer a una franja de iconos; al pasar el ratón o enfocar un módulo, la barra de estado muestra el nombre completo y su atajo, si existe.
- Encabezado blanco común: **Empresa · Año · Mes**, etiqueta **Abierto / Cerrado / Sin mes**, menú **Carpetas** y botón **+ Mes**. El menú conserva la jerarquía año → meses, incluyendo años vacíos y la creación independiente de años y meses. Los nombres largos de dos módulos se abrevian en la barra lateral para facilitar su lectura; sus títulos y funciones completas no cambian.
- Los selectores de año y mes se sincronizan con el identificador real del periodo. Seleccionar un año sin mes no crea registros ni selecciona otro mes automáticamente. Los meses cerrados se mantienen cerrados. La representación previa del periodo se conserva internamente para los exportadores y diálogos existentes.
- La barra de estado identifica la vista y su contexto, informa sobre atajos no aplicables, muestra confirmaciones al crear un año o un mes y permite consultar una ayuda de teclado. Historial conserva su alcance de todos los periodos; Personal conserva las fichas permanentes; Papelera conserva su alcance global. No se introducen filtros de negocio nuevos.
- Atajos Ctrl+1…9, Ctrl+F, Ctrl+N, Enter, Supr, Esc, Tab y F11. Enter abre la ficha de la fila salarial o la acción de apertura correspondiente. Ctrl+N ejecuta la acción de alta de la pantalla, si existe (en Inicio, crea un periodo). Ctrl+F enfoca el buscador existente; en una tabla sin buscador permite localizar texto sin alterar datos. Supr en una tabla editable invoca el flujo de papelera existente, que exige confirmación; no actúa en campos de texto ni en vistas de solo lectura. Esc utiliza el cierre existente de los diálogos. Los atajos globales no cambian de pantalla ni periodo durante un diálogo modal.
- Se conserva el marco nativo, F11 y la configuración DPI de fase 0. El encabezado, las acciones y los filtros se redistribuyen según el ancho real. No se añade ninguna dependencia de ejecución.

### Archivos

| Archivo | Cambio |
|---|---|
| `ui/navigation.py` | Nuevo componente de navegación, encabezado, ayuda y atajos |
| `ui/icons.py` | Nuevo conjunto de iconos locales |
| `ui/shell.py` | Integración del componente y estado activo al abrir cada pantalla |
| `ui/periodos.py` | Sincronización de año/mes y mensajes de creación; operaciones SQLite existentes conservadas |
| `verify_ui_phase1.py` | Nuevas pruebas de aceptación gráfica con una base temporal ficticia |
| `README.md`, `FASE1.md` | Documentación acumulativa y resultados |
| `evidencias/fase1/` | Capturas, resultados de pruebas y hashes |

## Verificación

Entorno: Linux, Python 3.13.5, Tkinter, Tesseract, Xvfb y Openbox con configuración estándar. Objetivo de compilación Windows: Python 3.12. No se ha ejecutado un EXE nativo de Windows.

| Prueba | Resultado |
|---|---|
| 28 tests originales de V4 | 28/28 aprobados |
| 8 tests del kit de fase 0 | 8/8 aprobados |
| `verify_ui_phase0.py` | Aprobado íntegramente |
| `verification.py`, escenario ficticio | Aprobado: 5/5 días, 11/11 marcaciones; S/ 2,509.26 |
| `verification.py`, escenario real | Aprobado: 22 vínculos, 20 personas, 25 documentos, 22 borradores de primera captura, total histórico S/ 42,072.26 intacto |
| Selección de empresa | 3 filas ficticias: Todas 3, GPI 2, ERCON 1 |
| Cambio entre mes abierto, cerrado y año vacío | Aprobado; sincronización de selectores e identificadores |
| Menú jerárquico de carpetas | Aprobado; selección de año/mes y creación de año y mes ficticios |
| Ctrl+1…9 y estado activo | 9/9, más recorrido de los 11 módulos por botones |
| Ctrl+F, Ctrl+N y Enter | Aprobados (las pruebas de alta/apertura verifican el despacho sin crear información real) |
| Supr | Se verifica que invoca confirmación y que cancelar no elimina; sin acción destructiva al escribir en el buscador |
| Tab, Esc, aislamiento modal y F11 | Aprobados; Tab enfoca un control visible, Esc cierra diálogos modales/no modales, F11 maximiza/restaura |
| 1280 × 780 y 900 × 650 (área cliente) | 22 aperturas de módulos; encabezado, barra lateral, botones y filtros visibles; contracción/restauración verificadas |
| 850 × 550 (mínimo) | Controles del encabezado y menú visibles; botones y filtros verificados en Sueldos |
| Base preexistente ficticia | Dump idéntico antes/después de navegación y cancelación de borrado; creación explícita de año/mes probada por separado |
| Errores de callback durante las pruebas gráficas | 0 |

La primera ejecución gráfica con el perfil Openbox de la infraestructura arrancaba las ventanas forzosamente maximizadas y sin decoraciones. Las verificaciones finales emplean `/etc/xdg/openbox/rc.xml`, sin esas reglas. No se redujeron las aserciones de las pruebas de fase 0.

### Integridad de archivos

Los 17 archivos protegidos registrados en `evidencias/fase1/integridad_fase0.json` coinciden byte por byte con el ZIP de fase 0: motor, almacenamiento/migraciones, OCR, seguridad, servicios, calendario administrativo, importadores/exportadores, plantilla, dependencias, script de compilación, `verification.py` y los cinco archivos de pruebas unitarias. Los resultados de las pruebas salariales no se han cambiado para hacerlas pasar. Los formatos de intercambio y los datos existentes conservan su significado.

### Repetir pruebas

Desde la raíz del proyecto, con dependencias instaladas:

```sh
python -m unittest discover -v
```

En Linux con Tk, Tesseract, Xvfb, Openbox y xwininfo:

```sh
xvfb-run -a -s '-screen 0 1600x1000x24' sh -c 'openbox --sm-disable --config-file /etc/xdg/openbox/rc.xml & sleep 1; python verify_ui_phase0.py --report fase0_resultado.json; python verify_ui_phase1.py --screenshots capturas --report fase1_resultado.json'
```

Para ejecutar ambos escenarios de aceptación, utilizar una copia local del libro original, sin incluirlo en un repositorio o en el ZIP:

```sh
xvfb-run -a -s '-screen 0 1600x1000x24' sh -c 'openbox --sm-disable --config-file /etc/xdg/openbox/rc.xml & sleep 1; python verification.py --self-test --report verificacion.json --workbook "/ruta/al/libro.xlsx"'
```

Los scripts emplean bases de datos temporales independientes. Las capturas incluidas muestran únicamente personal ficticio.

## Guía breve de uso

1. Elegir empresa, año y mes en la parte superior. Para crear un año vacío, abrir **Carpetas → Crear año**. Para añadir un mes a ese año, pulsar **+ Mes** y elegir el mes. No es necesario crear años futuros por adelantado.
2. Abrir cualquier módulo desde la barra lateral. **Contraer menú** libera espacio; el botón de doble flecha lo restaura. El fondo más claro indica la sección activa.
3. Pulsar **Atajos** en la barra inferior para consultar las combinaciones. Los campos de texto conservan sus operaciones normales; Supr solo solicita retirar una fila cuando la tabla correspondiente tiene una selección.

## Comprobaciones con personal administrativo

Probar inicialmente en una copia de trabajo o base ficticia: (1) crear año y mes, importar una plantilla de ejemplo y comprobar que el encabezado indica el periodo correcto; (2) abrir una ficha salarial, calcular y marcar un pago ficticio comprobando que la validación sigue siendo obligatoria; (3) cargar y revisar un documento biométrico de ejemplo. Los recorridos completos y su medición comparativa de clics se deben repetir al terminar las fases 3–5, ya que los diálogos de cálculo, la barra de acciones y la revisión documental siguen siendo los anteriores. Esta fase no afirma haber reducido clics en esos flujos todavía.

## Pendiente y limitaciones

- Fases 2–5: Inicio guiado y flujo del mes; nueva jerarquía de acciones y detalle de sueldos/papelera; asistentes y formularios tipados; calendario de asistencia principal y arrastrar/soltar; modo oscuro persistente y mensajes amigables globales. Las pantallas administrativas siguen utilizando sus flujos anteriores y el kit de fase 0.
- No se ha compilado ni ejecutado el EXE en Windows. Deben comprobarse el marco, Alt+Tab, ajuste a bordes, barra de tareas, escalado 125/150 %, atajos reales y OCR empaquetado en Windows. La fase 1 no modifica el script de compilación.
- La base SQLite activa conserva la protección de la versión anterior; no se introduce cifrado nuevo ni cambios de seguridad. Se recomienda mantener un respaldo antes de actualizar.
