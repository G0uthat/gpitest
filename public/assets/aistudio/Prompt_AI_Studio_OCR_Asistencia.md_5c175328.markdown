# Prompt para Google AI Studio — OCR de asistencia + exportación (GPI & ERCON)

> Adjunta en AI Studio: (1) el código fuente de la app (ZIP o los .py principales), (2) `Plantilla_Exportar_GPI_ERCON_Noviembre.xlsx` y (3) 3–4 imágenes de la carpeta `ejemplos` (por ejemplo `tira_reloj_Andres.png` y `tira_reloj_Angee.png`). Luego pega todo lo que sigue.

---

## Rol
Eres un ingeniero senior de Python. Vas a modificar mi app de escritorio **GPI & ERCON** (Python + Tkinter + SQLite; gestión de sueldos, asistencia y documentos de personal de dos empresas). Responde en español. Antes de escribir código, lee el código adjunto y dime en 5 líneas cómo está organizado (módulos, pantalla de Importar, tablas SQLite); luego implementa.

## Qué quiero (2 funciones)

### 1) OCR de la asistencia por trabajador
Hoy pego capturas del reloj biométrico en cada hoja del Excel y se las doy a una IA para que sume horas. Quiero que la app lo haga sola.

- Botón **"Leer asistencia (OCR)"** en la pantalla de asistencia/importar: elijo una o varias imágenes (PNG/JPG; también pegar desde el portapapeles).
- Cada imagen es una **tira del reloj** de **un trabajador** y **un mes**. Formato real (ver imágenes adjuntas):
  - Fila superior: `No : <n°>`, `Name : <nombre corto>`, `Dept :`.
  - Fila central: **30 columnas (días 1–30)**; cada celda tiene de **0 a 4 marcas `HH:MM`** apiladas verticalmente, en orden cronológico.
  - Fila inferior: el número del día (1…30) en azul.
- Usa la **API de Gemini** (modelo con visión, clave en variable de entorno `GEMINI_API_KEY`, nunca en el código) y pide **salida JSON estricta** (`response_mime_type="application/json"` con esquema). El modelo **solo transcribe**; **no suma ni calcula horas**.
- Esquema de salida por imagen:
```json
{
  "no_reloj": 23,
  "nombre_reloj": "andres",
  "dias": { "2": ["08:05","13:35","14:01","18:38"], "3": ["08:15","19:30"], "6": ["14:11"] },
  "dudas": [ {"dia": 12, "motivo": "marca ilegible"} ]
}
```
- Reglas de transcripción: solo días con marcas; mantener el orden vertical; formato 24 h `HH:MM`; si una marca no se lee con certeza, **no inventarla**: ponerla en `dudas`.
- Vincular la imagen con el trabajador de la base de datos: sugerir coincidencia por `nombre_reloj` (coincidencia aproximada contra Nombres/Apellidos) y dejar que yo confirme en una lista desplegable. Si hay homónimos entre empresas (Edson Reynoso y Andy Amaro están en GPI y ERCON), pedir la empresa.
- **Pantalla de revisión** antes de guardar: tabla editable por día (M1..M4), resaltar en amarillo las celdas con duda y en rojo los días con **marca única**; mostrar la imagen al lado. Nada se guarda hasta que yo pulse "Confirmar".
- Guardar en SQLite una tabla `asistencia_marcas` (empresa, dni, fecha, m1..m4, origen='OCR'|'manual', confirmado) y una vista/consulta de resumen mensual por trabajador.

### 2) Calcular horas en Python (no con la IA)
Importante: en mis pruebas la IA se equivocó al sumar (a Andres le dio 161 h 10 min; la suma correcta de sus propios días es **160 h 10 min**). Por eso las horas se calculan **en código determinista**. Implementa y **cubre con tests** esta regla (referencia en `horas.py`, adjunta abajo):

| Marcas del día | Cálculo de horas brutas |
|---|---|
| 4 | (M2−M1) + (M4−M3) → ya descuenta la pausa registrada |
| 3 | M3−M1 (tiempo corrido; falta el regreso de pausa) |
| 2 | M2−M1 |
| 1 | 0 y marcar **"REVISAR"** |
| 1 marca el día N y una marca **< 06:00** el día N+1 (solo esa) | turno nocturno: se une como salida del día N (ej. 08:05 el día 4 y 00:12 el día 5 ⇒ 16 h 07 min) |

