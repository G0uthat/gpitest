# GPI & ERCON V5 — Fase 5 / cierre del rediseño

## Alcance de esta entrega
Versión acumulativa de las fases 0–5 sobre la V4. No sustituye la verificación del EXE nativo de Windows ni las pruebas de aceptación con personal real.

- Apariencia claro/oscuro desde Configuración. Se guarda con la clave `ui_theme` en la tabla `configuracion` existente. El valor predeterminado es claro; no se escribe hasta elegir una opción. Las preferencias no modifican periodos, reglas salariales, asistencia ni pagos.
- Tema aplicado a encabezados, fondos, tablas, estados, calendarios, menús, formularios y controles Tk/ttk. Se conserva el marco nativo y la barra lateral corporativa. Los diálogos propios del sistema operativo pueden seguir el tema del sistema.
- Ayuda contextual por módulo mediante el botón Ayuda (F1), conservando los atajos anteriores.
- Guía de primer uso en Inicio cuando no existen periodos. Ocultarla guarda `ui_welcome_seen`. No muestra un diálogo bloqueante ni altera la base en la apertura.
- Los avisos informativos y advertencias migraron a notificaciones temporales y barra de estado. Se conservan las confirmaciones de acciones críticas y los diálogos de error. Los errores conocidos se traducen a instrucciones; los desconocidos tienen texto genérico sin rutas, SQL, datos ni claves. Los resultados OCR siguen siendo revisables y la IA externa sigue siendo opcional con consentimiento.
- No se añadieron dependencias. El formato de plantilla, la lógica de negocio, las migraciones, seguridad y OCR permanecen intactos.

## Archivos
Nuevos: `ui/experiencia.py`, `test_ui_phase5.py`, `verify_ui_phase5.py`, `FASE5.md`, `PRUEBA_USUARIO.md`. Modificados respecto a fase 4: `ui/application.py`, `ui/shell.py`, `ui/kit.py`, `ui/navigation.py`, `ui/configuracion.py`, `ui/inicio.py`, `ui/sueldos.py`, `ui/sueldos_vista.py`, `ui/componentes.py`, `ui/calendario.py`, `ui/liquidacion.py`, `ui/documentos.py`, `ui/periodos.py`, `ui/periodo_asistente.py`, `ui/intercambio.py`, `ui/asistencia.py`, `ui/asistencia_vista.py`, `ui/ajustes.py`, `ui/papelera.py`, `ui/personal.py`, `ui/reportes.py` y README. Las comparaciones de SHA-256 de 23 archivos protegidos se incluyen en `evidencias/fase5/integridad.json`.

## Pruebas realizadas
Linux, Python 3.13 del entorno, Tkinter, Xvfb, Openbox. Python 3.12 sigue siendo la versión objetivo de Windows. `python -m unittest discover -p "test_*.py"`: 70/70, incluidos los 61 de fase 4 y nueve nuevos. `verification.py` con el Excel original: 20 personas, 22 vínculos, 25 imágenes, total histórico S/ 42,072.26, 22 filas OCR pendientes de la primera captura, sin alterar el importe. Caso ficticio: 11 marcaciones correctas, liquidación S/ 2,509.26, persistencia verificada. No se incluye el Excel original ni sus imágenes.

`verify_ui_phase5.py`: 44 aperturas (11 módulos × dos resoluciones × dos temas), sin errores de callback; persistencia del tema al reiniciar, bienvenida descartable, notificación no modal, error sin texto privado y comparación de la base sin cambios salvo las preferencias. Capturas reales con datos ficticios. Regresiones gráficas 0, 1, 2 y 3 aprobadas antes del último ajuste puramente visual de los menús y barras de desplazamiento; regresiones 4 y 5 aprobadas nuevamente después de ese ajuste. Resultados JSON y capturas en `evidencias/fase5/`.

Incidencia de prueba: las primeras ejecuciones de geometría fallaron porque la configuración local del gestor Openbox maximizaba todas las ventanas. Se reprodujo también en V4/Fase 4 y en Tk sin la aplicación. Al usar la configuración normal de Openbox, las pruebas pasaron en 1280×780 y 900×650. No se modificó el código para forzar las dimensiones de prueba.

## Limitaciones y verificación siguiente
- No se compiló ni ejecutó un EXE en Windows. Alt+Tab, barra de tareas, ajuste a bordes, DPI 125/150%, DPAPI, OCR empaquetado y DND opcional nativos siguen sin verificar allí. No se incluye un EXE.
- No se cifra la base SQLite activa; las medidas de seguridad y respaldos son las existentes. No se garantiza precisión universal de OCR ni la corrección administrativa de reglas no confirmadas.
- La comparación de clics es una estimación reproducible de recorridos a partir del código, no un estudio observado con usuarios. Los controles del sistema operativo pueden cambiar el número de clics. Ver `PRUEBA_USUARIO.md`.
- Las seis fases UX están implementadas en el alcance descrito; la aceptación de producción requiere las pruebas de usuario y Windows.
