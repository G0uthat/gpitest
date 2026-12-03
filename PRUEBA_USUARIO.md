# Pruebas de aceptación con el personal administrativo

Hacerlas con una base de pruebas, no con la planilla en producción. Usar la plantilla incluida o datos ficticios. No marcar un pago real de prueba. Anotar clics, tiempo, errores, dudas y si pudo acabar sin ayuda. Probar en claro y oscuro; repetir en Windows a 100%, 125% y 150%.

## 1. Crear un periodo e importar
Partir de Inicio, año existente seleccionado, sin el mes de destino. Usar un mes distinto al predeterminado y un Excel válido ya localizado.
- V4 (9 clics estimados): + Mes, abrir lista, elegir mes, Crear mes, Importar Excel, elegir archivo, Abrir, confirmar importación, cerrar mensaje informativo.
- V5 (8): + Mes, abrir lista, elegir mes, opción Importar Excel, Crear mes, elegir archivo, Abrir, confirmar importación.
- Éxito: mes correcto, registros sin duplicados, confirmación visible y ningún cambio en otro periodo.

## 2. Calcular y marcar un pago
Partir de Inicio con un vínculo ficticio como primer pendiente de cálculo, sin asistencia incompleta; condiciones salariales ya aprobadas. Introducir campos con Tab/teclado en ambas versiones.
- V4 (8): Sueldos, seleccionar fila, Calcular, confirmar formulario, confirmar liquidación, seleccionar fila nuevamente, Marcar pagado, confirmar.
- V5 (7): acción Sueldos de Calcular en Inicio (preselecciona primer pendiente), Calcular, confirmar formulario, Aplicar y guardar, seleccionar fila nuevamente, Marcar pagado, confirmar.
- Éxito: vista previa entendible, importe correcto, estado pagado y registro de auditoría. No se realiza ninguna transferencia.

## 3. Revisar un documento
Partir de Inicio con un documento ya cargado y asociado, sin borradores OCR previos; documento es el primer pendiente y no requiere corregir ninguna fila.
- V4 (6): Documentos, seleccionar documento, Revisar/OCR, OCR local, Crear asistencia pendiente, confirmar.
- V5 (5): pendiente Documentos desde Inicio (preselección), Revisar/OCR, OCR local, Crear asistencia pendiente, confirmar.
- Éxito: el usuario compara imagen y datos, las jornadas se guardan pendientes y no se aplican descuentos hasta su aprobación.

Los conteos son recorridos de referencia revisados en código, no mediciones de usuarios. Se cuentan clics de selección y confirmación (incluido el selector de archivo), no escritura, Tab ni desplazamientos. Si el usuario corrige marcaciones o necesita otro trabajador, el conteo aumenta. Las confirmaciones críticas se mantienen intencionalmente.
