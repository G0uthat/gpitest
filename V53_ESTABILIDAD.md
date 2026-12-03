# GPI & ERCON V5.3 — Recorrido enfocado y estabilidad

Actualización acumulativa de V5.2. Referencia visual: https://xnrltweaks.com/ (presentación web: control real en primer plano, controles secundarios atenuados). No se instaló ni ejecutó el programa de referencia.

## Guía
- 12 pasos, cambio automático a la pantalla correspondiente, recuadro alrededor de un control real y tarjeta próxima con instrucciones y progreso. No utiliza capturas para dibujar el recorrido, ni modifica registros.
- Windows: cuatro paneles semitransparentes reutilizables delimitan el recuadro; esta rama necesita prueba real en Windows. Linux/X11: se usa contorno visible, sin oscurecer el resto para no depender de un compositor.
- Si el control no existe (por ejemplo, en un mes vacío), se señala la entrada del módulo. Pulsar el control real termina el recorrido antes de ejecutar la acción. Esc y Salir lo cierran. Configuración → Guía y ayudas → Abrir guía interactiva vuelve a abrirlo.
- Se suspenden las ayudas emergentes durante el recorrido y el arrastre. Los recuadros y la tarjeta se ocultan al minimizar, y se reposicionan después de mover la ventana. Los observadores globales se registran una sola vez.

## Estabilidad
- Se eliminó SendMessageW síncrono del arrastre de la barra de título. Se utiliza un único movimiento pendiente (intervalo de 16 ms). Windows utiliza SetWindowPos con firmas de punteros declaradas; Linux emplea geometry. Se conserva el marco visual personalizado. No se usa overrideredirect en la ventana principal.
- Se descartan movimientos pendientes al ocultar/cerrar; se evita volver a aplicar el marco si ya está activo. Los eventos Configure de widgets hijos no actualizan los controles de maximización.
- Los observadores de variables de formularios, búsquedas y creación de periodos se eliminan al destruir sus controles; se cancela la búsqueda pendiente al cambiar de vista.
- Si se arrastra desde maximizado, primero se restaura; hace falta iniciar un nuevo arrastre. El ajuste magnético de la barra personalizada no se ha verificado; marco del sistema disponible en Configuración → Apariencia.

## Pruebas de esta entrega
Linux, Python 3.13.5, Tk 8.6, Xvfb y Openbox con configuración normal. Windows objetivo sigue siendo Python 3.12.
- 75 pruebas unitarias aprobadas (unittest discover).
- verify_ui_v53.py: 48 pasos (12 × 2 temas × 2 tamaños), 28 ciclos de arrastre con 201 eventos cada uno, 28 ciclos de apertura/cierre de formularios y guía; 0 excepciones de callback. Controles de guía visibles y tarjeta sin superposición con el botón de importación.
- Medición RSS tras calentamiento: 129184 KiB → 129220 KiB (+36 KiB); 472 comandos Tcl, 2 temporizadores, 15 imágenes en ambos puntos. No implica que se haya eliminado toda fuga de memoria ni reproduce el cierre de Windows.
- verify_ui_v52.py: 44 aperturas de módulos; marco exterior cero en X11; mover/minimizar/restaurar y marco nativo alternativo verificados.
- verification.py: ambos escenarios aprobados en la ejecución final; total histórico 42072.26, escenario ficticio 2509.26, 11 marcaciones correctas. Una ejecución previa sin pantalla falló y otra con gestor de ventanas y pruebas concurrentes devolvió AssertionError; escenario real aislado y ejecución final aprobados. No se determinó la causa exacta de ese fallo anterior.
- Archivos protegidos byte a byte idénticos a V5.2: motor.py, storage.py, ocr.py, security.py, services.py, importer.py, template_io.py, office.py, verification.py, requirements.txt.

## Verificación pendiente en Windows
Compilar con build_windows.bat. Probar arrastre repetido con la guía cerrada y abierta; minimizar/restaurar; 100 %, 125 % y 150 % DPI; monitor secundario; Alt+Tab; vigilar memoria del proceso en Administrador de tareas. Si hay un cierre, probar temporalmente con el marco del sistema y registrar el error en Visor de eventos (Aplicación), sin datos personales. No se ha probado un EXE nativo aquí.