- Calcular **horas brutas** y **horas netas** (netas = brutas − 1 h de refrigerio por cada día de jornada completa **sin pausa marcada**, es decir, días con 2 o 3 marcas y jornada ≥ 6 h). Hacer configurable: horas de refrigerio (por defecto 1), umbral de jornada completa (6 h) y hora de corte de madrugada (06:00).
- Mostrar el detalle día por día y el total (formato `H h MM min` y decimal), y dejar copiar el total.
- **Casos de prueba (tests) que deben pasar**, con mis datos reales de noviembre 2026:
  - *Andres* (días 2,3,4,5,6,7,9,10,11,12,13,19,20,23,24,25,26,27,30): brutas = **160 h 10 min**.
  - *Angee* (con turnos nocturnos días 4→5 y 20→21): brutas = **238 h 32 min**.
  - Más casos: día con 1 sola marca, día con 3 marcas, 4 marcas, tira vacía.

### 3) Botón "Exportar" junto a "Importar"
En la pantalla donde hoy está **Importar**, agrega un apartado **Exportar** que genere un **.xlsx plano y fácil de leer para el software** (ver `Plantilla_Exportar_GPI_ERCON_Noviembre.xlsx`, úsala como especificación exacta):
- Hojas: `Leeme`, `Personal`, `Asistencia_Marcas`, `Asistencia_Resumen`.
- Una fila = un registro; **sin celdas combinadas, sin fórmulas, sin saltos de línea dentro de celdas**; encabezado en la fila 1, congelado y con filtro.
- Fechas `AAAA-MM-DD`, montos con punto decimal, DNI como **texto de 8 dígitos** (conservar ceros iniciales).
- Banco, cuenta y CCI en columnas separadas (en mi planilla vienen mezclados en una sola celda con saltos de línea).
- Opciones antes de exportar: mes, empresa (GPI / ERCON / ambas), y qué hojas incluir.
- **El Importar debe leer exactamente ese mismo formato** (ida y vuelta sin pérdida). Validar al importar: DNI de 8 dígitos, fechas válidas, montos numéricos, duplicados por (empresa, DNI), y mostrar un reporte de errores por fila en vez de fallar en silencio.
- Exportar también una versión `.csv` UTF-8 con BOM por hoja (para abrir bien en Excel en español).

## Cosas que vi en mi planilla actual (tenlas en cuenta al importar)
- Hoja `Noviembre`: encabezados en la fila 6, datos desde la fila 7; el título dice "Mes Octubre 2026" pero el archivo es de noviembre.
- Columnas: Personal, Empresa, Apellidos, Nombres, DNI, Régimen Laboral, Cargo, Proyecto, Fecha de Ingreso, Sueldo, Descuento, Horas extras, Monto a pagar, Estado, cuentas BCP/Interbank/BBVA, Moneda, Estado.
- **Apellidos y Nombres están invertidos en algunas filas** (ej. DNI 71849585); ofrecer corregirlo.
- Un DNI con cero inicial (`08041547`) a veces se guarda como número: tratarlo siempre como texto.
- Fechas de ingreso con formatos mezclados (`9/1/2026` y `08/10/2026`): pedir formato al importar o normalizar con aviso.
- Hay fórmulas con cálculos a mano (p. ej. `=1230-123.17`, `=9.33*9`); al importar quedarse con el valor numérico.
- Hay filas incompletas (sin cargo, sin sueldo, o solo un nombre) y personas repetidas en GPI y ERCON.
- Pestañas por trabajador con notas ("falto el día 24", "considerar horas extras", "se descuenta un día de trabajo"): guardar como campo `Observacion` por trabajador y mes.

## Cómo quiero la respuesta
1. Resumen de la arquitectura actual y plan de cambios (máx. 15 líneas).
2. Código **completo** de cada archivo nuevo o modificado (no fragmentos con "..."), indicando ruta y qué cambia.
3. Migración SQLite segura (no borrar datos existentes) con `CREATE TABLE IF NOT EXISTS`.
4. Tests con `pytest` para el cálculo de horas y la ida y vuelta Exportar→Importar.
5. Instrucciones de instalación (`pip install google-genai openpyxl pillow rapidfuzz`) y cómo configurar `GEMINI_API_KEY`.
6. Interfaz coherente con la app actual: botones grandes, mensajes en español claro, barra de progreso para el OCR, y manejo de errores (sin internet, clave faltante, imagen ilegible) con mensajes entendibles.

Hazlo por etapas: primero Exportar/Importar, después el cálculo de horas con tests, y al final el OCR con la pantalla de revisión. Al terminar cada etapa, espera mi "continúa".

## Apéndice: `horas.py` (referencia de la regla)
(Adjunta el contenido del archivo `horas.py` incluido en este paquete.)
