# GPI & ERCON V5.1 — Guía y ayudas contextuales

## Uso
- En Configuración → Guía y ayudas → Abrir guía interactiva puedes repetir el recorrido en cualquier momento. También se ofrece desde la pantalla de primer uso y desde Ayuda (F1).
- Son 12 pasos que cubren los 11 módulos; Sueldos se revisa al importar y al liquidar. Anterior, Siguiente, Salir y Finalizar controlan la guía. Ver pantalla abre el módulo real sin ejecutar operaciones ni crear datos. La guía es una ventana no modal, desplazable, y puede cerrarse con Esc. Si hay un formulario modal activo, espera a cerrarlo para cambiar de pantalla.
- Deja el cursor quieto sobre un control relevante aproximadamente 700 ms. No es necesario mantener presionado ningún botón. Las ayudas aparecen con los colores del tema actual y desaparecen cuando el cursor sale, al pulsar una tecla, al hacer clic o cuando se destruye el control.
- Incluye explicaciones para los selectores, filtros, campos salariales, asistencia, formularios, ajustes, calendario, OCR, respaldos y funciones administrativas. Calcular y Marcar pagado también explican condiciones de disponibilidad. Se excluyen controles evidentes (Aceptar, Cancelar, Confirmar, etc.) y campos personales inequívocos. Los menús y diálogos nativos no se sustituyen.
- En Configuración puedes desactivar Mostrar ayudas al pasar el cursor. La preferencia se conserva con la configuración local existente; no hay migración ni dependencia nueva. F1 sigue disponible incluso si desactivas los tooltips.

## Pruebas
- 75/75 unitarias aprobadas (70 anteriores, 5 nuevas).
- 24 pasos de la guía abiertos en pruebas gráficas (12 por tema), con prueba de reapertura, anterior/siguiente, finalizar, modalidad no bloqueante y persistencia de la preferencia.
- Tooltips de encabezado, botón Calcular deshabilitado y formulario modal verificados en los dos temas. Confirmado que no quitan el bloqueo modal y desaparecen al salir o destruir el control.
- Regresión gráfica de fase 5: 44/44 aperturas de módulos (dos resoluciones y dos temas), sin errores de callback.
- verification.py: caso ficticio y real aprobados. Total histórico S/ 42,072.26; caso ficticio S/ 2,509.26; OCR ficticio 11/11 marcas. El Excel real se utilizó en una base temporal y no se incluye en el paquete.
- Se compararon los archivos protegidos con el ZIP final de V5. El motor salarial, OCR, almacenamiento, seguridad, servicios, importador, plantilla y formatos no han cambiado.
- Una primera ejecución gráfica falló por la configuración local de Openbox; se repitió con su configuración estándar y todas las verificaciones finales pasaron.

## Límites
Verificado en Linux con Xvfb y Openbox. No se ha compilado ni probado el EXE en Windows; conviene verificar tooltips en múltiples monitores y escalado DPI. La guía no ejecuta automáticamente las operaciones descritas. Las ayudas son selectivas, no etiquetas universales en todos los widgets ni en cuadros de diálogo nativos. El programa no añade información ficticia al almacenamiento del usuario.

Para compilar, ejecutar build_windows.bat desde CMD con Python 3.12 y Tesseract instalados, como en V5. No borrar el directorio de datos existente al actualizar.
