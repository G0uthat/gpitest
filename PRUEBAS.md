# Verificación de la versión 2.0

Entorno: Linux, Python 3.13, SQLite, Tesseract local y Xvfb para Tkinter. Sin claves externas ni información personal dentro del paquete. Se usó el libro original durante las pruebas y se mantuvo fuera del ZIP.

## Resultados

- 23 pruebas unitarias: **23/23 correctas**. Incluyen los siete ejemplos aritméticos del original, prorrateo, jornadas de 2/4 marcas, turno nocturno, refrigerio, registros incompletos, días sin registro, fecha fuera del periodo, duplicados, descuentos, horas extras, pago combinado, cierre de periodo, pago confirmado, copia histórica, papelera, deduplicación documental, respaldo, contraseña y cifrado autenticado.
- Importación original: 22 vínculos (18 GPI y 4 ERCON); 25 imágenes; 11 documentos sin asociación automática inequívoca; 2 grupos de personas con más de un vínculo. Una fila sin sueldo informado. Total aritmético de los importes individuales históricos S/ 42,072.26 al redondear la suma, sin duplicar M26. No equivale a validación salarial/legal individual.
- OCR: prueba sobre 17 imágenes con relación ancho/alto >4. Detectó 14 como cuadrícula, generó 250 filas candidatas, 0 filas detectadas sin día reconocido en ese conjunto; 3 se trataron como texto. Esto no es una medida de precisión ni exhaustividad: el OCR puede perder marcas o leer horas incorrectas. Se observó un día confundido inicialmente (21 → 2) que motivó la segunda lectura de dígitos de baja confianza. No se hizo comparación exhaustiva carácter por carácter. Los candidatos no se aplican automáticamente a sueldos.
- Interfaz: se ejecutó Tkinter con pantalla virtual; apertura de los diez módulos con la base importada, búsqueda GPI (18 resultados), limpieza de búsqueda (22), exportación XLSX y PDF generaron archivos. No es una prueba de todos los botones ni de usabilidad integral en Windows.
- Seguridad: pruebas de hash y verificación de contraseña, cifrado/descifrado AES-GCM de respaldo y rechazo de contraseña incorrecta. La base activa no está cifrada; DPAPI y conexión API externa no se han probado en este entorno.
- Compilación: verificación sintáctica de Python. No se ha ejecutado build_windows.bat, workflow Windows ni un EXE. No se incluyen datos privados ni binarios OCR en el ZIP.
