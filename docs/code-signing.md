# Firma de código para GPI ERCON GPS

Las versiones públicas futuras deben contar con Authenticode válido y sello de tiempo en el Setup, GPI-Updater.exe y GPI ERCON Gestion.exe. La compilación de pull requests sigue siendo una prueba sin firma, sin publicar ni utilizar credenciales.

La integración propuesta utiliza DigiCert KeyLocker/Software Trust con el cliente SMCTL en el runner Windows. El titular autorizado de la empresa debe adquirir y validar un certificado público de firma de código, aprovisionar una clave autorizada para CI y configurar la cuenta siguiendo la documentación del proveedor. No se genera un certificado autofirmado ni se modifica la confianza de Windows.

Configurar en Settings > Secrets and variables > Actions:
- Variables: SM_HOST (endpoint oficial de la cuenta), GPI_SIGNING_KEY_ALIAS (alias de la clave), GPI_SIGNING_PUBLISHER (nombre común exacto del certificado).
- Secrets: SM_API_KEY, SM_CLIENT_CERT_FILE_B64 (certificado de autenticación del servicio en Base64), SM_CLIENT_CERT_PASSWORD.

No introducir credenciales en el repositorio, en el ZIP, ni en conversaciones. El certificado de autenticación no sustituye el certificado público de firma. Los datos de firma solo se utilizan en pasos de publicación autorizados desde main o etiqueta de versión; restringir los permisos de la cuenta de servicio al perfil de firma correspondiente.

Una vez provisionado el servicio, incrementar package.json y package-lock.json a una nueva versión, ejecutar CI y revisar las firmas. No reutilizar una Release existente: la Beta 3 permanece sin firmar. La integración no puede validarse de extremo a extremo sin una cuenta y un certificado reales. Un certificado válido no garantiza por sí solo que desaparezcan todos los avisos de reputación de SmartScreen.

Referencias:
- https://docs.digicert.com/en/digicert-keylocker/ci-cd-integrations-and-deployment-pipelines/plugins/github/binary-signing-using-github-actions.html
- https://www.electron.build/v26/docs/features/code-signing/code-signing-win/
