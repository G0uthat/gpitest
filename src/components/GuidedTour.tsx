import React, { useEffect, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Compass, X } from 'lucide-react';
import type { ModuleName } from '../types';
import { useApp } from '../store';
import { Button } from './UI';

export interface TourStep {
  module: ModuleName;
  target: string;
  title: string;
  body: string;
  tip: string;
}

// Guía principal global (sin cambios para mantener el recorrido general intacto)
const MAIN_STEPS: TourStep[] = [
  {
    module: 'Inicio',
    target: 'header-context',
    title: 'Contexto de trabajo',
    body: 'Aquí eliges la Empresa, el Año y el Mes activo. Toda la aplicación se filtra automáticamente según esta barra superior.',
    tip: 'Usa las flechas junto al mes para moverte rápido o pulsa + Mes para abrir uno nuevo.',
  },
  {
    module: 'Inicio',
    target: 'header-command',
    title: 'Buscador rápido (Ctrl + K)',
    body: 'Encuentra a cualquier trabajador, salta entre módulos o ejecuta acciones frecuentes sin recorrer menús.',
    tip: 'Pulsa Ctrl + K en cualquier pantalla para abrirlo al instante.',
  },
  {
    module: 'Inicio',
    target: 'inicio-next-action',
    title: 'Siguiente paso recomendado',
    body: 'El sistema analiza el mes seleccionado y te muestra exactamente qué tarea conviene hacer primero.',
    tip: 'Haz clic en el botón principal para ir directo a los registros pendientes.',
  },
  {
    module: 'Inicio',
    target: 'inicio-flow',
    title: 'Flujo del mes en 6 etapas',
    body: 'Visualiza el progreso completo desde Importar hasta Cerrar el periodo. Cada bloque muestra su estado real.',
    tip: 'Haz clic en cualquier etapa para abrir la pantalla correspondiente.',
  },
  {
    module: 'Sueldos',
    target: 'sueldos-filters',
    title: 'Filtros instantáneos por estado',
    body: 'En lugar de buscar entre menús, filtra con un clic por Por revisar, Listos para pagar, Pagados o Sin importe.',
    tip: 'También puedes buscar por apellido, DNI, proyecto o cargo en tiempo real.',
  },
  {
    module: 'Sueldos',
    target: 'sueldos-inspector',
    title: 'Inspector de acciones directas',
    body: 'Al seleccionar un trabajador ves el desglose completo y los botones principales (Revisar, Calcular, Validar o Pagar) en un solo lugar.',
    tip: 'Si editas sueldo, proyecto o cargo, el importe pasa a Por revisar por seguridad.',
  },
  {
    module: 'Personal',
    target: 'personal-actions',
    title: 'Una sola ficha por persona',
    body: 'Guarda los datos permanentes una vez. Un mismo trabajador puede tener varios vínculos en el mes (Planilla y RH) sin duplicarse.',
    tip: 'Haz doble clic sobre cualquier fila para abrir su ficha completa.',
  },
  {
    module: 'Lectura de documentos',
    target: 'docs-upload',
    title: 'Carga y revisión biométrica',
    body: 'Arrastra capturas o PDF, asócialos al vínculo y abre Revisar / OCR para validar marcas antes de enviarlas a Asistencia.',
    tip: 'Nada se descuenta automáticamente hasta que apruebes las jornadas en Asistencia.',
  },
  {
    module: 'Asistencia',
    target: 'asistencia-grid',
    title: 'Calendario visual con plantillas',
    body: 'Pulsa cualquier día del calendario para registrar marcas con plantillas de 8h o 4h y cálculo en vivo de minutos.',
    tip: 'Usa "Aprobar completas" para validar en lote todas las jornadas listas.',
  },
  {
    module: 'Configuración',
    target: 'config-panel',
    title: 'Apariencia, respaldo y cierre',
    body: 'Alterna entre modo Claro y Oscuro, exporta respaldos JSON, configura contraseña local o cierra el mes terminado.',
    tip: 'Puedes volver a abrir esta guía en cualquier momento con F1.',
  },
];

