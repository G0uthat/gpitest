# GPI & ERCON 3.0 — Cambios y comprobaciones

## Uso
1. Descomprime el ZIP y ejecuta `run_windows.bat` (equipo con Python 3.12), o compila mediante `build_windows.bat`. El proceso de Windows sigue requiriendo el runtime Tesseract en el equipo de compilación.
2. En la barra lateral, abre 2026 o crea un año con **+ Año**. Un año puede existir sin meses. Selecciona **+ Mes** y el nombre del mes. Los meses se ordenan cronológicamente. Puedes copiar personal y condiciones del mes seleccionado sin copiar sus pagos ni asistencias.
3. En Personal, crea una ficha permanente aunque no exista un mes seleccionado. Abre la ficha y agrega un vínculo al mes. Una persona puede tener varias relaciones laborales. Las pestañas muestran datos, vínculos históricos, asistencia del mes, justificaciones, documentos y cumpleaños. Para ver otro mes, selecciona su carpeta y vuelve a abrir la ficha.
4. En Calendario de oficina, elige un mes. Los cumpleaños registrados aparecen cada año; los eventos de oficina se crean, editan o retiran pulsando sobre un día. Las justificaciones se muestran como referencia. Aprobarlas no concede automáticamente remuneración: revisa la asistencia y la regla salarial por separado.
5. Para comenzar desde cero, rellena `Plantilla_GPI_ERCON_V3.xlsx`. Cambia año y mes en Periodo. Crea códigos de persona únicos (P001, P002), y códigos de vínculo únicos (V001, V002). No cambies los encabezados. Para actualizar datos existentes, exporta la plantilla desde el programa y reutiliza sus códigos. No sustituyas códigos existentes por códigos nuevos. Los campos de fechas deben usar AAAA-MM-DD; las cuentas y DNI son texto. Importa desde Sueldos o Inicio con el mes correspondiente seleccionado. La plantilla permite añadir filas o actualizar condiciones del vínculo no pagado, pero las asistencias o justificaciones ya existentes que difieran deben modificarse en la ficha. Una fila inválida cancela toda la importación. Los importes de Liquidacion son solo de consulta y no se importan; se recalculan desde el programa. No contiene imágenes, ajustes manuales detallados ni evidencia documental; conserva el Excel original y los respaldos completos para esos datos.
6. El Excel original continúa admitido en un mes vacío. No se importa automáticamente la hoja CUMPLEAÑOS del archivo original, porque los nombres pueden ser ambiguos: registra o importa las fechas mediante la ficha/plantilla. No se incorporan datos personales reales al ZIP.
7. En la pantalla OCR no se muestra el índice de confianza. El algoritmo puede seguir usando puntuaciones internamente para interpretar la imagen, y el usuario ve únicamente las marcaciones y avisos de revisión. Las marcaciones pendientes no afectan el sueldo hasta validarlas.

## Migración y pruebas
La base local se conserva en su ubicación anterior. La migración a versión 3 crea una copia `gestion-pre-v3.sqlite` de bases versión 1 o 2 y añade tablas de años, fichas, justificaciones y eventos. Conserva los registros anteriores. Haz un respaldo adicional antes de actualizar en un equipo de trabajo.

- 28 pruebas unitarias exitosas (23 anteriores y 5 nuevas).
- Importación real: 22 vínculos, 20 fichas distintas; exportación y reimportación en el mismo periodo sin duplicarlos.
- La plantilla distribuida se leyó correctamente como plantilla vacía del periodo Noviembre 2026.
- Prueba gráfica en Linux/Xvfb: apertura de 11 módulos y ficha permanente. No se han validado todos los flujos manuales en Windows.

## Límites
No se incluye un EXE compilado. La base activa SQLite no está cifrada; los respaldos cifrados de V2 siguen disponibles. No se verificó de nuevo el OCR real completo ni proveedores externos en esta revisión; el motor OCR se conserva y cambia la presentación. Los cumpleaños del Excel original requieren revisión humana. Las justificaciones y eventos retirados quedan marcados como eliminados; todavía no aparecen en la papelera general. No se implementó eliminación de la carpeta de año completa. La exportación de plantilla es un intercambio de datos estructurados, no un respaldo integral ni un reemplazo de las liquidaciones validadas.
