import type { AppDatabase } from './types';

/**
 * Generates an authentic biometric grid PNG data URL on an offscreen canvas
 * (fallback-safe in environments without canvas using SVG data URL) so that
 * the Documents / Review preview looks identical to the captured app screenshots.
 */
function createBiometricGridDataUrl(name: string, no: string): string {
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="680" height="190" viewBox="0 0 680 190">
  <rect width="680" height="190" fill="#ffffff"/>
  <rect x="10" y="10" width="660" height="24" fill="#00d8f0"/>
  <text x="16" y="27" font-family="Arial, sans-serif" font-size="14" fill="#000000">No : ${no}     Name : ${name}     Dept : OBRAS</text>
  <rect x="10" y="34" width="660" height="114" fill="none" stroke="#1d8f1d" stroke-width="1.5"/>
  <rect x="10" y="148" width="660" height="30" fill="none" stroke="#1d8f1d" stroke-width="1.5"/>
  ${Array.from({ length: 8 }, (_, i) => {
    const x = 10 + (i + 1) * 73.33;
    return `<line x1="${x.toFixed(1)}" y1="34" x2="${x.toFixed(1)}" y2="178" stroke="#1d8f1d" stroke-width="1.2"/>`;
  }).join('')}
  ${[1, 2, 3, 4, 5, 6, 7, 8, 9]
    .map((d, i) => `<text x="${10 + i * 73.33 + 36}" y="168" text-anchor="middle" font-family="Arial, sans-serif" font-size="14" fill="#0000cc">${d}</text>`)
    .join('')}
  <text x="46" y="54" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" fill="#111111">08:00</text>
  <text x="46" y="72" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" fill="#111111">18:00</text>
  <text x="120" y="54" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" fill="#111111">08:00</text>
  <text x="120" y="72" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" fill="#111111">17:00</text>
  <text x="193" y="54" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" fill="#111111">08:00</text>
  <text x="193" y="72" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" fill="#111111">13:00</text>
  <text x="193" y="90" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" fill="#111111">14:00</text>
  <text x="193" y="108" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" fill="#111111">20:00</text>
  <text x="266" y="54" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" fill="#111111">08:00</text>
  <text x="413" y="54" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" fill="#111111">22:00</text>
  <text x="413" y="72" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" fill="#111111">06:00</text>
</svg>`.trim();
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function createSeedDatabase(): AppDatabase {
  return {
    years: [2025, 2026],
    periods: [
      { id: 1, anio: 2026, mes: 'Octubre', cerrado: 1, eliminado: 0 },
      { id: 2, anio: 2026, mes: 'Noviembre', cerrado: 0, eliminado: 0 },
    ],
    people: [
      { id: 'per-1', dni: '44821903', apellidos: 'Mendoza Quispe', nombres: 'Carlos Alberto' },
      { id: 'per-2', dni: '71204589', apellidos: 'Rojas Huamán', nombres: 'Lucía Fernanda' },
      { id: 'per-3', dni: '40918234', apellidos: 'Paredes Silva', nombres: 'Jorge Luis' },
      { id: 'per-4', dni: '73490112', apellidos: 'Demo', nombres: 'Ejemplo C' },
      { id: 'per-5', dni: '46120987', apellidos: 'Vargas Salazar', nombres: 'María Elena' },
    ],
    profiles: [
      { persona: 'per-1', nacimiento: '1989-11-14', observaciones: 'Residente de obra — sede Lima' },
      { persona: 'per-2', nacimiento: '1994-11-22', observaciones: 'Supervisora SSOMA' },
      { persona: 'per-3', nacimiento: '1986-05-09', observaciones: 'Especialista eléctrico' },
      { persona: 'per-4', nacimiento: '1992-11-03', observaciones: 'Registro demostrativo para revisión y OCR' },
      { persona: 'per-5', nacimiento: '1991-08-19', observaciones: 'Administración y logística' },
    ],
    pays: [
      // Octubre 2026 (Cerrado)
      {
        id: 'pay-oct-1',
        periodo: 1,
        persona: 'per-1',
        empresa: 'GPI',
        regimen: 'Planilla',
        cargo: 'Ingeniero de Campo',
        proyecto: 'Planta Sur',
        sueldo: '3500.00',
        descuento: '0.00',
        extra: '145.83',
        monto: '3645.83',
        estado: 'PAGADO',
        datos: JSON.stringify({
          banco: { 'Fecha de ingreso': '2024-03-01', BCP: '191-98451230-0-12', Moneda: 'PEN' },
        }),
        regla: JSON.stringify({
          regla: { dias: '30', jornada: '8', tarifa: '', factor: '1.25', trabajados: '', asistencia: 'si' },
          resultado: {
            base: '3500.00',
            tarifa: '14.5833',
            tarifa_extra: '18.2292',
            descuento: '0.00',
            extra: '145.83',
            otros: '0.00',
            adicionales: '0.00',
            pago: '3645.83',
          },
          faltas_h: '0',
          extras_h: '8',
          pendientes: 0,
          asistencia: [],
          ajustes: [],
          aviso: 'No se imputan días sin registro. Verificar solapamientos entre ajustes manuales y asistencia.',
        }),
        eliminado: 0,
        vinculo: 'V-OCT-01',
        condicion: JSON.stringify({ dias: '30', jornada: '8', tarifa: '', factor: '1.25', trabajados: '', asistencia: 'si' }),
        estado_laboral: 'Activo',
        importe_validado: 1,
      },
      // Noviembre 2026 (Abierto)
      {
        id: 'pay-1',
        periodo: 2,
        persona: 'per-1',
        empresa: 'GPI',
        regimen: 'Planilla',
        cargo: 'Ingeniero de Campo',
        proyecto: 'Planta Sur',
        sueldo: '3500.00',
        descuento: '0.00',
        extra: '0.00',
        monto: '3500.00',
        estado: 'PAGADO',
        datos: JSON.stringify({
          banco: { 'Fecha de ingreso': '2024-03-01', BCP: '191-98451230-0-12', Moneda: 'PEN' },
        }),
        regla: '',
        eliminado: 0,
        vinculo: 'V-NOV-01',
        condicion: '',
        estado_laboral: 'Activo',
        importe_validado: 1,
      },
      {
        id: 'pay-2',
        periodo: 2,
        persona: 'per-2',
        empresa: 'ERCON',
        regimen: 'Planilla',
        cargo: 'Supervisora SSOMA',
        proyecto: 'Subestación Norte',
        sueldo: '2800.00',
        descuento: '0.00',
        extra: '210.00',
        monto: '3010.00',
        estado: 'Pendiente',
        datos: JSON.stringify({
          banco: { 'Fecha de ingreso': '2025-01-15', BBVA: '0011-0182-0200451290', Moneda: 'PEN' },
        }),
        regla: '',
        eliminado: 0,
        vinculo: 'V-NOV-02',
        condicion: '',
        estado_laboral: 'Activo',
        importe_validado: 1,
      },
      {
        id: 'pay-3',
        periodo: 2,
        persona: 'per-3',
        empresa: 'ERCON',
        regimen: 'RH',
        cargo: 'Técnico Electricista',
        proyecto: 'Subestación Norte',
        sueldo: '2400.00',
        descuento: '120.00',
        extra: '0.00',
        monto: '2280.00',
        estado: 'Pendiente',
        datos: JSON.stringify({
          original: [3, 'ERCON', 'Paredes Silva', 'Jorge Luis', '40918234', 'RH', 'Técnico Electricista', 'Subestación Norte', '2025-04-01', 2400, 120, 0, 2280, 'Pendiente', '', '898-3142290123', '', 'PEN', 'Activo'],
          formulas: { M9: '=J9-K9+L9' },
          banco: { 'Fecha de ingreso': '2025-04-01', Interbank: '898-3142290123', Moneda: 'PEN' },
        }),
        regla: '',
        eliminado: 0,
        vinculo: 'V-NOV-03',
        condicion: '',
        estado_laboral: 'Activo',
        importe_validado: 0,
      },
      {
        id: 'pay-4',
        periodo: 2,
        persona: 'per-4',
        empresa: 'GPI',
        regimen: 'Planilla',
        cargo: 'Operario Civil',
        proyecto: 'Planta Sur',
        sueldo: '2200.00',
        descuento: '0.00',
        extra: '0.00',
        monto: '1500.00',
        estado: 'Pendiente',
        datos: JSON.stringify({
          banco: { 'Fecha de ingreso': '2026-02-01', BCP: '191-44501230-0-88', Moneda: 'PEN' },
        }),
        regla: '',
        eliminado: 0,
        vinculo: 'V-NOV-04',
        condicion: '',
        estado_laboral: 'Activo',
        importe_validado: 0,
      },
      {
        id: 'pay-5',
        periodo: 2,
        persona: 'per-5',
        empresa: 'GPI',
        regimen: 'RH',
        cargo: 'Asistente Administrativa',
        proyecto: 'Oficina Central',
        sueldo: '1950.00',
        descuento: '0.00',
        extra: '0.00',
        monto: '',
        estado: 'Pendiente',
        datos: JSON.stringify({
          banco: { 'Fecha de ingreso': '2025-09-01', CCI: '00219112345678901254', Moneda: 'PEN' },
        }),
        regla: '',
        eliminado: 0,
        vinculo: 'V-NOV-05',
        condicion: '',
        estado_laboral: 'Activo',
        importe_validado: 0,
      },
    ],
    attendance: [
      {
        id: 'att-1',
        pago: 'pay-1',
        fecha: '2026-11-02',
        entrada: '08:00',
        salida: '18:00',
        refrigerio: 60,
        minutos: 540,
        estado: 'Marcado',
        nota: 'Jornada regular completa',
        eliminado: 0,
        marcas: JSON.stringify(['08:00', '13:00', '14:00', '18:00']),
        esperados: 540,
        aprobado: 1,
        nocturno: 0,
        documento: null,
      },
      {
        id: 'att-2',
        pago: 'pay-2',
        fecha: '2026-11-03',
        entrada: '08:00',
        salida: '19:30',
        refrigerio: 0,
        minutos: 630,
        estado: 'Marcado',
        nota: 'Supervisión extensión de turno',
        eliminado: 0,
        marcas: JSON.stringify(['08:00', '13:00', '14:00', '19:30']),
        esperados: 480,
        aprobado: 1,
        nocturno: 0,
        documento: null,
      },
      {
        id: 'att-3',
        pago: 'pay-4',
        fecha: '2026-11-01',
        entrada: '08:00',
        salida: '18:00',
        refrigerio: 60,
        minutos: 540,
        estado: 'Marcado',
        nota: 'OCR: requiere revisión de marcas y refrigerio',
        eliminado: 0,
        marcas: JSON.stringify(['08:00', '18:00']),
        esperados: null,
        aprobado: 0,
        nocturno: 0,
        documento: 'doc-1',
      },
      {
        id: 'att-4',
        pago: 'pay-4',
        fecha: '2026-11-04',
        entrada: '08:00',
        salida: '',
        refrigerio: 0,
        minutos: null,
        estado: 'Marcado',
        nota: 'Falta marcación de salida',
        eliminado: 0,
        marcas: JSON.stringify(['08:00']),
        esperados: 480,
        aprobado: 0,
        nocturno: 0,
        documento: 'doc-1',
      },
    ],
    justifications: [
      {
        id: 'just-1',
        pago: 'pay-2',
        fecha: '2026-11-05',
        tipo: 'Permiso',
        motivo: 'Trámite médico matutino con constancia',
        estado: 'Aprobada',
        eliminado: 0,
      },
    ],
    adjustments: [
      {
        id: 'adj-1',
        pago: 'pay-2',
        fecha: '2026-11-03',
        tipo: 'Ingreso fijo',
        concepto: 'Bono movilidad de obra',
        cantidad: '210',
        tarifa: '',
        factor: '1',
        nota: 'Autorizado por gerencia',
        eliminado: 0,
      },
      {
        id: 'adj-2',
        pago: 'pay-3',
        fecha: '2026-11-06',
        tipo: 'Descuento fijo',
        concepto: 'Adelanto quincena',
        cantidad: '120',
        tarifa: '',
        factor: '1',
        nota: 'Recibo #412',
        eliminado: 0,
      },
    ],
    documents: [
      {
        id: 'doc-1',
        pago: 'pay-4',
        periodo: 2,
        nombre: 'Demo pendiente.png',
        contenidoDataUrl: createBiometricGridDataUrl('DEMO', '99'),
        sha: 'seed-doc-1',
        ocr: JSON.stringify({
          rows: [
            { day: 1, marks: '08:00 18:00', warning: 'Revisar' },
            { day: 2, marks: '08:00 17:00', warning: 'Revisar' },
            { day: 3, marks: '08:00 13:00 14:00 20:00', warning: 'Revisar' },
            { day: 4, marks: '08:00', warning: 'Marcaciones incompletas' },
            { day: 6, marks: '22:00 06:00', warning: 'Revisar' },
          ],
          text: 'No : 99 Name : DEMO Dept : TEST\nDía 1: 08:00 18:00\nDía 2: 08:00 17:00\nDía 3: 08:00 13:00 14:00 20:00\nDía 4: 08:00\nDía 6: 22:00 06:00',
        }),
        confirmado: 0,
        eliminado: 0,
      },
      {
        id: 'doc-2',
        pago: null,
        periodo: 2,
        nombre: 'Biometrico_Sin_Asignar_Nov.png',
        contenidoDataUrl: createBiometricGridDataUrl('SIN ASIGNAR', '104'),
        sha: 'seed-doc-2',
        ocr: JSON.stringify({
          rows: [
            { day: 1, marks: '08:00 18:00', warning: 'Revisar' },
            { day: 2, marks: '08:00 17:00', warning: 'Revisar' },
          ],
          text: 'No : 104 Name : SIN ASIGNAR Dept : OBRAS',
        }),
        confirmado: 0,
        eliminado: 0,
      },
    ],
    events: [
      {
        id: 'evt-1',
        periodo: 2,
        fecha: '2026-11-10',
        titulo: 'Cierre de tareo quincenal',
        nota: 'Validar biométricos de Planta Sur y Subestación Norte',
        eliminado: 0,
      },
      {
        id: 'evt-2',
        periodo: 2,
        fecha: '2026-11-25',
        titulo: 'Revisión previa de planilla',
        nota: 'Confirmar adelantos y horas extras antes de fin de mes',
        eliminado: 0,
      },
    ],
    relations: [],
    calculations: [],
    audit: [
      {
        id: 1,
        fecha: '2026-11-01 09:00:00',
        accion: 'Inicialización',
        detalle: 'Base demostrativa de GPI & ERCON cargada para evaluación web',
      },
    ],
    settings: {
      theme: 'light',
      hoverHelp: true,
      passwordHash: '',
      passwordPromptCompleted: false,
      holidays: [],
      holidaysSyncedAt: '',
      holidaysSource: '',
    },
  };
}
