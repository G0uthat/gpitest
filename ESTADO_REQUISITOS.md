# Alcance respecto de los 25 apartados

Versión funcional ampliada, no certificación de cumplimiento completo.

| Apartado | Estado |
|---|---|
| 1–3 Objetivo, principios, diseño | Aplicación local, interfaz corporativa, reglas explícitas; estética Tkinter, sin modo oscuro ni animaciones avanzadas. |
| 4 Navegación | Diez módulos, periodo y filtro de empresa; sidebar fijo. |
| 5 Periodos | Creación, copia, cierre, reapertura, papelera por mes; no gestión/eliminación masiva de años ni renombrado de meses poblados. |
| 6 Sueldos | Tabla, búsqueda, filtros, columnas, edición mediante formulario, selección múltiple para pago/papelera, detalle, exportación. No edición en celda ni todas las columnas del original visibles a la vez. |
| 7 Personal | Identidad, vínculos, ficha y bancos, condiciones por vínculo/periodo; no ficha histórica documental consolidada ni eliminación permanente de persona. |
| 8 Motor | Decimal, proporcionalidad, ajustes, tarifas, asistencia validada, cálculo combinado limitado a dos vínculos, instantáneas; recalculación mediante confirmación, no automatismo inmediato. No reglas especiales sin confirmar. |
| 9 Asistencia | Tabla y calendario, estados, edición, nocturno, aprobación; sin edición masiva y sin calendario laboral automático. |
| 10 Documentos | PNG/JPG/WEBP/PDF, OCR de cuadrícula específica, confianza, revisión, zoom y recorte, borradores, IA opcional con consentimiento; sin drag-and-drop, corrección automática de inclinación, parser tabular universal ni precisión garantizada. |
| 11 Datos | SQLite, imágenes internas, esquema y migración; no cifrado de base activa. |
| 12 Historial | Vista histórica y filtros; no gráficos de evolución ni selector de rango de fechas dedicado. |
| 13 Dashboard | Totales, pagos, descuentos, adicionales, vínculos, documentos y resumen por empresa/proyecto. |
| 14 Excel | Importación de estructura original y fórmulas, imágenes; periodo confirmado; no importador universal ni asociación inequívoca de todas las imágenes. |
| 15 Reportes | XLSX, PDF, CSV desde vistas; no todas las plantillas específicas ni exportación de fórmulas recalculables. |
| 16 Papelera | Recuperación lógica por mes/vínculo/asistencia/ajuste/documento; no eliminación irreversible ni transacción global para selección múltiple. |
| 17 Respaldos | Manual, cifrado portable, al cerrar, restauración con comprobación; sin calendario programado ni limpieza segura de temporales. |
| 18 Privacidad | Contraseña scrypt, bloqueo, DNI parcialmente oculto, claves DPAPI Windows, respaldo AES-GCM, consentimiento IA, auditoría; no cifrado de base activa ni protección integral por roles. |
| 19 Configuración | Reglas por liquidación, API, contraseña, respaldo, periodos; no catálogos independientes con vigencia, apariencia ni editor completo de reglas. |
| 20–21 Arquitectura y datos | Python/Tkinter, SQLite relacional, módulos separados, migración V1→V2, OCR en hilo; empresas/proyectos son campos, no tablas maestras independientes. |
| 22 UX | Formularios, búsqueda, tablas y calendario, revisión con zoom; no arrastrar archivos, guardado automático universal ni atajos completos. |
| 23 Pruebas | 23 pruebas unitarias + importación/OCR/GUI Linux; faltan pruebas completas en Windows y certificación de seguridad. |
| 24 Fases | Se implementan componentes de las fases, no se declara finalización de todas. |
| 25 Entrega | Código, documentación, pruebas y build Windows con OCR; **no ejecutable ni instalador compilado** en esta entrega. |

El motor y las importaciones se deben pilotar con un periodo de prueba antes de usar datos de producción. Verificar las obligaciones legales y reglas de cada trabajador con administración.

## Actualización V4
Ventana sin marco y acciones adaptativas implementadas y probadas funcionalmente en Linux. OCR real probado en las 25 imágenes (cotejo exhaustivo solo de una captura). Prueba ficticia e importación real aprobadas desde código fuente; compilación y prueba nativa Windows pendientes, scripts incluidos. Base activa sin cifrar; no usar como única fuente de nómina hasta completar validación administrativa y Windows.
