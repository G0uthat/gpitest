# Actualización V5.4 — Revisión salarial

Consulta [V54_REVISION.md](V54_REVISION.md) para el nuevo flujo de revisión y las instrucciones para GitHub Actions.

# GPI & ERCON V5.3 — Recorrido enfocado y estabilidad

V5.3: la guía cambia automáticamente de pantalla y destaca controles reales con un recuadro. En Windows se intenta atenuar el entorno. Arrastre agrupado y limpieza de observadores de formularios. Consulte [V53_ESTABILIDAD.md](V53_ESTABILIDAD.md).

Versión 5.2 (base): ventana principal con barra de título propia, estilo moderno claro/oscuro y opción de marco nativo en Configuración → Apariencia. Conserva la guía y las ayudas de V5.1. Consulta [V52_APARIENCIA.md](V52_APARIENCIA.md) y `evidencias/v52/` para detalles y pruebas. Para generar el EXE: Python 3.12, Tesseract y `build_windows.bat`. La rama nativa de Windows aún requiere verificación.

---

# Actualización V5 — Fase 4

Entrega acumulativa de fases 0–4. Consulta [FASE4.md](FASE4.md) para formularios tipados, selector de fechas, asistente de cálculo, calendario de asistencia, alta de mes, ajustes rápidos y revisión OCR. Las pruebas y capturas están en `evidencias/fase4/`. El arrastre nativo es opcional (`requirements-optional.txt`); el selector de archivos sigue disponible. Compilación mediante `build_windows.bat` con Python 3.12 y Tesseract.

---

# Actualización V5 — Fase 3

Entrega acumulativa de fases 0–3. Consulta [FASE3.md](FASE3.md) para la barra de acciones, selección de columnas, panel de detalle, edición rápida, Papelera y Deshacer. Las capturas y los informes se encuentran en `evidencias/fase3/`. La compilación sigue utilizando `build_windows.bat` y Python 3.12. El código de cálculo y almacenamiento no se ha modificado.

---

# Actualización V5 — Fase 2

Entrega acumulativa. Consulta [FASE2.md](FASE2.md) para Inicio guiado, pendientes, flujo del mes y verificación de fase 2. Consulta [FASE1.md](FASE1.md) para navegación, encabezado, atajos, pruebas y capturas nuevas, y [FASE0.md](FASE0.md) para la arquitectura y el kit visual. La gestión de periodos se realiza desde el encabezado Empresa · Año · Mes y el menú Carpetas. El resto de este documento conserva las instrucciones administrativas de V4; el marco personalizado fue sustituido por el marco nativo del sistema.

---

# GPI & ERCON V4 — actualización de interfaz y verificación

V4 conserva el formato de datos y la plantilla V3. Lee primero NOVEDADES_V4.md y PRUEBAS_V4.md. El ZIP contiene fuente, no un ejecutable precompilado.

**Windows (equipo de compilación):** descomprime, instala Python 3.12 x64 y Tesseract, ejecuta `build_windows.bat`. El script compila `dist\GPI_ERCON.exe` con OCR y ejecuta una prueba ficticia de ese mismo binario. Para probar además el libro real sin modificar la base de producción:

```bat
verificar_windows.bat "C:\ruta\Planilla_Personal_GPI_ ERCON_Noviembre_v1.xlsx"
```

El resultado se escribe en `prueba_windows.json`. Debe indicar `platform: Windows`, `frozen: true`, `passed: true` y ambos escenarios. No se ha ejecutado ese flujo nativo desde Linux. El usuario final puede usar el EXE sin instalar Python ni Tesseract si el empaquetado se verifica correctamente en Windows. No subir libros reales ni datos bancarios al repositorio.

---

## Documentación conservada de V3

# Versión 3.0

Consulta **NOVEDADES_V3.md** para el manual de las carpetas, fichas, calendario y plantilla de intercambio. Esta versión usa el mismo almacenamiento local y conserva los módulos de V2.

# GPI & ERCON — Gestión administrativa 2.0

Aplicación de escritorio local en Python/Tkinter, SQLite y OCR Tesseract. Esta versión amplía la primera entrega: motor de asistencia y liquidación, documentos estructurados, PDF, respaldo cifrado, contraseña, API optativa y migración de datos. No requiere una cuenta remota para su operación principal.

## Para utilizarla en Windows

### Código fuente (equipo de desarrollo)
1. Extraer el ZIP. Instalar Python 3.12 de 64 bits en el equipo donde se construirá el programa.
2. Instalar Tesseract OCR de Windows en `%ProgramFiles%\Tesseract-OCR` (incluyendo el archivo `tessdata\eng.traineddata`) o colocar la distribución completa de Tesseract en `ocr_runtime`. No se incluyen binarios de terceros en este ZIP.
3. Ejecutar `run_windows.bat` para abrir el código fuente. Instala dependencias en `.venv`; necesita conexión durante la instalación.
4. Ejecutar `build_windows.bat` para producir `dist\GPI_ERCON.exe`. El script valida dependencias, ejecuta pruebas y añade el runtime OCR al EXE. Si no detecta Tesseract, se detiene en lugar de crear un ejecutable sin OCR.
5. Probar el EXE en un equipo Windows limpio. El objetivo de este empaquetado es que los usuarios finales no instalen Python ni Tesseract. La compilación Windows y el funcionamiento del binario en un segundo equipo todavía no están verificados.

