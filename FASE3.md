# GPI & ERCON V5 — Fase 3: Sueldos y Papelera

## Alcance y entrega

Entrega acumulativa de las fases 0 a 3. Se modifica la presentación de Sueldos y Papelera, y se añade ordenamiento bidireccional a las tablas compartidas. Los componentes de negocio, las reglas, el esquema SQLite, la seguridad, la plantilla y los formatos de exportación permanecen sin cambios. No hay dependencias nuevas.

### Sueldos

- Dos acciones de entrada visibles (Importar Excel y Nuevo vínculo), con Importar como principal. Calcular y Marcar pagado se mantienen accesibles, y las demás operaciones se agrupan en Más acciones, Exportar y Columnas. Todos los comandos anteriores están disponibles; la exportación de plantilla se encuentra dentro de Exportar.
- Las acciones de fila se habilitan según selección, periodo abierto, importe existente, validación y estado del pago. La comprobación de elegibilidad es de presentación; las reglas y verificaciones del servicio siguen aplicándose al ejecutar la operación. No se realizan transferencias.
- Clic derecho: selecciona la fila bajo el puntero, salvo que forme parte de una selección múltiple existente. El menú muestra las acciones pertinentes. Doble clic y Enter siguen abriendo la ficha permanente.
- Vista inicial con Apellidos, Nombres, Empresa, Régimen, A pagar, Estado y Validación. Las 15 columnas originales continúan disponibles mediante casillas. Se puede restablecer la vista y se mantiene la selección de columnas durante la sesión; no se añade configuración persistente hasta la fase 5. Ocultar una columna no altera el formato de exportación.
- Indicadores de orden ascendente y descendente en los encabezados. La búsqueda y los filtros conservan su funcionamiento. El estado vacío distingue un periodo sin registros de una búsqueda sin coincidencias.
- Panel de detalle: persona, empresa, régimen, proyecto, estado de pago, estado de validación, sueldo, descuentos, adicionales e importe final. Se usa verde para pago/validación, ámbar para revisión, gris para importe ausente, rojo discreto para descuentos. Tkinter Treeview no admite estilos de celda independientes de forma nativa: en la tabla se utilizan colores de texto por fila y etiquetas de texto; en el detalle se muestran chips de estado independientes.
- Edición rápida de Proyecto, Cargo o Sueldo, con validación en línea, confirmación y aviso discreto. Usa el mismo cambio de campo e invalidación que Editar vínculo mensual: conserva el importe anterior y lo deja pendiente de validación. No se calcula ni se valida automáticamente. Los pagos confirmados o periodos cerrados no pueden editarse desde este panel. Para el resto de los campos se conserva Editar.
- A 900 píxeles el detalle pasa debajo de la tabla y se puede expandir con Ver importes y editar; Volver a la tabla conserva la selección. En pantalla amplia el panel aparece a la derecha.

### Papelera

Se muestran tipos comprensibles, nombre de la persona o descripción, periodo y fecha de retiro según la auditoría existente (UTC). Si el registro antiguo no tiene fecha de auditoría asociable, se muestra No registrada. No se altera ni se completa el historial. Los identificadores internos se usan únicamente para ejecutar las operaciones.

Recuperar permanece deshabilitado sin selección. Se puede recuperar una o varias filas. Deshacer permite recuperar los elementos de la última operación de retiro en la sesión, también periodos retirados desde la operación existente. En Sueldos aparece al efectuar un retiro y también está disponible en Papelera. Se utiliza el servicio original de recuperación y no se eluden restricciones de periodo cerrado ni de dependencias. La confirmación destructiva se conserva. En un lote, cada operación conserva la semántica transaccional del servicio existente; si una falla se detiene el lote y los elementos ya retirados o recuperados se mantienen identificados. Recuperar asistencia o ajustes conserva la invalidación de importes que ya impone el servicio; Deshacer no es una reversión de auditoría ni una restauración de toda la base de datos. No se ofrece borrado definitivo nuevo.

## Archivos principales

