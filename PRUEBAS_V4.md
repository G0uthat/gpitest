# GPI & ERCON V4 — resultados de verificación

**Entorno real de ejecución:** Linux x86_64, Python 3.13, Tesseract local, Tkinter/Xvfb. Se ejecutó el código fuente, no un binario Windows. No hay EXE precompilado en el ZIP. Los scripts Windows están preparados, pero su ejecución y resultados siguen pendientes. El Excel original, sus imágenes y sus datos individuales no se incluyen en el ZIP.

## Prueba 1: Excel original del usuario

- 22 vínculos de 20 personas; 25 documentos recuperados, 11 sin asociación automática inequívoca.
- Total histórico individual: S/ 42,072.26, sin duplicar la celda M26 del Excel original. Se preservó el total después de importar 22 asistencias borrador desde la primera captura; no se aprobaron ni se recalcularon sueldos históricos.
- Primera captura: cotejo visual independiente de los 22 días con marcaciones y las 40 horas individuales (marcas de reloj, no duración). Los 22 días y las 40 marcas coincidieron exactamente, sin días extra ni duplicados. Las cuatro marcas aisladas de madrugada/entrada conservan sus fechas y requieren revisión; no se fusionan automáticamente.
- OCR ejecutado sobre las 25 imágenes: 14 cuadrículas reconocidas, 250 filas candidatas, 0 filas detectadas sin día; 11 documentos procesados como texto (no se generan asistencias a partir de resúmenes). No se realizó cotejo exhaustivo de las 250 filas, por lo que no se garantiza exactitud global ni ausencia de omisiones.
- 11 módulos abiertos sin errores de callback en la prueba; maximización y restauración de la ventana sin marco verificadas en Xvfb. Botones principales visibles a 900 px de ancho.

## Prueba 2: caso ficticio reproducible

Sueldo S/ 2,500; divisor de 30 días y jornada de 9 horas, sin recargo, valores ficticios elegidos para probar el motor y no reglas legales. El programa genera una imagen biométrica de prueba y ejecuta Tesseract sobre ella. OCR: 5 días con marcas, 11 marcas, coincidencia exacta, sin días extra ni duplicados.

| Día | Marcaciones | Refrigerio | Jornada esperada | Resultado |
|---|---|---:|---:|---|
| 1 | 08:00 18:00 | 60 min | 9 h | 9 h efectivas |
| 2 | 08:00 17:00 | 60 min | 9 h | 1 h faltante |
| 3 | 08:00 13:00 14:00 20:00 | Ya descontado | 9 h | 2 h adicionales |
| 4 | 08:00 | — | 9 h | Pendiente; para cerrar el caso se sustituye por permiso remunerado aprobado ficticio de 9 h, no se inventa salida |
| 5 | Sin marcas | — | — | Sin registro; no se descuenta |
| 6 | 22:00 06:00 | 0 min | 8 h | 8 h efectivas con cambio de día confirmado |

Primero se guardan los cinco borradores y se verifica que bloquearían una liquidación que usa asistencia. Después se revisan, se aprueban explícitamente y se calcula: S/ 9.26 de descuento, S/ 18.52 de horas adicionales, S/ 2,509.26 neto del ejemplo antes de otros conceptos. La liquidación se conserva al abrir otra conexión SQLite. Se comprueban los 11 módulos y el control de tamaño de ventana.

## Pruebas unitarias

28/28 aprobadas. Dos escenarios de integración aprobados. Los resultados agregados están en RESULTADOS_V4.json. La prueba del EXE debe producir su propio informe (platform Windows, frozen true), que no se ha generado aquí. El script `build_windows.bat` exige Tesseract e incluye su distribución en el ejecutable; luego ejecuta el escenario ficticio desde ese mismo EXE y falla si no supera la prueba. `verificar_windows.bat "ruta al Excel.xlsx"` ejecuta también el escenario real del libro original en una base temporal. No subir archivos privados a GitHub. La prueba de arrastre, minimización/restauración desde barra de tareas, monitores múltiples, escalado DPI y ejecución en segundo equipo sin dependencias debe realizarse manualmente en Windows. La protección de acceso no cifra la base de datos activa.

## Recomendación para el sistema biométrico

Primera opción: exportación oficial XLSX/CSV de marcaciones crudas (ID de empleado, fecha y hora, tipo si existe), sin manipular huellas. Después: integración mediante API de solo lectura documentada por el proveedor, con permiso del administrador, si existe. Mantener OCR como alternativa para capturas existentes y revisión. No conectar ni extraer datos de la web sin autorización. Para desarrollar el adaptador específico se necesita identificar el proveedor y formato de exportación, sin credenciales ni datos personales en el repositorio.
