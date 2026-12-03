# GPI & ERCON V5 — Fase 2: Inicio guiado

## Entrega y alcance

Esta entrega acumula las fases 0, 1 y 2. La pantalla Inicio pasa a ser un panel de trabajo mensual. Los demás módulos conservan sus operaciones administrativas originales. No se añaden dependencias ni se modifican las fórmulas, las reglas salariales, los formatos de intercambio, el OCR, el esquema de almacenamiento ni la seguridad.

## Cambios

- Indicadores monetarios de total registrado, pagado y por pagar, con descuentos y adicionales en una línea secundaria. Se distinguen vínculos sin importe y valores históricos no validados. Los totales se obtienen de los registros visibles; no se recalculan las liquidaciones.
- Flujo guiado de seis etapas: Importar → Revisar asistencia → Calcular → Validar → Pagar → Cerrar. Los estados se derivan de datos existentes, no de una lista de pasos marcados artificialmente. Un importe histórico validado no se presenta como un cálculo registrado. La ausencia de registros de asistencia tampoco equivale a una revisión completada.
- Pendientes de importes, asistencia, documentos, pagos y cierre, con accesos que abren el módulo correspondiente y seleccionan el primer registro pertinente cuando existe. No se aprueba ni paga automáticamente. Las asistencias incompletas se incluyen entre las que necesitan revisión. Los documentos sin mes se identifican como compartidos; los no asociados a un vínculo pueden aparecer al filtrar empresas.
- Revisión de cierre con resumen del periodo para todas las empresas, aun si Inicio está filtrado por una sola. La acción final conserva el flujo de confirmación y cierre existente; el resumen informa sobre los pendientes, pero no introduce una nueva política de bloqueo. No se reabre un mes mediante este panel.
- El panel se actualiza al volver a Inicio y al cambiar empresa, año o mes. En un año sin mes se ofrece crear uno; las acciones no aplicables permanecen deshabilitadas. En un mes cerrado se deshabilita la importación y se conservan los accesos de consulta.
- Diseño sobrio, tarjetas compactas, etiquetas de estado y distribución adaptable. En ventanas estrechas, las etapas se distribuyen en varias filas; se puede desplazar el panel y usar Tab para acceder a las acciones fuera del área visible.
- Resumen por empresa y proyecto conservado al final del panel.

## Archivos

| Archivo | Cambio |
|---|---|
| `ui/inicio.py` | Rediseño de Inicio, navegación a pendientes, cierre guiado y desplazamiento adaptable |
| `ui/inicio_datos.py` | Proyecciones de lectura de registros, agrupaciones y estados para Inicio |
| `ui/shell.py` | Identificación de la fase en el título |
| `test_ui_inicio.py` | Nueve pruebas unitarias adicionales con datos ficticios |
| `verify_ui_phase2.py` | Verificación gráfica de las acciones, contexto, cierre y resoluciones |
| `README.md`, `FASE2.md` | Documentación acumulativa |
| `evidencias/fase2/` | Capturas y resultados reproducibles |

## Pruebas realizadas

Entorno: Linux, Python 3.13.5, Tkinter, Tesseract, Xvfb y Openbox. Objetivo de compilación de la aplicación: Windows con Python 3.12. No se ejecutó ni compiló un EXE nativo de Windows.

| Verificación | Resultado |
|---|---|
| Pruebas originales de V4 | 28/28 |
| Pruebas del kit de fase 0 | 8/8 |
| Pruebas nuevas de Inicio | 9/9 |
| Total unitarias | 45/45 |
| Regresión gráfica de fases 0 y 1 | Aprobada |
| Accesos guiados de Inicio | 9 rutas verificadas, más creación de mes sin periodo y cierre confirmado/cancelado |
| Recorrido de módulos en 1280×780, 900×650 y 850×550 (área cliente) | 33/33 aperturas |
| Acciones de Inicio accesibles mediante desplazamiento en los tres tamaños | Aprobado |
| Cambio de empresa, mes cerrado y año sin meses | Aprobado |
| Integridad de base ficticia durante navegación | Dump idéntico; cierre probado aparte |
| Errores de callback durante prueba gráfica de fase 2 | 0 |
| Excel original | 20 personas, 22 vínculos, 25 documentos y total histórico S/ 42,072.26 |
| Resumen real de Inicio | Total conciliado entre ambas empresas, sin cambios en los registros |
| OCR de la primera captura real | 22 borradores pendientes, importe histórico intacto |
| Escenario ficticio | 11/11 marcaciones, liquidación S/ 2,509.26 y persistencia verificada |
| SHA-256 de los archivos protegidos | 17/17 idénticos a la fase anterior |

Una ejecución intermedia de `verification.py` devolvió `AssertionError` en el escenario real, sin identificar la aserción concreta en el JSON (el script existente evita registrar detalles privados). El escenario real pasó en una ejecución aislada posterior y la repetición completa final de `verification.py` pasó ambos escenarios. Se conservan `verification_intento_intermedio.json` y `verification.json`. No se ha determinado la causa del fallo intermitente; no se declara que la prueba sea infalible. Los archivos de verificación y OCR existentes no se alteraron. La revisión humana de las marcaciones continúa siendo necesaria.

Las capturas utilizan únicamente datos ficticios. No se empaquetan bases de datos, Excel originales de trabajadores ni claves.

## Repetir las pruebas

Desde la raíz del proyecto:

```sh
python -m unittest discover -v
```

En Linux con Tkinter, Tesseract, Xvfb y Openbox:

```sh
xvfb-run -a -s '-screen 0 1600x1000x24' sh -c 'openbox --sm-disable --config-file /etc/xdg/openbox/rc.xml & sleep 1; python verify_ui_phase2.py --screenshots capturas --report fase2_resultado.json'
```

Con una copia local del libro original, sin publicarla en un repositorio:

```sh
xvfb-run -a -s '-screen 0 1600x1000x24' sh -c 'openbox --sm-disable --config-file /etc/xdg/openbox/rc.xml & sleep 1; python verification.py --self-test --report verificacion.json --workbook "/ruta/al/libro.xlsx"'
```

En Windows, ejecutar `build_windows.bat` desde CMD con Python 3.12 y Tesseract instalados. Cerrar la aplicación anterior antes de abrir la nueva. Es recomendable respaldar la base de datos existente antes de cambiar de versión. No se requiere una migración nueva.

## Pendiente

Fase 3: barra contextual de Sueldos, estados, panel lateral de detalle, columnas con casillas, menú contextual y Papelera legible. Fase 4: formularios, calendario de asistencia y asistentes de cálculo, nuevo periodo y documentos. Fase 5: tema oscuro completo, mensajes y ayuda. Las pruebas de Alt+Tab, escalado DPI y compilación nativa quedan para un equipo Windows. El recuento de clics de los tres flujos de aceptación se realizará cuando se completen los asistentes y la experiencia final; todavía se reutilizan los diálogos originales.