| Archivo | Cambio |
|---|---|
| ui/sueldos_vista.py | Barra contextual, menús, columnas, panel de detalle, edición rápida, estados y diseño adaptable |
| ui/sueldos.py | Integración con la tabla de pagos existente |
| ui/papelera.py | Vista descriptiva, recuperación, deshacer y notificaciones |
| ui/papelera_datos.py | Proyección de lectura de papelera y fechas de auditoría |
| ui/componentes.py | Orden ascendente/descendente y marcador en encabezados |
| ui/navigation.py | Enrutamiento de atajos a acciones contextuales |
| ui/shell.py | Título de fase y acceso a exportar plantilla por el menú |
| ui/periodos.py | Registro de último retiro de periodo para Deshacer |
| test_ui_payroll.py | Siete pruebas nuevas de presentación y recuperación |
| verify_ui_phase3.py | Pruebas de GUI, flujo de edición y pago, exportaciones y capturas |
| evidencias/fase3/ | Capturas reales con datos sintéticos y resultados JSON/texto |

## Resultados y reproducibilidad

Entorno: Linux, Python 3.13.5, Tkinter, SQLite, Tesseract, Xvfb y Openbox. Objetivo Windows: Python 3.12. No se compiló ni ejecutó el EXE nativo en este entorno.

- 52/52 pruebas unitarias: 28 originales, 8 del kit de fase 0, 9 de Inicio y 7 de fase 3.
- Regresión gráfica de fases 0, 1 y 2: aprobada. Atajos y acciones de Inicio conservados.
- Fase 3: 22/22 aperturas de los 11 módulos en 1280×780 y 900×650 (área cliente); sin errores de callback. Los datos de demostración quedan intactos al navegar, cambiar columnas, ordenar y buscar.
- Edición rápida inválida y cancelada: no modifica datos. Edición confirmada: cambia solo el campo autorizado, invalida el importe y deja el monto previo intacto. Validar histórico, marcar pagado y reabrir fueron ejecutados mediante los controles existentes con datos ficticios y confirmaciones simuladas.
- Clic derecho: se comprobó la selección y la llamada al menú mediante un evento de prueba. CSV conserva los 15 campos originales y todas las filas visibles; XLSX conserva encabezados y número de filas. No se cambió el código de exportación de PDF ni de plantilla; no se repitió una prueba de generación de PDF en esta fase.
- Papelera: cancelar retiro, retirar, deshacer y restaurar el importe original aprobados; fecha de auditoría verificada por prueba unitaria.
- 20 archivos protegidos comparados mediante SHA-256, todos idénticos a fase 2. Incluye los 17 de la fase anterior más intercambio, reportes y pruebas unitarias de Inicio.
- `verification.py`: escenario real con 20 personas, 22 vínculos, 25 documentos, total histórico S/ 42,072.26 y 22 borradores de asistencia OCR; escenario ficticio con 11/11 marcaciones y S/ 2,509.26. Se conservan los informes originales y finales. Las verificaciones de OCR no constituyen una revisión manual de todas las capturas.

Durante el desarrollo se detectó que Openbox de la sesión de trabajo tenía una política global de maximizar y ocultar decoración; se usó la configuración estándar de Openbox en Xvfb para realizar las pruebas reproducibles. También falló una prueba de visibilidad del panel compacto; se corrigió la disposición y la prueba final pasó. El fallo intermitente reportado en la fase 2 sigue documentado en FASE2.md.

### Comandos

```sh
python -m unittest discover -v
xvfb-run -a -s '-screen 0 1600x1000x24' sh -c 'openbox --config-file /etc/xdg/openbox/rc.xml & sleep 1; python verify_ui_phase3.py --screenshots evidencias/fase3 --report evidencias/fase3/ui.json'
```

Para repetir la verificación de negocio, ejecuta `verification.py --self-test --report resultado.json --workbook "ruta/al/libro.xlsx"` en una sesión gráfica. Se usan bases temporales y no se necesita modificar la base de producción. Para Windows, usa `build_windows.bat` y `verificar_windows.bat` con la ruta de tu libro privado. No subir datos de trabajadores, claves ni bases de datos al repositorio.

## Límites y siguientes etapas

La interfaz de cálculo y formularios completos aún es la original, intencionalmente: el asistente salarial, alta de periodos, calendario principal de asistencia, plantillas rápidas de ajustes y arrastrar y soltar documentos corresponden a la fase 4. El modo oscuro persistente y la traducción general de mensajes de error se implementarán en fase 5. Los menús de columnas de Historial y Reportes todavía conservan el formulario anterior; la selección mediante casillas de esta entrega se aplica a Sueldos. El número final de clics se medirá con los flujos de fase 4 y 5 terminados. No se declara validación nativa de Windows ni se entrega un EXE precompilado.
