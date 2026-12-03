# GPI & ERCON V5 · Fase 4 — Formularios y asistentes

Entrega acumulativa de fases 0–4. Base: ZIP de fase 3. La interfaz usa Tkinter/ttk y mantiene las operaciones administrativas existentes. No se modificaron motor.py, storage.py, ocr.py, security.py, services.py, importer.py, office.py ni template_io.py; tampoco se alteraron la plantilla ni las pruebas anteriores.

## Cambios

- Formularios: campos tipados con listas de empresa, régimen, estado laboral, estado de asistencia y otros valores admitidos; casillas en lugar de escribir sí/no; fechas mediante calendario y controles de mes/año. Las opciones incluyen valores existentes cuando corresponde. Los campos conservan sus claves de entrada y significado. Se mantiene la escritura libre para textos y campos que no tienen catálogo definido. Los formularios largos tienen desplazamiento y acciones de confirmación/cancelación visibles.
- Sueldos: asistente de dos pasos para condiciones de cálculo y vista previa tabular. Se conserva la regla anterior como punto de partida cuando existe; no se inventan divisores. La vista previa llama a `services.preview`; Guardar llama a `services.apply`. Se mantiene la advertencia por asistencia pendiente y descuentos históricos, y la validación de pagos combinados. Cancelar no escribe la liquidación. Los resultados se guardan únicamente mediante la confirmación existente del servicio.
- Asistencia: calendario mensual por vínculo, principal al entrar al módulo; acceso directo al registro mediante el día. Verde para jornada aprobada, ámbar para revisión, rojo para faltante aprobado y gris para día sin registro. No se interpretan días vacíos como faltas. La pestaña Lista / exportación conserva la tabla y las acciones anteriores; Inicio abre la lista cuando llega desde una alerta concreta. Selección de jornadas en el diálogo de aprobación por lote: transacción única, validación con los servicios existentes, sin inventar marcaciones ni horas. Si hay un registro incompleto, no se aplica el lote. Aprobar asistencia no paga ni valida automáticamente el sueldo.
- Periodos: asistente de una pantalla con mes vacío, importar Excel, copiar estructura (todos los vínculos) y copiar solo activos. Las dos opciones de copia invocan el mismo servicio de copia con su parámetro correspondiente. El mes no se crea si se cancela la selección de Excel; si se cancela la confirmación de importación después de crear el mes, este permanece vacío. No se copian asistencias, descuentos, extras, importes ni estados de pago anteriores. Se conservan las restricciones del formato de importación y la identificación de periodo.
- Ajustes: accesos rápidos Falta (horas faltantes), Hora extra y Adelanto (descuento fijo). Son preselecciones editables de tipos existentes; no determinan cantidades, tarifas ni factores nuevos por sí solas.
- Documentos: zona de arrastre opcional con tkinterdnd2 y alternativa mediante el selector de archivos normal. Revisión lado a lado de imagen y datos, barras de controles que se redistribuyen, OCR local y creación de borradores pendientes de aprobación. El reconocimiento, tratamiento de documentos y protección de datos siguen usando las funciones anteriores. No se requiere internet para OCR local.

## Archivos principales

| Archivo | Cambio |
|---|---|
| ui/formularios.py, ui/kit.py, ui/componentes.py | Campos tipados y selector de fechas, formulario adaptable |
| ui/liquidacion.py, ui/sueldos.py | Asistente y revisión salarial |
| ui/asistencia_vista.py, ui/asistencia.py, ui/inicio.py | Calendario, lote y enlace desde Inicio |
| ui/periodo_asistente.py, ui/periodos.py, ui/intercambio.py | Cuatro opciones de creación de mes y acceso al importador |
| ui/ajustes.py | Plantillas rápidas |
| ui/arrastrar.py, ui/documentos.py | Arrastre opcional, alternativa y adaptación de revisión OCR |
| ui/shell.py | Identificador de versión |
| requirements.txt, requirements-optional.txt, build_windows.bat | Dependencia de arrastre opcional y recogida de sus recursos cuando está instalada |
| test_ui_phase4.py, verify_ui_phase4.py | Pruebas nuevas |
| evidencias/fase4/ | Capturas reales, resultados JSON y pruebas unitarias |

