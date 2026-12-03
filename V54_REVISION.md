# GPI & ERCON V5.4 — Revisión salarial unificada

## Uso

1. Abre Sueldos, selecciona un vínculo y pulsa **Revisar** (también disponible en el menú contextual).
2. Revisa las cinco pestañas: Importes, Asistencia, Justificaciones y ajustes, Documentos, Origen del cálculo.
3. **Calcular** abre el asistente salarial existente con sus condiciones y vista previa. **Validar y revisar siguiente** confirma explícitamente el importe actual sin recalcular y abre el siguiente vínculo pendiente de la lista filtrada. **Siguiente pendiente** avanza sin validar el actual.
4. Registra el pago únicamente mediante la acción habitual Marcar pagado, una vez realizado fuera de la aplicación.

La comparación muestra los datos originales del Excel si están conservados, los importes actuales y el último cálculo guardado cuando existe. No trata un cálculo antiguo como una vista previa nueva. Sin dato no significa cero. Las diferencias de jornadas se muestran únicamente para asistencias aprobadas con minutos efectivos y esperados. Los documentos sin asignar no se vinculan automáticamente. Las imágenes se cargan bajo demanda; la vista previa PDF muestra la primera página. Para editar una jornada o una justificación se mantienen los módulos originales. El botón de documento completo abre la revisión OCR existente; al cerrarla se puede volver a Revisar desde Sueldos.

El nuevo flujo no cambia reglas de cálculo, validación, seguridad, esquema SQLite ni formatos de intercambio. La validación histórica conserva sus restricciones y confirmación anteriores; una advertencia visible señala evidencia pendiente sin imponer una regla administrativa nueva. No registra pagos automáticamente. Los vínculos de Planilla y RH se revisan de forma independiente.

## Publicar en GitHub

Descomprime el ZIP. Los archivos están en la raíz, incluida la carpeta `.github/workflows/`. En un repositorio privado vacío, sube estos archivos (no el ZIP como único archivo). Para una actualización de un repositorio existente, trabaja sobre una rama nueva y revisa los cambios antes de fusionarla. No subas el Excel real, bases de datos, respaldos, archivos OCR, documentos de trabajadores ni claves. Los historiales técnicos anteriores se conservan como referencia; las antiguas capturas generadas se omiten para que el repositorio sea liviano. Se incluyen únicamente nuevas capturas de datos ficticios en `docs/capturas/`.

En GitHub: Actions → Build and verify Windows → Run workflow. Si termina correctamente, abre la ejecución y descarga `GPI_ERCON-Windows` en Artifacts. El informe `Windows-test-report` permite comprobar el caso ficticio del binario compilado. La plantilla Excel vacía es la única excepción a la exclusión de hojas de cálculo del `.gitignore`.

En Windows local: instala Python 3.12 x64 y Tesseract en el equipo de compilación y ejecuta `build_windows.bat` desde CMD. Para verificar el Excel real solo en tu PC, ejecuta `verificar_windows.bat` indicando su ruta, sin publicarlo en GitHub.

## Pruebas de V5.4

- Python 3.13.5 en Linux: 81 pruebas unitarias aprobadas (75 anteriores y 6 nuevas).
- `verify_ui_v54.py`: 44 aperturas (11 módulos × 2 temas × 2 resoluciones); confirmación/cancelación, avance al siguiente, miniatura y revisión sin escritura verificadas con datos ficticios. Se corrigió una pérdida de selección tras actualizar la búsqueda y una nota recortada a 900 px.
- `verification.py`: escenarios ficticio y real aprobados; el total histórico se conserva, sin modificación de reglas salariales. La prueba ficticia obtiene S/ 2,509.26 con 11 marcaciones reconocidas.
- No se ha compilado ni ejecutado el binario Windows desde este entorno. GitHub Actions incluido, ejecución pendiente del usuario. Se mantiene el motor OCR y la ventana V5.3; su estabilidad nativa debe comprobarse en Windows.

Archivos principales nuevos: `ui/revision.py`, `ui/revision_datos.py`, `test_ui_revision.py`, `verify_ui_v54.py`. Integración: `ui/sueldos.py`, `ui/sueldos_vista.py`, `ui/guia.py`, `ui/ayudas.py`, `ui/experiencia.py`, `ui/shell.py`. Actualización de documentación y `.gitignore`.