// Guías detalladas por cada pestaña (activación manual desde el botón ? Guía de cada página)
export const MODULE_GUIDES: Record<ModuleName, TourStep[]> = {
  Inicio: [
    {
      module: 'Inicio',
      target: 'header-context',
      title: 'Selector de Empresa, Año y Mes',
      body: 'Desde aquí eliges la empresa (Todas, GPI, ERCON o GPS), el año y la carpeta mensual activa. Toda la información de la aplicación responde a este filtro. Con Carpetas administras los años disponibles y con + Mes creas un nuevo periodo copiando automáticamente Planilla fija y RH activos.',
      tip: 'Usa las flechas < y > junto al mes para cambiar rápidamente entre periodos sin abrir menús.',
    },
    {
      module: 'Inicio',
      target: 'inicio-actions',
      title: 'Accesos rápidos del tablero',
      body: 'Los botones superiores ejecutan las tareas principales del periodo: Leer asistencia (OCR) para procesar partes biométricos, Exportar para generar archivos planos, Plantilla V3 para descargar el formato estándar e Importar Excel (o Crear mes si no hay periodo seleccionado).',
      tip: 'Cuando un periodo está cerrado, los botones de edición e importación se bloquean para evitar cambios accidentales.',
    },
    {
      module: 'Inicio',
      target: 'inicio-next-action',
      title: 'Siguiente paso y avisos de cumpleaños',
      body: 'El bloque Siguiente paso recomendado evalúa qué falta en el mes actual (trabajadores, documentos sin revisar, jornadas pendientes de aprobar, importes sin calcular o pagos por confirmar) y te lleva al lugar exacto. Si hay cumpleaños hoy o en los próximos 3 días, verás un aviso amarillo justo debajo.',
      tip: 'Pulsa el botón principal del banner para saltar directo al primer registro pendiente del módulo correspondiente.',
    },
    {
      module: 'Inicio',
      target: 'inicio-flow',
      title: 'Flujo del mes en 6 etapas',
      body: 'Resume el ciclo completo de nómina mensual: 01. Importar, 02. Asistencia, 03. Calcular, 04. Validar, 05. Pagar y 06. Cerrar. Cada tarjeta muestra el avance real y permite abrir directamente la pantalla o ventana correspondiente.',
      tip: 'La etapa 06. Cerrar abre la ventana de Revisión de cierre donde verificas pendientes antes de proteger el mes.',
    },
    {
      module: 'Inicio',
      target: 'inicio-summary',
      title: 'Totales, pendientes y resumen por proyecto',
      body: 'La banda superior resume Total registrado, Pagado y Por pagar (con descuentos y adicionales). Abajo a la izquierda ves el detalle de bloqueos pendientes y a la derecha el desglose agrupado por empresa y proyecto.',
      tip: 'Si filtras por una empresa específica arriba, estos montos y conteos se recalculan al instante para esa empresa.',
    },
  ],

  Sueldos: [
    {
      module: 'Sueldos',
      target: 'sueldos-header-actions',
      title: 'Importación, nuevo vínculo y exportación',
      body: 'Importar Excel carga la planilla del mes y detecta hojas individuales de asistencia u horarios incrustados. + Nuevo vínculo agrega manualmente un trabajador al periodo. Exportar genera archivo plano, Excel (.xlsx), CSV, PDF o Plantilla V3, y Columnas personaliza qué campos muestra la tabla.',
      tip: 'Si acabas de enviar filas a Papelera, aparecerá temporalmente el botón Deshacer retiro junto a las acciones.',
    },
    {
      module: 'Sueldos',
      target: 'sueldos-filters',
      title: 'Pestañas de estado y filtros combinados',
      body: 'Filtra con un clic por Todos, Por revisar (requieren calcular o validar), Listos para pagar (validados pendientes de abono), Pagados y Sin importe. Puedes combinar las pestañas con el buscador por nombre/DNI y los selectores de Proyecto y Régimen.',
      tip: 'A la derecha ves siempre cuántas filas están visibles y la suma total neta de esa selección.',
    },
    {
      module: 'Sueldos',
      target: 'sueldos-table',
      title: 'Tabla multi-selección y acceso a ficha',
      body: 'Haz clic en una fila para verla en el inspector, haz clic en el encabezado de cualquier columna para ordenar, usa las casillas o Ctrl + Clic para seleccionar varios vínculos (y pagarlos o retirarlos en lote), o haz doble clic para abrir la ficha permanente del trabajador.',
      tip: 'El botón Seleccionar listos en la cabecera marca automáticamente todos los vínculos validados listos para pagar.',
    },
    {
      module: 'Sueldos',
      target: 'sueldos-inspector',
      title: 'Inspector: Revisar, Calcular, Validar y Pagar',
      body: 'Muestra Sueldo base, Descuentos, Adicionales, Adelantos y Total a pagar. Revisar compara el Excel original contra el importe actual; Calcular abre el asistente usando asistencias aprobadas, feriados y ajustes; Validar histórico aprueba el monto actual; Marcar como pagado confirma el abono y Reabrir pago revierte un pago cerrado.',
      tip: 'Por seguridad, si un vínculo ya fue pagado no se puede recalcular ni editar hasta pulsar Reabrir pago.',
    },
    {
      module: 'Sueldos',
      target: 'sueldos-inspector',
      title: 'Adelantos, comprobante y edición rápida',
      body: 'Desde el mismo inspector puedes registrar un + Registrar adelanto (recuerda luego Calcular para actualizar el neto), adjuntar o ver la imagen del Comprobante de pago, configurar Pago combinado (en Más opciones) para unir Planilla y RH, usar Edición rápida de Proyecto/Cargo/Sueldo o retirar a Papelera (con clave y motivo).',
      tip: 'Cualquier cambio en Edición rápida pasa el estado del importe a "Por revisar" para evitar pagos desactualizados.',
    },
  ],

  Personal: [
    {
      module: 'Personal',
      target: 'personal-actions',
      title: 'Buscador, vistas y nueva ficha',
      body: 'Busca rápidamente por apellidos, nombres o DNI. El selector de vista alterna entre Por cuadros (tarjetas con foto, DNI y resumen del mes), Solo nombres (lista compacta de acceso en un clic) y Tabla detallada. También puedes importar Excel, exportar Plantilla V3 o crear una + Nueva ficha.',
      tip: 'Cada cambio en fichas, sueldos o documentos protegidos solicita tu contraseña local y guarda trazabilidad.',
    },
    {
      module: 'Personal',
      target: 'personal-list',
      title: 'Una sola ficha permanente por persona',
      body: 'El trabajador se registra una sola vez aunque tenga Planilla y RH en paralelo o cambie de empresa entre meses. En la tarjeta o fila ves sus regímenes activos del mes, el monto combinado y la cantidad de archivos en su legajo. Haz clic en Abrir ficha o doble clic en la fila para gestionarlo.',
      tip: 'Eliminar una ficha permanente pide contraseña y el motivo obligatorio antes de retirar sus datos y legajo.',
    },
    {
      module: 'Personal',
      target: 'personal-list',
      title: 'Ficha: Datos personales y fotografía',
      body: 'En la primera pestaña de la ficha puedes subir o cambiar la fotografía del trabajador, editar nombres, apellidos, DNI, fecha de nacimiento (usada para avisos de cumpleaños) y observaciones permanentes.',
      tip: 'El DNI se muestra enmascarado en la ficha general para proteger la privacidad en pantalla.',
    },
    {
      module: 'Personal',
      target: 'personal-list',
      title: 'Ficha: Sueldos (Planilla permanente y RH)',
      body: 'Aquí configuras ambos regímenes del empleado: Planilla (permanente) se mantiene activa mes a mes hasta que decidas pulsar Quitar Planilla; RH (con duración) permite definir si aplica Solo este mes, por Rango de fechas o Permanente hasta retirar. También puedes editar vínculos individuales o consultar datos bancarios.',
      tip: 'Tanto Quitar Planilla como Quitar RH o retirar un vínculo piden contraseña y el "¿Por qué?" obligatorio para auditoría.',
    },
    {
      module: 'Personal',
      target: 'personal-list',
      title: 'Ficha: Asistencia inline y justificaciones',
      body: 'Desde Asistencia dentro de la ficha revisas todas las jornadas del mes por cada vínculo y puedes validarlas al instante con el botón Aprobar junto a Pendiente (o abrir el editor si faltan marcas). En Justificaciones registras permisos, descansos o licencias con fecha dentro del periodo.',
      tip: 'Aprobar una jornada desde la ficha marca el importe salarial como "Por revisar" para que reflejes el cambio al recalcular.',
    },
    {
      module: 'Personal',
      target: 'personal-list',
      title: 'Ficha: Bóveda de legajo y subida OCR',
      body: 'La pestaña Documentos tiene dos bloques: arriba subes archivos del legajo (DNI, CV, Contrato, Certificado) guardados cifrados en carpeta oculta/bóveda con clave; abajo cargas, arrastras o pegas (Ctrl+V) capturas o PDF de asistencia del mes para enviarlos a Lectura de documentos (OCR).',
      tip: 'Si el trabajador tiene más de un vínculo en el mes (por ejemplo GPI y ERCON), elige a cuál asociar la captura OCR antes de subirla.',
    },
  ],

  Asistencia: [
    {
      module: 'Asistencia',
      target: 'asistencia-header',
      title: 'Barra de acciones de asistencia',
      body: 'Usa Leer asistencia (OCR) para abrir el asistente biométrico, Importar Excel / CSV para leer libros de asistencia (detecta fechas DD/MM/AAAA y hojas por trabajador con buscador de vista previa), + Registrar jornada para carga manual, Aprobar pendientes para validar en lote, o Exportar / XLSX / PDF.',
      tip: 'Si un trabajador ya tiene el pago marcado como PAGADO, reabre su pago en Sueldos antes de editar o aprobar jornadas.',
    },
    {
      module: 'Asistencia',
      target: 'asistencia-view-switch',
      title: 'Calendario mensual vs Lista completa',
      body: 'Cambia entre Calendario mensual (vista día por día del trabajador elegido en el selector Trabajador:) y Lista completa (tabla global del periodo filtrada por empresa con botones de Aprobar pendientes, Editar / aprobar y enviar a Papelera).',
      tip: 'En Lista completa cada fila pendiente incluye un botón Aprobar directo junto al estado para validar sin abrir ventanas extra.',
    },
    {
      module: 'Asistencia',
      target: 'asistencia-drive',
      title: 'Integración opcional Google Drive / QR',
      body: 'Esta barra muestra si hay un enlace de Google Drive / Sheets o lector QR conectado (es opcional: la app funciona igual sin él). Puedes descargar la Plantilla Drive / QR (hoja "Marcaciones_QR") con el formato estándar que la app lee sin errores y probar o sincronizar marcaciones.',
      tip: 'Los botones de sincronización y URL de origen quedan preparados en el código para conectar apps externas de QR sin servidor.',
    },
    {
      module: 'Asistencia',
      target: 'asistencia-grid',
      title: 'Código de colores y resumen de horas',
      body: 'En el calendario: verde indica jornada Aprobada; amarillo indica Por revisar (falta aprobar o completar marcas); rojo indica Inasistencia o minutos faltantes frente a lo esperado. Los días vacíos sin registro no generan descuento. Al pie ves el total de horas Brutas y Netas con botón para copiar.',
      tip: 'Haz clic en cualquier día del calendario para crear, corregir o aprobar la jornada de esa fecha.',
    },
    {
      module: 'Asistencia',
      target: 'asistencia-grid',
      title: 'Plantillas rápidas y cálculo en vivo',
      body: 'Dentro del formulario de jornada dispones de botones de 1 clic (Asistió 8h sin reloj, 8h normal 4 marcas, 8h corrido, 8h + 1h refrigerio, Medio día 4h o Inasistencia), opción Cruza medianoche para turnos nocturnos, cálculo en vivo de minutos efectivos vs esperados y botón Aprobar y guardar.',
      tip: 'Solo las jornadas aprobadas se incluyen en el cálculo de faltas, descuentos y horas extra en Sueldos.',
    },
  ],

  'Calendario de oficina': [
    {
      module: 'Calendario de oficina',
      target: 'calendario-actions',
      title: 'Feriados oficiales, Plantilla V3 y eventos',
      body: 'Pulsa Actualizar feriados para consultar y sincronizar los feriados oficiales del Perú desde gob.pe, descarga la Plantilla V3 del mes o pulsa + Nuevo evento para registrar actividades, reuniones o recordatorios internos dentro del periodo abierto.',
      tip: 'Los feriados oficiales sincronizados se guardan localmente para funcionar incluso sin conexión posterior.',
    },
    {
      module: 'Calendario de oficina',
      target: 'calendario-birthdays',
      title: 'Alertas anticipadas de cumpleaños (3 días)',
      body: 'Cuando algún trabajador registrado en Personal cumple años hoy o dentro de los próximos 3 días, aparece este aviso destacado en la parte superior (y también un indicador en Inicio y en el menú lateral) mostrando la fecha exacta y cuántos días faltan.',
      tip: 'Los cumpleaños se toman automáticamente de la fecha de nacimiento guardada en la ficha de Personal.',
    },
    {
      module: 'Calendario de oficina',
      target: 'calendario-legend',
      title: 'Resumen mensual y código de colores',
      body: 'Muestra el conteo de feriados y la lista de cumpleaños del mes junto con la leyenda visual: rojo para Feriado (los feriados trabajados se pagan doble al calcular la nómina), ámbar destacado para Cumpleaños y amarillo para Eventos de oficina o Justificaciones.',
      tip: 'Si un trabajador registra marcaciones en un día marcado como feriado rojo, el motor de cálculo lo reconoce automáticamente.',
    },
    {
      module: 'Calendario de oficina',
      target: 'calendario-grid',
      title: 'Grilla mensual interactiva',
      body: 'Cada casilla del mes muestra hasta 3 elementos del día (feriados, cumpleaños con insignia, eventos y justificaciones). Haz clic sobre cualquier fecha para abrir el detalle completo del día, editar o retirar eventos de oficina existentes, o agregar uno nuevo en esa misma fecha.',
      tip: 'Las justificaciones mostradas aquí provienen de la pestaña Justificaciones de cada trabajador.',
    },
  ],

  'Lectura de documentos': [
    {
      module: 'Lectura de documentos',
      target: 'docs-upload',
      title: 'Subida centralizada desde la ficha',
      body: 'Las capturas biométricas, fotos y PDF de asistencia se suben desde Personal → Ficha → Documentos para mantener cada archivo vinculado a su trabajador. Usa este selector superior para escoger a una persona y pulsar Abrir Ficha → Documentos directamente.',
      tip: 'Dentro de la ficha puedes subir archivos, arrastrarlos o pegarlos directamente desde el portapapeles con Ctrl + V.',
    },
    {
      module: 'Lectura de documentos',
      target: 'docs-table',
      title: 'Bandeja de documentos del periodo',
      body: 'Lista todos los archivos de asistencia cargados en el mes activo (y los que quedaron sin mes asignado) indicando el trabajador vinculado y su estado (Pendiente o Revisado). Usa Asociar para asignar o corregir el vínculo, Revisar / OCR para abrir el lector o el ícono de papelera para retirarlo.',
      tip: 'Puedes hacer doble clic sobre cualquier fila de la lista para abrir de inmediato la ventana de Revisar / OCR.',
    },
    {
      module: 'Lectura de documentos',
      target: 'docs-table',
      title: 'Visor de imagen, zoom y recorte manual',
      body: 'Al abrir Revisar / OCR ves la imagen a la izquierda con botones de Zoom (50% a 300%). Si la imagen tiene varias columnas o ruido alrededor, arrastra el mouse directamente sobre el recuadro de horas para dibujar un recorte; el escáner leerá únicamente esa región seleccionada.',
      tip: 'Pulsa Limpiar recorte si deseas volver a analizar la imagen completa.',
    },
    {
      module: 'Lectura de documentos',
      target: 'docs-table',
      title: 'Detección OCR, texto y edición de filas',
      body: 'Pulsa Detectar horas / OCR para extraer días y marcaciones HH:MM automáticamente (también intenta detectar al trabajador por nombre o DNI). Puedes corregir o añadir filas a mano, pegar texto con horarios en el cuadro inferior y usar Leer texto. Las filas con una sola marca o dudas se resaltan en color.',
      tip: 'Haz doble clic en cualquier fila detectada para editar rápidamente el día o sus horas antes de terminar.',
    },
    {
      module: 'Lectura de documentos',
      target: 'docs-table',
      title: 'Envío automático a Asistencia',
      body: 'Selecciona el trabajador/vínculo correcto en el desplegable superior del visor y deja marcada la casilla "Enviar automáticamente estas filas a Asistencia al terminar". Al pulsar Terminar revisión, el documento queda como Revisado y genera las jornadas pendientes en Asistencia.',
      tip: 'Las jornadas creadas desde OCR llegan en estado Pendiente para que las valides o apruebes en Asistencia.',
    },
  ],

  'Descuentos y horas extras': [
    {
      module: 'Descuentos y horas extras',
      target: 'ajustes-actions',
      title: 'Accesos rápidos y exportación',
      body: 'Usa + Falta, + Hora extra o + Adelanto para abrir el formulario ya preconfigurado para la acción más común, o pulsa + Nuevo ajuste para elegir cualquiera de los 6 conceptos disponibles. También puedes exportar el detalle actual del periodo a Excel (XLSX) o PDF.',
      tip: 'Los botones de creación se habilitan únicamente cuando el periodo seleccionado arriba está Abierto.',
    },
    {
      module: 'Descuentos y horas extras',
      target: 'ajustes-table',
      title: 'Tipos de ajuste y cálculo estimado',
      body: 'Adelanto, Descuento fijo e Ingreso fijo se ingresan por importe directo en soles (S/). Horas faltantes, Horas extra y Días faltantes permiten indicar cantidad de horas o días, tarifa personalizada (si la dejas vacía usa sueldo base ÷ 30 días ÷ 8 horas) y factor multiplicador (ej. 1.25 o 1.35), mostrando el impacto estimado antes de guardar.',
      tip: 'Si cambias la tarifa vacía a un monto fijo, ese valor reemplazará el cálculo proporcional del sueldo base.',
    },
    {
      module: 'Descuentos y horas extras',
      target: 'ajustes-table',
      title: 'Cómo interactúa con Asistencia y Sueldos',
      body: 'Al ejecutar Calcular en Sueldos, el sistema combina tanto las jornadas aprobadas en Asistencia como los conceptos registrados aquí. Por eso evita registrar en Descuentos y extras faltas o tardanzas que ya hayas aprobado en el calendario de Asistencia para no descontarlas dos veces.',
      tip: 'Ideal para registrar adelantos en efectivo, bonos por movilidad, horas extra autorizadas o descuentos pactados.',
    },
    {
      module: 'Descuentos y horas extras',
      target: 'ajustes-table',
      title: 'Retirar ajustes hacia Papelera',
      body: 'En la columna derecha de cada fila aparece el botón de papelera mientras el mes esté abierto. Al retirarlo no se destruye de inmediato: pasa a Papelera por si necesitas recuperarlo luego, y recuerda recalcular en Sueldos para actualizar el neto del trabajador.',
      tip: 'Puedes usar la barra superior de Empresa para filtrar los ajustes de GPI, ERCON o GPS.',
    },
  ],

  Historial: [
    {
      module: 'Historial',
      target: 'historial-header',
      title: 'Histórico multi-periodo (sin modificar el pasado)',
      body: 'A diferencia de Reportes (que audita eventos de seguridad y cambios), Historial reúne la evolución comparativa de todos los meses registrados para consultar vínculos, liquidaciones y retiros sin alterar periodos cerrados. Puedes exportar la pestaña activa a Excel o PDF.',
      tip: 'El filtro de Empresa en la barra superior también filtra todos los resúmenes y tablas de esta vista.',
    },
    {
      module: 'Historial',
      target: 'historial-kpis',
      title: 'Indicadores acumulados de toda la historia',
      body: 'Las cuatro tarjetas superiores muestran el total de Periodos históricos creados, la suma de Vínculos acumulados, el Total pagado acumulado a lo largo de los meses y el conteo de Retiros / bajas registrados con su motivo.',
      tip: 'Úsalo para comparar rápidamente cuánto se pagó en la empresa acumulada entre todos los meses.',
    },
    {
      module: 'Historial',
      target: 'historial-tabs',
      title: 'Cuatro sub-vistas y filtros avanzados',
      body: 'Cambia entre Resumen por periodos, Pagos por trabajador, Cálculos realizados y Retiros Planilla / RH / Pagos. El buscador filtra por nombre, motivo, empresa o mes, y en Pagos o Cálculos puedes acotar además por un trabajador específico y régimen (Planilla / RH).',
      tip: 'Cambia a Retiros Planilla / RH / Pagos cuando necesites revisar por qué se dio de baja un sueldo o vínculo.',
    },
    {
      module: 'Historial',
      target: 'historial-table',
      title: 'Saltar a un mes o abrir cálculo y ficha',
      body: 'En Resumen por periodos pulsa Abrir mes para cambiar el contexto a ese periodo y abrir Sueldos. En Pagos por trabajador haz clic en cualquier nombre para abrir la ficha del empleado, o pulsa Cálculo para inspeccionar el detalle guardado de sueldo, descuentos, extras y neto.',
      tip: 'En Cálculos realizados se conservan las fotos exactas de horas faltantes, horas extra y neto de cada liquidación ejecutada.',
    },
    {
      module: 'Historial',
      target: 'historial-table',
      title: 'Trazabilidad de retiros y su "¿Por qué?"',
      body: 'La pestaña Retiros Planilla / RH / Pagos lee tanto los registros internos como el archivo de respaldo protegido para mostrar fecha y hora, acción (quitar Planilla, quitar RH, retirar vínculo o eliminar ficha), trabajador, el motivo ingresado ("¿Por qué?") y el detalle completo.',
      tip: 'Todo motivo ingresado al retirar Planilla, RH o vínculos queda respaldado automáticamente aquí.',
    },
  ],

  Reportes: [
    {
      module: 'Reportes',
      target: 'reportes-header',
      title: 'Exportaciones ejecutivas y reporte de bitácora',
      body: 'Desde arriba puedes generar el Exportar plano de nómina del mes, descargar la Plantilla V3 del periodo activo o exportar la tabla filtrada de incidencias y cambios en Excel (.xlsx), CSV o PDF listo para imprimir o archivar.',
      tip: 'Las exportaciones Excel, CSV y PDF de esta pantalla respetan exactamente los filtros de fecha, empresa y categoría aplicados.',
    },
    {
      module: 'Reportes',
      target: 'reportes-cards',
      title: 'Resumen del mes, archivo solo-app e integridad',
      body: 'La primera tarjeta resume la nómina del mes seleccionado. Las otras tres muestran el estado de auditoría: cuántas líneas cifradas contiene el archivo protegido bitacora_cambios_gpi.gpitxt (que solo interpreta la app), cuántos intentos de contraseña incorrecta hubo y si la cadena SHA-256 está íntegra.',
      tip: 'Si se detecta algún intento de contraseña incorrecta, la tercera tarjeta se resalta en rojo al instante.',
    },
    {
      module: 'Reportes',
      target: 'reportes-filters',
      title: 'Filtros por fecha, hora, categoría y motivo',
      body: 'Combina el buscador por texto libre con filtros por Empresa, Categoría (Contraseña incorrecta / Seguridad, Planilla / RH / Sueldos, Personal y Ficha, Asistencia, Documentos), rango de fechas Desde y Hasta, casillas Solo clave incorrecta y Solo con ¿Por qué?, y botón de orden Recientes/Antiguos.',
      tip: 'Marca "Solo clave incorrecta" para auditar en un clic todos los intentos fallidos de ingreso o desbloqueo.',
    },
    {
      module: 'Reportes',
      target: 'reportes-table',
      title: 'Bitácora cronológica con Fecha, Hora y detalle exacto',
      body: 'Muestra en orden cronológico la Fecha, Hora exacta, Categoría, Acción realizada (las claves incorrectas se destacan en rojo), Trabajador/Empresa, el "¿Por qué?" cuando existió retiro o baja, el detalle específico (por ejemplo cambios Antes → Después en sueldos o fichas) y si se leyó desde el TXT protegido.',
      tip: 'Si un cambio de sueldo o ficha se editó con autorización, aquí queda constancia exacta de qué valor cambió y a qué hora.',
    },
  ],

  Papelera: [
    {
      module: 'Papelera',
      target: 'papelera-header',
      title: 'Recuperación rápida y vaciado total',
      body: 'Todo elemento retirado en la aplicación llega primero aquí antes de borrarse definitivamente. Si acabas de retirar un registro en la sesión actual verás Deshacer último retiro para restaurarlo en un clic; Vaciar papelera elimina permanentemente todo el contenido previa contraseña.',
      tip: 'La Papelera reúne elementos retirados de todos los años y meses en una sola bandeja.',
    },
    {
      module: 'Papelera',
      target: 'papelera-table',
      title: 'Tipos de registros y respaldo previo',
      body: 'En la tabla puedes revisar el Tipo (Periodo, Vínculo salarial, Asistencia, Ajuste salarial o Documento), la persona o descripción, el periodo al que pertenecía y la fecha en que fue retirado.',
      tip: 'Los periodos completos archivados desde Configuración también aparecen aquí para poder restaurarlos con todos sus datos.',
    },
    {
      module: 'Papelera',
      target: 'papelera-table',
      title: 'Restaurar o eliminar definitivamente',
      body: 'Pulsa Recuperar para devolver un registro exactamente a su mes y módulo original. Recuperar vínculos salariales o periodos, así como pulsar Eliminar (borrado irreversible) o Vaciar papelera, requiere ingresar la contraseña local y deja registro de seguridad.',
      tip: 'Usa Recuperar si retiraste un vínculo por error; usa Eliminar definitivo solo cuando estés seguro de no necesitarlo más.',
    },
  ],

  Configuración: [
    {
      module: 'Configuración',
      target: 'config-appearance',
      title: 'Apariencia y ayudas al pasar el cursor',
      body: 'Alterna en tiempo real entre modo Claro y Oscuro según prefieras trabajar. También puedes activar o desactivar "Mostrar ayudas al pasar el cursor" para ver descripciones emergentes cuando apoyes el puntero sobre los botones de la aplicación.',
      tip: 'El cambio de tema se guarda automáticamente para la próxima vez que abras el sistema.',
    },
    {
      module: 'Configuración',
      target: 'config-period-backup',
      title: 'Administración del periodo y respaldos JSON',
      body: 'Desde aquí controlas el periodo activo: Cerrar periodo protege el mes contra ediciones accidentales (y Reabrir periodo vuelve a habilitarlo), Archivar mes lo envía a Papelera, y Eliminar mes o Eliminar año borran definitivamente. Usa Respaldar (JSON) y Restaurar (JSON) para copias portátiles completas.',
      tip: 'Cada vez que importas un Excel o restauras un respaldo, la app guarda un punto previo que puedes recuperar con "Restaurar último respaldo previo".',
    },
    {
      module: 'Configuración',
      target: 'config-admin',
      title: 'Contraseña local, bloqueo, auditoría y demo',
      body: 'Contraseña local define o cambia la clave que protege el acceso y las operaciones sensibles sobre trabajadores, sueldos y documentos. Bloquear sesión cierra la pantalla inmediatamente hasta volver a ingresarla. Ver auditoría muestra el historial general del sistema y Restablecer demo recarga los datos iniciales de prueba.',
      tip: 'Usa "Restablecer demo" únicamente si deseas reiniciar por completo la base de demostración local.',
    },
  ],
};

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function GuidedTour() {
  const { tourOpen, setTourOpen, tourStartModule, setModule } = useApp();
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [viewport, setViewport] = useState(() => ({
    vw: typeof window !== 'undefined' ? document.documentElement.clientWidth || window.innerWidth : 1280,
    vh: typeof window !== 'undefined' ? document.documentElement.clientHeight || window.innerHeight : 800,
  }));
  const [cardHeight, setCardHeight] = useState(268);
  const cardRef = useRef<HTMLDivElement>(null);

  const isPageGuide = tourStartModule !== null;
  const activeSteps = isPageGuide
    ? MODULE_GUIDES[tourStartModule] || MAIN_STEPS
    : MAIN_STEPS;

  useEffect(() => {
    if (!tourOpen) return;
    setIndex(0);
    if (tourStartModule) {
      setModule(tourStartModule);
    } else {
      setModule(MAIN_STEPS[0].module);
    }
  }, [tourOpen, tourStartModule, setModule]);

  const measure = useCallback(() => {
    if (!tourOpen) return;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    setViewport({ vw, vh });
    if (cardRef.current) {
      const h = cardRef.current.offsetHeight;
      if (h > 0) setCardHeight(h);
    }
    const step = activeSteps[index];
    if (!step) return;
    const el = document.querySelector(`[data-tour="${step.target}"]`) as HTMLElement | null;
    if (!el) {
      setRect(null);
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) {
      setRect(null);
      return;
    }
    setRect({
      top: r.top,
      left: r.left,
      width: r.width,
      height: r.height,
    });
  }, [tourOpen, index, activeSteps]);

  useEffect(() => {
    if (!tourOpen) return;
    measure();
    const t1 = window.setTimeout(measure, 70);
    const t2 = window.setTimeout(measure, 250);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [tourOpen, index, measure]);

  const go = useCallback(
    (nextIndex: number) => {
      if (nextIndex >= activeSteps.length) {
        setTourOpen(false);
        return;
      }
      if (nextIndex < 0) return;
      setIndex(nextIndex);
      setModule(activeSteps[nextIndex].module);
    },
    [activeSteps, setModule, setTourOpen]
  );

  useEffect(() => {
    if (!tourOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setTourOpen(false);
      } else if (e.key === 'ArrowRight') {
        go(index + 1);
      } else if (e.key === 'ArrowLeft') {
        go(index - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tourOpen, index, go, setTourOpen]);

  if (!tourOpen) return null;

  const step = activeSteps[index] || activeSteps[0];
  const pad = 6;
  const margin = 16;
  const { vw, vh } = viewport;
  const cardW = Math.min(isPageGuide ? 400 : 368, Math.max(240, vw - margin * 2));
  const estH = Math.min(cardHeight || 268, vh - margin * 2);

  const clampX = (x: number) => Math.max(margin, Math.min(x, vw - cardW - margin));
  const clampY = (y: number) => Math.max(margin, Math.min(y, vh - estH - margin));

  // Smart popover placement guaranteed inside viewport bounds
  let cardTop = Math.round((vh - estH) / 2);
  let cardLeft = Math.round((vw - cardW) / 2);

  if (rect) {
    const spaceBelow = vh - (rect.top + rect.height + pad);
    const spaceAbove = rect.top - pad;
    const spaceRight = vw - (rect.left + rect.width + pad);
    const spaceLeft = rect.left - pad;
    const targetRightAlignedLeft = rect.left + rect.width - cardW;

    if (spaceBelow >= estH + 14) {
      cardTop = clampY(rect.top + rect.height + pad + 10);
      cardLeft =
        rect.left + cardW > vw - margin
          ? clampX(targetRightAlignedLeft)
          : clampX(rect.left);
    } else if (spaceAbove >= estH + 14) {
      cardTop = clampY(rect.top - pad - estH - 10);
      cardLeft =
        rect.left + cardW > vw - margin
          ? clampX(targetRightAlignedLeft)
          : clampX(rect.left);
    } else if (spaceRight >= cardW + 18) {
      cardTop = clampY(rect.top);
      cardLeft = clampX(rect.left + rect.width + pad + 12);
    } else if (spaceLeft >= cardW + 18) {
      cardTop = clampY(rect.top);
      cardLeft = clampX(rect.left - pad - cardW - 12);
    } else {
      cardTop = clampY((vh - estH) / 2);
      cardLeft = clampX((vw - cardW) / 2);
    }
  }

  const content = (
    <div className="fixed inset-0 z-[75] pointer-events-auto anim-fade">
      {/* SVG Spotlight Overlay */}
      <svg
        className="fixed inset-0 w-full h-full pointer-events-auto"
        onClick={() => setTourOpen(false)}
      >
        <defs>
          <mask id="app-tour-mask">
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {rect && (
              <rect
                x={Math.max(0, rect.left - pad)}
                y={Math.max(0, rect.top - pad)}
                width={Math.min(vw, rect.width + pad * 2)}
                height={Math.min(vh, rect.height + pad * 2)}
                rx="8"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(15, 23, 42, 0.48)"
          mask="url(#app-tour-mask)"
        />
      </svg>

      {/* Spotlight Focus Ring */}
      {rect && (
        <div
          style={{
            top: Math.max(2, rect.top - pad),
            left: Math.max(2, rect.left - pad),
            width: Math.min(vw - 4, rect.width + pad * 2),
            height: Math.min(vh - 4, rect.height + pad * 2),
          }}
          className="fixed rounded-[8px] border-2 border-[var(--primary)] pointer-events-none transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
        />
      )}

      {/* Anchored Guide Card */}
      <div
        ref={cardRef}
        style={{ top: cardTop, left: cardLeft, width: cardW, maxWidth: 'calc(100vw - 32px)' }}
        onClick={(e) => e.stopPropagation()}
        className="fixed transition-[top,left] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
      >
        <div className="bg-[var(--surface)] text-[var(--text)] border border-[var(--border-strong)] rounded-[8px] shadow-2xl p-4 anim-modal">
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--primary)] min-w-0">
              <Compass className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {isPageGuide ? `Guía de ${tourStartModule}` : 'Guía interactiva'}
              </span>
              <span className="text-[var(--muted)] font-normal">·</span>
              <span className="text-[var(--muted)] font-mono tabular-nums shrink-0">
                {String(index + 1).padStart(2, '0')} / {String(activeSteps.length).padStart(2, '0')}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTourOpen(false)}
              className="p-1 text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] rounded-[4px] cursor-pointer shrink-0"
              aria-label="Cerrar guía"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Clickable step segments */}
          <div className="flex gap-1 mb-3">
            {activeSteps.map((s, i) => (
              <button
                key={`${s.target}-${i}`}
                type="button"
                onClick={() => go(i)}
                title={`${i + 1}. ${s.title}`}
                className={`flex-1 h-1.5 rounded-[2px] cursor-pointer transition-colors ${
                  i <= index ? 'bg-[var(--primary)]' : 'bg-[var(--button)] hover:bg-[var(--border-strong)]'
                }`}
              />
            ))}
          </div>

          <div className="text-[11.5px] text-[var(--muted)] mb-0.5">
            Pantalla: <span className="font-medium text-[var(--text)]">{step.module}</span>
          </div>
          <h3 className="text-[15.5px] font-semibold tracking-tight mb-1.5">{step.title}</h3>
          <p className="text-[13px] leading-relaxed text-[var(--text)] mb-2">{step.body}</p>
          <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[6px] px-2.5 py-2 text-[12px] text-[var(--muted)] mb-3.5">
            {step.tip}
          </div>

          <div className="flex items-center justify-between pt-1">
            <Button size="sm" kind="ghost" onClick={() => setTourOpen(false)}>
              Cerrar
            </Button>
            <div className="flex items-center gap-1.5">
              <Button size="sm" disabled={index === 0} onClick={() => go(index - 1)}>
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Anterior</span>
              </Button>
              <Button size="sm" kind="primary" onClick={() => go(index + 1)}>
                <span>{index === activeSteps.length - 1 ? 'Finalizar' : 'Siguiente'}</span>
                {index < activeSteps.length - 1 && <ChevronRight className="w-3.5 h-3.5" />}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