Opcional: subir únicamente este código a un repositorio privado y ejecutar la acción manual `Build Windows` incluida en `.github/workflows/windows.yml`. El workflow está preparado pero no se ha ejecutado. No subir planillas, DNI, claves, respaldos ni archivos SQLite. No se entrega un EXE precompilado: el entorno de verificación es Linux.

## Primer uso

1. Abrir **Configuración → Contraseña**, definir una contraseña local, y elegir la protección del disco apropiada. La base activa y los respaldos SQLite normales no están cifrados: para datos reales se recomienda una unidad protegida (por ejemplo BitLocker) y permisos de Windows restringidos. No usar una carpeta pública o compartida sin controles.
2. Crear **Noviembre 2026**, si se confirma que ese es el periodo correcto. La hoja del archivo se llama Noviembre pero su encabezado indica Octubre de 2026. No se asigna automáticamente el mes conflictivo.
3. En Inicio o Sueldos, pulsar **Importar Excel** y seleccionar el Excel original. La aplicación muestra recuento y periodo; solo permite importar en un periodo vacío para evitar duplicaciones. Excluye CUMPLEAÑOS y Hoja14 como datos operativos. No modifica el archivo de origen.
4. Revisar los importes históricos. El programa conserva cifras originales de cada fila, no vuelve a añadir el total duplicado. Los importes sin base salarial o sin validación permanecen pendientes.
5. En Sueldos, validar manualmente un importe histórico comprobado o calcularlo con una regla explícita. Los cambios posteriores en las jornadas o ajustes invalidan la liquidación; no se sustituye silenciosamente un importe histórico.

## Uso cotidiano

**Inicio:** indicadores, totales por empresa/proyecto y documentos pendientes. **Sueldos:** búsqueda, filtros, ordenamiento, columnas visibles, edición de vínculo, detalle, validación, pagos, exportaciones. **Personal:** vínculos independientes por persona, ficha y datos bancarios previa confirmación; no fusiona contratos. **Asistencia:** tabla, calendario mensual, jornada de dos o cuatro marcas, refrigerio, minutos esperados, campo/viaje/permiso, aprobación explícita. **Documentos:** cargar imágenes/PDF, asociar al vínculo correcto, revisar OCR con zoom y recorte, corregir y guardar como borrador. **Descuentos y horas extras:** registrar conceptos independientes, importe fijo, horas o días; retirar/recuperar ajustes. **Historial:** consultar vínculos de todos los periodos, con filtros. **Reportes:** exportación XLSX, PDF, CSV de la vista. **Papelera:** recuperación lógica. **Configuración:** cierre y reapertura, respaldo, restauración, contraseña, API, auditoría.

### Asistencia y OCR

- El estado `Marcado` requiere dos o cuatro marcas para aprobarse. Para turno nocturno hay que declarar que cruza medianoche. Si existen cuatro marcas, refrigerio adicional debe ser cero. Una marca aislada o tres marcas son pendientes.
- Los días vacíos no se convierten en faltas. Para una falta explícita se selecciona `Inasistencia` y minutos esperados. Descanso, campo, viaje o permiso necesitan minutos efectivos y esperados expresos antes de aprobarse.
- El OCR local usa las líneas verdes de las cuadrículas biométricas del archivo y la posición de los números de día y las horas. Presenta candidatos con confianza mínima de caracteres; no equivale a garantía de exactitud. Capturas de texto y resúmenes IA no se convierten automáticamente en marcaciones. El OCR no empareja automáticamente marcas entre días: revisar manualmente las salidas tras medianoche.
- En `Lectura de documentos` selecciona la evidencia, asóciala al vínculo, ejecuta OCR. Usa doble clic en una fila para corregir; puedes añadir o quitar filas, unir marcas que pertenecen a la misma jornada, y recortar la imagen con el ratón. Las ejecuciones sucesivas añaden candidatos; elimina duplicados antes de confirmar. `Crear asistencia pendiente` no sobrescribe registros y no aprueba sueldos. Después revisa cada día en Asistencia: indica refrigerio y minutos esperados; aprueba solo lo comprobado.

### Motor salarial