## Pruebas realizadas

Entorno: Linux, Python 3.13.5, Tkinter, SQLite, Tesseract, Xvfb con Openbox de configuración estándar. Windows objetivo: Python 3.12.

- 61/61 pruebas unitarias aprobadas (52 anteriores + 9 nuevas). Las pruebas y el código de negocio de la fase 3 se conservaron sin modificaciones.
- Regresión gráfica de fases 0, 1, 2 y 3: aprobada (informes JSON en evidencias/fase4). Incluye atajos, navegación, integridad de datos al abrir pantallas, acciones de Inicio, columnas, Papelera y exportación Excel/CSV.
- Nueva prueba gráfica de fase 4: 22/22 aperturas de los 11 módulos a 1280×780 y 900×650; sin errores de callback. Se editó una jornada real de la base ficticia desde el día seleccionado y se aprobó un lote. Se comprobó el bloqueo y reversión atómica ante registros incompletos en las pruebas unitarias.
- Se ejecutaron los cuatro modos de crear mes, un ajuste rápido, una liquidación con cancelación y posterior confirmación, importación mediante selector y reconocimiento de una captura ficticia real con Tesseract. Se crearon cinco borradores OCR sin modificar importes ni aprobar asistencia.
- `verification.py` pasó ambos escenarios: real (20 personas, 22 vínculos, 25 imágenes, S/ 42,072.26 de total histórico, 22 borradores OCR de la primera captura) y ficticio (11/11 marcaciones, pago de S/ 2,509.26). No implica validación manual de todos los registros originales.
- Comparación binaria de 21 archivos protegidos respecto al ZIP de fase 3: idénticos. Las capturas incluidas solo contienen datos de demostración.

Incidencias de desarrollo: el gestor de ventanas predeterminado del entorno forzaba maximización y decoración oculta, provocando fallos iniciales en pruebas de geometría/maximización. Se repitieron con Openbox estándar y pasaron. En la primera captura compacta el botón de aprobación en lote quedaba parcialmente recortado; se corrigió la distribución y se repitió la prueba gráfica de fase 4, incluyendo comprobaciones de visibilidad del botón y los días. Los JSON incluidos corresponden a las ejecuciones aprobadas.

## Compilación y repetición

En Windows, descomprime el ZIP, entra en su carpeta desde CMD y ejecuta `build_windows.bat` con Python 3.12 y Tesseract instalados. Se genera `dist\GPI_ERCON.exe` y se ejecuta la verificación ficticia del binario. No se ha ejecutado ese proceso en Windows desde este entorno.

El arrastre es opcional. Para habilitarlo en la máquina de compilación, una vez creada `.venv`, instala `.venv\Scripts\python.exe -m pip install -r requirements-optional.txt` y vuelve a ejecutar `build_windows.bat`. Si está disponible, el empaquetador recoge sus recursos; si no está disponible, el selector normal continúa operativo. El arrastre nativo del sistema no pudo probarse porque tkinterdnd2 no está instalado en este entorno; sí se comprobó el flujo alternativo completo.

Pruebas reproducibles en Linux:

```sh
python -m unittest discover -v
xvfb-run -a -s '-screen 0 1600x1000x24' sh -c 'openbox --config-file /etc/xdg/openbox/rc.xml & sleep 1; python verify_ui_phase4.py --screenshots evidencias/fase4 --report evidencias/fase4/ui.json'
```

Para ejecutar `verification.py --self-test --report resultado.json --workbook "ruta/al/libro.xlsx"` se necesita una sesión gráfica y el libro original privado. Se usan bases temporales.

## Pendiente y límites

El ZIP es código fuente acumulativo, no un EXE. No se ha probado compilación ni DPI/arrastre nativo de Windows. No se añadió una nueva regla salarial ni un cambio de esquema. El selector de fecha conserva almacenamiento ISO y los campos no catalogados permanecen como texto. La fase 5 queda pendiente: modo oscuro persistente integral, mensajes amigables en toda la aplicación, ayuda contextual y primer uso. No se ha completado la medición comparativa de clics con un usuario real; corresponde a la entrega final. La edición de datos históricos y las acciones destructivas siguen sujetas a los servicios y confirmaciones existentes.
