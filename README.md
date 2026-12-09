# GPI, ERCON & GPS — 5.5.0-beta.2

Beta de desarrollo. Incluye la base 5.5.0-beta.1, la corrección TS2367 y el parche V2 de selectores de trabajadores. No usar datos empresariales reales hasta validar migración, recuperación y cálculos.

- Aplicación React, TypeScript, Vite y Electron, con instalador NSIS Windows x64.
- `npm test`: pruebas del núcleo con datos ficticios (Node.js 22.16+, 24 o 26).
- `npm run build`: comprobación TypeScript y compilación Vite.
- `build_pc.bat`: instalación de dependencias, pruebas, compilación e instalador.
- GitHub Actions: consultar [publicación y parches ZIP](updates/README.md).

## Alcance y limitaciones

Esta beta reúne las correcciones previas de almacenamiento, seguridad, nómina, asistencia, Excel, OCR, temas y navegación. V2 permite buscar fichas sin vínculo, vincularlas al mes y actualizar el directorio de importación al crear personal. No supone que el plan maestro esté finalizado. El cifrado usa instantáneas AES-GCM en SQLite y las contraseñas PBKDF2; Argon2id, recuperación integral, respaldos portátiles completos y actualizador de instalación segura siguen pendientes. El comprobador actual consulta versiones estables, no instala betas. El instalador de esta beta requiere una nueva validación en Windows; no hay firma digital configurada.

No publicar información privada, claves ni planillas. Los recursos antiguos de referencia de AI Studio se excluyen de esta versión.