- Base ordinaria = sueldo / días divisor / horas jornada. No existe divisor de aplicación universal. La regla solicita ambos.
- Pago proporcional = sueldo × días trabajados / divisor de días, si se declara un prorrateo; de lo contrario el sueldo base completo.
- Asistencia aprobada: por jornada, faltante = máx(esperados − efectivos, 0); extra = máx(efectivos − esperados, 0). La suma de minutos se convierte a horas decimales. Los días no informados no computan.
- Descuento = horas faltantes × tarifa ordinaria. Extra = horas adicionales × tarifa ordinaria o tarifa personalizada × factor aprobado. Redondeo monetario HALF_UP, dos decimales.
- Ajustes: descuentos/ingresos fijos, horas o días; tarifa explícita o de la regla. La cantidad y el monto son distintos. Evitar aplicar una ausencia tanto en prorrateo como en descuento, o una hora tanto en asistencia como en ajuste. Los ingresos fijos aparecen en el detalle aunque no forman parte de la columna de horas extras.
- Pago combinado: seleccionar un vínculo, `Pago combinado`, y un segundo vínculo ya pagado y validado de la misma persona y periodo. La base será el total acordado menos el pago origen; luego se aplican únicamente los ajustes aprobados del destino. No se encadenan relaciones; modificar el origen invalida el cálculo dependiente o impide modificarlo si ya está pagado.
- `Calcular` muestra una previsualización, exige confirmación y guarda un detalle histórico. Si se eligió usar asistencia y quedan jornadas registradas sin aprobar, bloquea el cálculo. Un historial sin registros de asistencia no se interpreta como ausencia. La selección de base, divisor, jornada, tarifas y factores debe ser administrativa; no supone conformidad legal.
- `Marcar pagado` registra un estado contable; no efectúa transferencias. Exige importes validados. Para corregir un pago confirmado, reabrirlo explícitamente. Periodos cerrados no son editables por las operaciones normales.

## Periodos y datos

Se crean meses de forma manual; se puede crear vacío y luego importar, o copiar vínculos y condiciones salariales de otro periodo. Al copiar no pasan asistencia, documentos, ajustes ni pagos. El importe nuevo queda vacío. Las reglas de liquidaciones se guardan como instantáneas; los datos de identidad permanentes pueden actualizarse para todos los vínculos. No renombrar meses con registros: la opción se limita a meses vacíos para preservar fechas.

Almacenamiento: `%LOCALAPPDATA%\GPI_ERCON\gestion.sqlite` (en Linux, `~/.local/share/GPI_ERCON`; variable de entorno `GPI_DATA_DIR` opcional). Se conservan las imágenes como BLOB y las reglas como JSON, con identificadores estables. Al migrar una base de la primera versión, se genera `gestion-pre-v2.sqlite` antes de modificar su esquema. Las imágenes antiguas sin periodo se pueden asociar manualmente al periodo correcto.

## Protección y respaldo

La contraseña se almacena con hash scrypt y sal aleatoria; bloqueo manual. Claves API: DPAPI de Windows, ligadas a la cuenta de Windows que las configuró. Reingresar la clave al migrar de equipo. La API acepta un endpoint compatible con Chat Completions, HTTPS o localhost; requiere consentimiento explícito antes de enviar la página visible. Prueba de conexión sin datos salariales; la respuesta IA se añade como texto, no se aprueba. No se ha comprobado con credenciales o proveedores reales.

Respaldo SQLite incluye toda la información, imágenes y configuración; no está cifrado. `Respaldo cifrado` genera `.gpibak` con AES-GCM y una contraseña independiente; restauración valida autenticidad, integridad y relaciones. Para crear/restaurar se usa una copia temporal local; no equivale a cifrado de la base activa. Configuración permite respaldo automático al cerrar (normal, sin cifrado). Se crea respaldo previo al restaurar o archivar un periodo. Mantener copias fuera del equipo bajo control de acceso. No se implementa protección contra un administrador del sistema o alguien con acceso directo a SQLite.

## Pruebas

`python -m unittest discover -p "test_*.py" -v` (23 pruebas). `python test_ocr_real.py "ruta-al-excel.xlsx"` prueba OCR con las imágenes anchas, solo imprime recuentos. `PRUEBAS.md` documenta resultados de esta entrega; `ANALISIS.md` contiene las fórmulas del original y los puntos que necesitan confirmación. `ESTADO_REQUISITOS.md` documenta limitaciones respecto de la especificación.

## GPI & ERCON V5 — entrega acumulativa fase 5

Configura la apariencia desde Configuración → Apariencia (Claro/Oscuro); la elección se conserva al reiniciar. Pulsa F1 o Ayuda para consultar la pantalla actual. La guía inicial aparece en una base sin periodos. Consulta FASE5.md y PRUEBA_USUARIO.md para las pruebas realizadas y aceptación. Las fases 0–4 están incluidas. Para compilar en Windows instala Python 3.12 x64 y Tesseract y ejecuta `build_windows.bat` desde CMD. Para probar el EXE con el archivo real usa `verificar_windows.bat` con su ruta local; no subas información real a repositorios. No se ha verificado un EXE Windows en esta entrega.

## V5.1 — Guía y ayudas
Consulta [GUIA_V51.md](GUIA_V51.md) para abrir el recorrido y activar/desactivar las ayudas emergentes.
