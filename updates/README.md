# Publicar versiones Windows

Este repositorio es público. Subir solo código; nunca planillas, DNI, bases de datos, credenciales, respaldos ni documentos del personal.

## ZIP de actualización
Sube un único ZIP nuevo a updates/ mediante Add file > Upload files. El ZIP debe contener manifest.json y files/<ruta>. El manifiesto contiene {"files":[{"path":"src/ejemplo.ts","base_sha256":"hash SHA256 del archivo actual, o null si nuevo","sha256":"hash SHA256 del contenido nuevo"}]}. Se admiten archivos de texto de src, electron, server y tests, y configuraciones de raíz expresamente permitidas (package.json, package-lock.json, electron-builder.json, index.html, vite.config.ts, tsconfig.json, server.ts, build_pc.bat, .env.example y README.md). No se admiten workflows, secretos ni ejecutables. El manifiesto puede solicitar retirar exclusivamente public/assets/aistudio mediante remove_legacy_reference_assets=true. Esto no borra el historial Git. Los ZIP antiguos de aplicación local no tienen este formato.

Actions > Recibir parche ZIP crea una rama patch/... sin ejecutar el código. Abre el enlace del resumen del trabajo para crear un PR. Revisa el diff; el PR compila sin permiso de publicación. No incorpores parches desconocidos. El workflow no crea PR automáticamente para evitar depender de permisos adicionales.

## Release
Una vez revisado el código, cambia version de package.json a una nueva versión (y sincroniza package-lock.json). Las pruebas npm test deben existir y pasar. Al incorporar el cambio de package.json a main, o publicar una etiqueta vVERSION coincidente, el workflow genera NSIS y publica una Release si todo pasa. También puedes usar Run workflow con publish=true desde main. No se sobrescribe una Release existente. Beta se publica como prerelease. Para comprobar sin publicar usa publish=false.

La compilación de prueba de la versión antigua no equivale a la versión beta local. La Release exige una suite de pruebas. Actualmente no hay firma digital configurada; SHA256 permite detectar corrupción pero no sustituye la firma. No activar instalación automática de paquetes no autenticados. El actualizador de escritorio todavía debe incorporarse desde la beta y completarse. El instalador se publica sin latest.yml hasta configurar un canal de actualizaciones autenticado.
