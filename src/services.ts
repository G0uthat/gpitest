import {
  MONTHS,
  type AdjustmentKind,
  type AppDatabase,
  type AttendanceRecord,
  type AttendanceStatus,
  type AuditEntry,
  type LiquidationDetail,
  type LiquidationRuleInput,
  type PayLink,
  type PaymentReceipt,
  type Period,
  type Person,
  type PlanillaConfig,
  type RhConfig,
} from './types';
import { calcular, dec, jornadaMin, moneyStr, normalizeTimeStr } from './motor';

export function uid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function nowUtcString(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

export function addAudit(db: AppDatabase, accion: string, detalle: string): AuditEntry {
  const nextId = db.audit.reduce((m, a) => Math.max(m, a.id), 0) + 1;
  const entry: AuditEntry = {
    id: nextId,
    fecha: nowUtcString(),
    accion,
    detalle,
  };
  db.audit.unshift(entry);
  // Keep audit history; do not silently discard earlier entries.
  return entry;
}

export function getActivePeriod(db: AppDatabase, pid: number | null): Period {
  const p = db.periods.find((x) => x.id === pid && !x.eliminado && !x.cerrado);
  if (!p) throw new Error('Periodo no disponible o cerrado');
  return p;
}

export function getWritablePay(db: AppDatabase, payId: string): PayLink {
  const r = db.pays.find((x) => x.id === payId && !x.eliminado);
  if (!r) throw new Error('Vínculo no disponible');
  getActivePeriod(db, r.periodo);
  if ((r.estado || '').toUpperCase() === 'PAGADO') {
    throw new Error('Pago confirmado: reabrir el pago antes de editar');
  }
  return r;
}

export function checkDateInPeriod(db: AppDatabase, payId: string, dateStr: string): string {
  const r = getWritablePay(db, payId);
  const p = getActivePeriod(db, r.periodo);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) throw new Error('Fecha inválida (usar AAAA-MM-DD)');
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    throw new Error('Fecha inválida en el calendario');
  }
  const mIdx = MONTHS.indexOf(p.mes as (typeof MONTHS)[number]) + 1;
  if (mIdx <= 0 || year !== p.anio || month !== mIdx) {
    throw new Error('La fecha no pertenece al periodo seleccionado');
  }
  return dateStr.trim();
}

export function copyPeriod(
  db: AppDatabase,
  sourcePid: number,
  targetPid: number,
  onlyActive = true
): number {
  getActivePeriod(db, targetPid);
  if (db.pays.some((p) => p.periodo === targetPid)) {
    throw new Error('Destino no vacío');
  }
  const sourceRows = db.pays.filter((p) => p.periodo === sourcePid && !p.eliminado);
  let count = 0;
  for (const r of sourceRows) {
    const laboral = (r.estado_laboral || '').toLowerCase();
    if (onlyActive && (laboral === 'inactivo' || laboral === 'cesado' || laboral === 'baja')) {
      continue;
    }
    let dataObj: Record<string, unknown> = {};
    try {
      dataObj = JSON.parse(r.datos || '{}');
    } catch {
      dataObj = {};
    }
    delete dataObj.formulas;
    delete dataObj.fila;
    if (Array.isArray(dataObj.original)) {
      const orig = [...dataObj.original];
      for (const k of [10, 11, 12, 13]) {
        if (k < orig.length) orig[k] = null;
      }
      dataObj.original = orig;
    }
    const newId = uid();
    db.pays.push({
      id: newId,
      periodo: targetPid,
      persona: r.persona,
      empresa: r.empresa,
      regimen: r.regimen,
      cargo: r.cargo,
      proyecto: r.proyecto,
      sueldo: r.sueldo,
      descuento: '0',
      extra: '0',
      monto: '',
      estado: 'Pendiente',
      datos: JSON.stringify(dataObj),
      regla: '',
      eliminado: 0,
      vinculo: r.vinculo,
      condicion: r.condicion,
      estado_laboral: r.estado_laboral,
      importe_validado: 0,
    });
    count++;
  }
  addAudit(db, 'Copiar periodo', `${sourcePid} → ${targetPid}: ${count}`);
  return count;
}

export function periodYm(p: Period): string {
  const mIdx = Math.max(1, MONTHS.indexOf(p.mes as (typeof MONTHS)[number]) + 1);
  return `${p.anio}-${String(mIdx).padStart(2, '0')}`;
}

export function periodBounds(p: Period): { start: string; end: string } {
  const mIdx = MONTHS.indexOf(p.mes as (typeof MONTHS)[number]) + 1;
  if (mIdx <= 0) {
    return { start: `${p.anio}-01-01`, end: `${p.anio}-12-31` };
  }
  const lastDay = new Date(p.anio, mIdx, 0).getDate();
  const mm = String(mIdx).padStart(2, '0');
  return {
    start: `${p.anio}-${mm}-01`,
    end: `${p.anio}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function doesRhConfigMatchPeriod(rh: RhConfig | undefined, period: Period): boolean {
  if (!rh || !rh.activo) return false;
  if (rh.modo === 'permanente') return true;
  if (rh.modo === 'mes') return rh.periodoUnico === period.id;
  const bounds = periodBounds(period);
  const startOk = !rh.desde || rh.desde <= bounds.end;
  const endOk = !rh.hasta || rh.hasta >= bounds.start;
  return startOk && endOk;
}

function upsertRegimePayLink(
  db: AppDatabase,
  period: Period,
  personId: string,
  regimen: 'Planilla' | 'RH',
  cfg: { empresa: string; cargo: string; proyecto: string; sueldo: string },
  updateExistingUnpaid: boolean
): 'created' | 'updated' | 'unchanged' {
  const normReg = regimen.toLowerCase();
  const existing = db.pays.find(
    (p) =>
      p.periodo === period.id &&
      !p.eliminado &&
      p.persona === personId &&
      p.regimen.trim().toLowerCase() === normReg
  );
  const cleanSueldo = cfg.sueldo !== '' ? moneyStr(cfg.sueldo) : '0.00';
  const nextEmp = (cfg.empresa || '').trim() || existing?.empresa || 'GPI';
  const nextCargo = (cfg.cargo || '').trim();
  const nextProy = (cfg.proyecto || '').trim();
  if (existing) {
    if (updateExistingUnpaid && (existing.estado || '').toUpperCase() !== 'PAGADO') {
      const changed =
        existing.empresa !== nextEmp ||
        existing.cargo !== nextCargo ||
        existing.proyecto !== nextProy ||
        existing.sueldo !== cleanSueldo;
      if (changed) {
        existing.empresa = nextEmp;
        existing.cargo = nextCargo;
        existing.proyecto = nextProy;
        existing.sueldo = cleanSueldo;
        existing.importe_validado = 0;
        return 'updated';
      }
    }
    return 'unchanged';
  }
  const id = uid();
  db.pays.push({
    id,
    periodo: period.id,
    persona: personId,
    empresa: nextEmp,
    regimen,
    cargo: nextCargo,
    proyecto: nextProy,
    sueldo: cleanSueldo,
    descuento: '0',
    extra: '0',
    monto: '',
    estado: 'Pendiente',
    datos: '{}',
    regla: '',
    eliminado: 0,
    vinculo: id,
    condicion: '',
    estado_laboral: 'Activo',
    importe_validado: 0,
  });
  return 'created';
}

/** Add an explicitly selected monthly link, without inventing a salary. */
export function registerWorkerMonthLink(db: AppDatabase, personId: string, periodId: number | null, input: { empresa: string; regimen: 'Planilla' | 'RH'; sueldo?: string }): PayLink {
  const period = getActivePeriod(db, periodId);
  if (!db.people.some(p => p.id === personId)) throw new Error('Trabajador no encontrado');
  const empresa = input.empresa.trim();
  if (!empresa || !['Planilla', 'RH'].includes(input.regimen)) throw new Error('Selecciona empresa y régimen');
  if (db.pays.some(p => !p.eliminado && p.persona === personId && p.periodo === period.id && p.empresa.toLowerCase() === empresa.toLowerCase() && (input.regimen === 'Planilla' ? /planilla/i.test(p.regimen) : /\brh\b|honorario/i.test(p.regimen)))) throw new Error('Ya existe este vínculo en el mes');
  const raw = (input.sueldo || '').trim();
  if (raw && (!/^\d+(?:[.,]\d{1,2})?$/.test(raw) || !Number.isFinite(Number(raw.replace(',', '.'))))) throw new Error('Introduce un sueldo válido o déjalo vacío');
  const id = uid();
  const pay: PayLink = { id, periodo: period.id, persona: personId, empresa, regimen: input.regimen, cargo: '', proyecto: '', sueldo: raw ? moneyStr(raw) : '', descuento: '0', extra: '0', monto: '', estado: 'Pendiente', datos: '{}', regla: '', eliminado: 0, vinculo: id, condicion: '', estado_laboral: 'Activo', importe_validado: 0 };
  db.pays.push(pay);
  addAudit(db, 'Crear vínculo mensual desde ficha', id);
  return pay;
}

export function syncRecurringRegimesToPeriod(db: AppDatabase, targetPid: number): number {
  const period = getActivePeriod(db, targetPid);
  const targetYm = periodYm(period);
  let created = 0;

  for (const prof of db.profiles) {
    if (!db.people.some((per) => per.id === prof.persona)) continue;

    if (prof.planillaFija?.activo) {
      const fromOk = !prof.planillaFija.desdePeriodo || prof.planillaFija.desdePeriodo <= targetYm;
      if (fromOk) {
        if (upsertRegimePayLink(db, period, prof.persona, 'Planilla', prof.planillaFija, false) === 'created') {
          created++;
        }
      }
    }

    if (doesRhConfigMatchPeriod(prof.rhConfig, period) && prof.rhConfig) {
      if (upsertRegimePayLink(db, period, prof.persona, 'RH', prof.rhConfig, false) === 'created') {
        created++;
      }
    }
  }

  if (created > 0) {
    addAudit(db, 'Aplicar sueldos fijos', `${period.mes} ${period.anio}: ${created} vínculo(s)`);
  }
  return created;
}

export function applyWorkerRegimesToOpenPeriods(
  db: AppDatabase,
  personId: string,
  regimen: 'Planilla' | 'RH',
  targetPid?: number | null
): { created: number; updated: number } {
  const prof = db.profiles.find((f) => f.persona === personId);
  if (!prof) return { created: 0, updated: 0 };

  let created = 0;
  let updated = 0;
  const openPeriods = db.periods.filter((p) => !p.eliminado && !p.cerrado);

  for (const period of openPeriods) {
    if (regimen === 'Planilla') {
      const cfg: PlanillaConfig | undefined = prof.planillaFija;
      if (!cfg?.activo) continue;
      const fromOk =
        period.id === targetPid ||
        !cfg.desdePeriodo ||
        cfg.desdePeriodo <= periodYm(period);
      if (!fromOk) continue;
      const res = upsertRegimePayLink(db, period, personId, 'Planilla', cfg, true);
      if (res === 'created') created++;
      else if (res === 'updated') updated++;
    } else {
      const cfg: RhConfig | undefined = prof.rhConfig;
      if (!doesRhConfigMatchPeriod(cfg, period) || !cfg) continue;
      const res = upsertRegimePayLink(db, period, personId, 'RH', cfg, true);
      if (res === 'created') created++;
      else if (res === 'updated') updated++;
    }
  }

  return { created, updated };
}

export function saveAttendance(
  db: AppDatabase,
  params: {
    payId: string;
    date: string;
    marks: string[];
    breakMin: number | string;
    expected: number | string | null;
    status: AttendanceStatus;
    approved: boolean;
    overnight?: boolean;
    manual?: number | string | null;
    note?: string;
    documentId?: string | null;
    replace?: boolean;
    descansoSustitutorio?: boolean;
  }
): string {
  const {
    payId,
    date,
    marks: rawMarks,
    breakMin,
    expected: rawExpected,
    status,
    approved,
    overnight = false,
    manual = null,
    note = '',
    documentId = null,
    replace = false,
  } = params;

  checkDateInPeriod(db, payId, date);
  const marks = rawMarks
    .map((m) => normalizeTimeStr(m) ?? m.trim())
    .filter(Boolean);
  const expected =
    rawExpected === '' || rawExpected === null || rawExpected === undefined
      ? null
      : Number(rawExpected);
  if (expected !== null && (!Number.isInteger(expected) || expected < 0 || expected > 1440)) {
    throw new Error('Minutos esperados inválidos');
  }
  const validStatuses: AttendanceStatus[] = [
    'Marcado',
    'Inasistencia',
    'Descanso',
    'Permiso',
    'Campo',
    'Viaje',
    'Pendiente',
  ];
  if (!validStatuses.includes(status)) {
    throw new Error('Estado de asistencia inválido');
  }

  let n: number | null = null;
  if (status === 'Marcado') {
    if (marks.length === 0 && manual !== '' && manual !== null && manual !== undefined) {
      n = Number(manual);
    } else {
      try {
        n = jornadaMin(marks, Number(breakMin || 0), overnight);
      } catch (err) {
        if (approved) throw err;
        n = manual !== '' && manual !== null && manual !== undefined ? Number(manual) : null;
      }
    }
  } else if (status === 'Inasistencia') {
    if (marks.length > 0) {
      throw new Error('Una inasistencia no debe tener marcaciones');
    }
    n = 0;
  } else if (status === 'Campo' || status === 'Viaje' || status === 'Permiso' || status === 'Descanso') {
    n = manual === '' || manual === null || manual === undefined ? null : Number(manual);
  } else {
    n = null;
  }

  if (n !== null && (!Number.isInteger(n) || n < 0 || n > 1440)) {
    throw new Error('Minutos efectivos inválidos');
  }
  if (approved && (expected === null || n === null)) {
    throw new Error('La aprobación exige minutos efectivos y esperados explícitos');
  }
  if (documentId) {
    const doc = db.documents.find((d) => d.id === documentId);
    if (!doc || doc.pago !== payId || doc.eliminado) {
      throw new Error('Evidencia no vinculada');
    }
  }

  const existingIdx = db.attendance.findIndex((a) => a.pago === payId && a.fecha === date);
  if (existingIdx >= 0 && !db.attendance[existingIdx].eliminado && !replace) {
    throw new Error('Ya existe un registro para esa fecha; editar explícitamente');
  }

  const id = existingIdx >= 0 ? db.attendance[existingIdx].id : uid();
  const record: AttendanceRecord = {
    id,
    pago: payId,
    fecha: date,
    entrada: marks[0] || '',
    salida: marks.length > 1 ? marks[marks.length - 1] : '',
    refrigerio: Number(breakMin || 0),
    minutos: n,
    estado: status,
    nota: note,
    eliminado: 0,
    marcas: JSON.stringify(marks),
    esperados: expected,
    aprobado: approved ? 1 : 0,
    nocturno: overnight ? 1 : 0,
    documento: documentId,
    descansoSustitutorio: params.descansoSustitutorio ?? (existingIdx >= 0 ? db.attendance[existingIdx].descansoSustitutorio : undefined),
  };

  if (existingIdx >= 0) {
    db.attendance[existingIdx] = record;
  } else {
    db.attendance.push(record);
  }

  const pay = db.pays.find((p) => p.id === payId);
  if (pay) pay.importe_validado = 0;
  addAudit(db, 'Asistencia registrada', id);
  return id;
}

export function approveAttendanceBatch(db: AppDatabase, recordIds: string[]): void {
  const records = db.attendance.filter((a) => recordIds.includes(a.id));
  for (const row of records) {
    if (row.eliminado || row.esperados === null || row.minutos === null || row.estado === 'Pendiente') {
      throw new Error('Completa y revisa las jornadas seleccionadas antes de aprobarlas.');
    }
    const marks: string[] = JSON.parse(row.marcas || '[]');
    if (
      row.estado === 'Marcado' &&
      marks.length > 0 &&
      jornadaMin(marks, row.refrigerio, Boolean(row.nocturno)) !== row.minutos
    ) {
      throw new Error('Las horas registradas no coinciden con las marcaciones. Revisa la jornada.');
    }
  }
  for (const row of records) {
    const marks: string[] = JSON.parse(row.marcas || '[]');
    saveAttendance(db, {
      payId: row.pago,
      date: row.fecha,
      marks,
      breakMin: row.refrigerio,
      expected: row.esperados,
      status: row.estado,
      approved: true,
      overnight: Boolean(row.nocturno),
      manual: row.minutos,
      note: row.nota,
      documentId: row.documento,
      descansoSustitutorio: row.descansoSustitutorio,
      replace: true,
    });
  }
}

export function addAdjustment(
  db: AppDatabase,
  params: {
    payId: string;
    date: string;
    kind: AdjustmentKind;
    concept: string;
    qty: string;
    rate?: string;
    factor?: string;
    note?: string;
  }
): string {
  const { payId, date, kind, concept, qty, rate = '', factor = '1', note = '' } = params;
  checkDateInPeriod(db, payId, date);
  const validKinds: AdjustmentKind[] = [
    'Adelanto',
    'Descuento fijo',
    'Ingreso fijo',
    'Horas faltantes',
    'Horas extra',
    'Días faltantes',
  ];
  if (!validKinds.includes(kind)) throw new Error('Tipo inválido');
  if (
    !concept.trim() ||
    dec(qty) < 0 ||
    dec(factor) < 0 ||
    (rate !== '' && dec(rate) < 0)
  ) {
    throw new Error('Concepto o valor inválido');
  }
  const id = uid();
  db.adjustments.push({
    id,
    pago: payId,
    fecha: date,
    tipo: kind,
    concepto: concept.trim(),
    cantidad: String(dec(qty)),
    tarifa: rate,
    factor,
    nota: note,
    eliminado: 0,
  });
  const pay = db.pays.find((p) => p.id === payId);
  if (pay) pay.importe_validado = 0;
  addAudit(db, 'Ajuste', id);
  return id;
}

export function previewLiquidation(
  db: AppDatabase,
  payId: string,
  rule: LiquidationRuleInput
): LiquidationDetail {
  const r = getWritablePay(db, payId);
  if ((r.sueldo === '' || r.sueldo === null) && !rule.origen) {
    throw new Error('Falta sueldo base');
  }
  let base = dec(r.sueldo);
  let relation: LiquidationDetail['relacion'] = null;

  if (rule.origen) {
    const src = db.pays.find((p) => p.id === rule.origen && !p.eliminado);
    if (
      !src ||
      src.id === payId ||
      src.persona !== r.persona ||
      src.periodo !== r.periodo ||
      !src.importe_validado ||
      src.monto === '' ||
      (src.estado || '').toUpperCase() !== 'PAGADO'
    ) {
      throw new Error(
        'El origen debe ser otro vínculo pagado y validado de la misma persona y periodo'
      );
    }
    if (db.relations.some((rel) => rel.destino === src.id)) {
      throw new Error('No encadenar relaciones de pagos combinados');
    }
    const total = dec(rule.total_acordado);
    base = total - dec(src.monto);
    relation = {
      origen: src.id,
      total: String(total),
      pago_origen: src.monto,
      base_resultante: String(base),
    };
    if (base < 0) {
      throw new Error('El pago de origen supera el total acordado');
    }
  }

  const days = dec(rule.dias);
  const hours = dec(rule.jornada);
  if (days <= 0 || hours <= 0) {
    throw new Error('Divisores positivos requeridos');
  }
  if (rule.asistencia !== 'si' && rule.asistencia !== 'no') {
    throw new Error('Indicar si se usa asistencia aprobada');
  }

  let faltas = 0;
  let extras = 0;
  let statutoryExtra = 0;
  const processedDates = new Set<string>();
  let pending = 0;
  const used: string[] = [];
  const holidayMap = new Map((db.settings.holidays || []).map((h) => [h.fecha, h]));
  let other = 0;
  let additional = 0;
  const items: { id: string; tipo: string; concepto: string; importe: string }[] = [];
  const detalleFaltas: NonNullable<LiquidationDetail['detalle_faltas']> = [];
  const hr = base / days / hours;
  const te = rule.tarifa === '' || rule.tarifa === undefined ? hr : dec(rule.tarifa);
  const factor = dec(rule.factor || '1');

  if (rule.asistencia === 'si') {
    const attRows = db.attendance
      .filter((x) => x.pago === payId && !x.eliminado)
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
    for (const a of attRows) {
      if (!a.aprobado || a.esperados === null || a.minutos === null) {
        pending++;
        continue;
      }
      if (processedDates.has(a.fecha)) { pending++; continue; }
      processedDates.add(a.fecha);
      const holiday = holidayMap.get(a.fecha);
      const delta = a.minutos - a.esperados;
      if (!holiday || r.regimen !== 'Planilla' || /no laborable/i.test(holiday.tipo)) {
        const missMin = Math.max(0, -delta);
        if (missMin > 0) {
          faltas += missMin / 60;
          detalleFaltas.push({
            fecha: a.fecha,
            tipo: a.estado === 'Inasistencia' ? 'Inasistencia' : 'Horas faltantes',
            minutos_faltantes: missMin,
            importe: moneyStr((missMin / 60) * hr),
            nota: a.nota || (a.estado === 'Inasistencia' ? 'Día faltado' : 'Jornada incompleta'),
          });
        }
      } else if (a.estado === 'Marcado' && a.minutos > 0 && a.descansoSustitutorio === undefined) {
        pending++; // Require explicit decision before settlement.
      } else if (a.estado === 'Marcado' && a.minutos > 0 && a.descansoSustitutorio === false) {
        // Monthly salary includes the paid holiday. Work without substituted rest adds work remuneration plus 100% surcharge.
        const holidayHours = Math.min(a.minutos, a.esperados) / 60;
        if (holidayHours > 0) {
          const holidayBonusStr = moneyStr(holidayHours * hr * 2);
          const holidayBonus = dec(holidayBonusStr);
          if (holidayBonus > 0) {
            additional += holidayBonus;
            items.push({
              id: `feriado-${a.id}`,
              tipo: 'Feriado (sin descanso sustitutorio)',
              concepto: `${holiday.nombre} (${a.fecha})`,
              importe: holidayBonusStr,
            });
          }
        }
      }
      const dayExtras = Math.max(0, delta) / 60;
      extras += dayExtras;
      if (r.regimen === 'Planilla') statutoryExtra += te * (Math.min(2, dayExtras) * Math.max(1.25, factor) + Math.max(0, dayExtras - 2) * Math.max(1.35, factor));
      used.push(a.id);
    }
  }

  for (const a of db.adjustments.filter((x) => x.pago === payId && !x.eliminado)) {
    const q = dec(a.cantidad);
    const k = a.tipo;
    const rate =
      a.tarifa !== '' && a.tarifa !== null
        ? dec(a.tarifa)
        : k === 'Horas extra'
          ? te * factor
          : k === 'Días faltantes'
            ? base / days
            : hr;
    const valStr = moneyStr(
      k === 'Adelanto' || k === 'Descuento fijo' || k === 'Ingreso fijo'
        ? q
        : q * rate * dec(a.factor || '1')
    );
    const val = dec(valStr);
    if (k === 'Ingreso fijo' || k === 'Horas extra') {
      additional += val;
    } else {
      other += val;
    }
    items.push({ id: a.id, tipo: k, concepto: a.concepto, importe: valStr });
  }

  const result = calcular({
    base,
    dias: days,
    jornada: hours,
    faltas,
    extras: r.regimen === 'Planilla' ? 0 : extras,
    tarifa: rule.tarifa,
    factor,
    otros: other,
    trabajados: rule.trabajados,
    adicionales: additional + (r.regimen === 'Planilla' ? statutoryExtra : 0),
  });
  if (r.regimen === 'Planilla') {
    result.extra = moneyStr(statutoryExtra);
    result.adicionales = moneyStr(additional);
  }

  return {
    regla: rule,
    relacion: relation,
    resultado: result,
    faltas_h: String(Number(faltas.toFixed(4))),
    extras_h: String(Number(extras.toFixed(4))),
    pendientes: pending,
    asistencia: used,
    ajustes: items,
    detalle_faltas: detalleFaltas,
    aviso:
      'Los días sin registro requieren revisión manual. Los feriados nacionales trabajados requieren indicar si hubo descanso sustitutorio antes de confirmar.',
  };
}

export function approveValidAttendanceForPay(db: AppDatabase, payId: string): number {
  const readyIds = db.attendance
    .filter(
      (a) =>
        a.pago === payId &&
        !a.eliminado &&
        !a.aprobado &&
        a.estado !== 'Pendiente' &&
        a.minutos !== null &&
        a.esperados !== null
    )
    .map((a) => a.id);
  if (readyIds.length === 0) return 0;
  approveAttendanceBatch(db, readyIds);
  return readyIds.length;
}

export interface DiscountExplanation {
  missedDays: { fecha: string; minutosFaltantes: number; estimado: string; aprobado: boolean; nota: string }[];
  shortDays: { fecha: string; minutosFaltantes: number; estimado: string; aprobado: boolean; nota: string }[];
  discountAdjustments: { fecha: string; tipo: string; concepto: string; importe: string }[];
  profileNote: string;
  excelFormulaDescuento: string;
  approxDaysBase30: string | null;
  approxDaysWorking26: string | null;
  approxHoursBase30: string | null;
  totalExplainedSoles: number;
}

export function explainPayDiscount(db: AppDatabase, pay: PayLink): DiscountExplanation {
  let cond: Partial<LiquidationRuleInput> = {};
  try {
    cond = JSON.parse(pay.condicion || '{}');
  } catch {
    cond = {};
  }
  const daysDiv = dec(cond.dias || '30') || 30;
  const hoursDiv = dec(cond.jornada || '8') || 8;
  const baseVal = dec(pay.sueldo || '0');
  const hourRate = baseVal > 0 ? baseVal / daysDiv / hoursDiv : 0;

  const holidaySet = new Set((db.settings.holidays || []).map((h) => h.fecha));
  const attRows = db.attendance
    .filter((a) => a.pago === pay.id && !a.eliminado)
    .sort((a, b) => a.fecha.localeCompare(b.fecha));

  const missedDays: DiscountExplanation['missedDays'] = [];
  const shortDays: DiscountExplanation['shortDays'] = [];
  let rawAttDiscount = 0;

  for (const a of attRows) {
    if (holidaySet.has(a.fecha)) continue;
    if (a.estado === 'Inasistencia') {
      const miss = a.esperados ?? 480;
      const rawEst = (miss / 60) * hourRate;
      const est = moneyStr(rawEst);
      if (a.aprobado) rawAttDiscount += rawEst;
      missedDays.push({
        fecha: a.fecha,
        minutosFaltantes: miss,
        estimado: est,
        aprobado: Boolean(a.aprobado),
        nota: a.nota || 'Inasistencia',
      });
    } else if (a.minutos !== null && a.esperados !== null && a.minutos < a.esperados) {
      const miss = a.esperados - a.minutos;
      const rawEst = (miss / 60) * hourRate;
      const est = moneyStr(rawEst);
      if (a.aprobado) rawAttDiscount += rawEst;
      shortDays.push({
        fecha: a.fecha,
        minutosFaltantes: miss,
        estimado: est,
        aprobado: Boolean(a.aprobado),
        nota: a.nota || 'Horas faltantes',
      });
    }
  }
  let totalExplained = dec(moneyStr(rawAttDiscount));

  const discountAdjustments: DiscountExplanation['discountAdjustments'] = [];
  for (const adj of db.adjustments.filter((x) => x.pago === pay.id && !x.eliminado)) {
    if (adj.tipo === 'Ingreso fijo' || adj.tipo === 'Horas extra') continue;
    const q = dec(adj.cantidad);
    const rate =
      adj.tarifa !== '' && adj.tarifa !== null
        ? dec(adj.tarifa)
        : adj.tipo === 'Días faltantes'
          ? baseVal / daysDiv
          : hourRate;
    const valStr = moneyStr(
      adj.tipo === 'Adelanto' || adj.tipo === 'Descuento fijo'
        ? q
        : q * rate * dec(adj.factor || '1')
    );
    totalExplained += dec(valStr);
    discountAdjustments.push({
      fecha: adj.fecha,
      tipo: adj.tipo,
      concepto: adj.concepto,
      importe: valStr,
    });
  }

  const prof = db.profiles.find((f) => f.persona === pay.persona);
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(pay.datos || '{}');
  } catch {
    raw = {};
  }
  const formulas = (raw.formulas as Record<string, string>) || {};
  const formulaEntry = Object.entries(formulas).find(([k]) => /^K/i.test(k));

  const discVal = dec(pay.descuento || '0');
  const approxDaysBase30 =
    baseVal > 0 && discVal > 0 ? (discVal / (baseVal / 30)).toFixed(2) : null;
  const approxDaysWorking26 =
    baseVal > 0 && discVal > 0 ? (discVal / (baseVal / 26)).toFixed(2) : null;
  const approxHoursBase30 =
    baseVal > 0 && discVal > 0 ? (discVal / (baseVal / 30 / 8)).toFixed(2) : null;

  return {
    missedDays,
    shortDays,
    discountAdjustments,
    profileNote: prof?.observaciones || '',
    excelFormulaDescuento: formulaEntry ? `${formulaEntry[0]}: ${formulaEntry[1]}` : '',
    approxDaysBase30,
    approxDaysWorking26,
    approxHoursBase30,
    totalExplainedSoles: dec(moneyStr(totalExplained)),
  };
}

export function applyLiquidation(
  db: AppDatabase,
  payId: string,
  rule: LiquidationRuleInput
): LiquidationDetail {
  const detail = previewLiquidation(db, payId, rule);
  if (detail.pendientes > 0) {
    throw new Error('Hay asistencia pendiente de revisión');
  }
  const v = detail.resultado;
  if (dec(v.pago) < 0) throw new Error('El pago resulta negativo; revisa descuentos y ajustes antes de confirmar.');
  const extrasTotal =
    dec(v.extra) +
    detail.ajustes
      .filter((a) => a.tipo === 'Horas extra' || a.tipo === 'Feriado (sin descanso sustitutorio)')
      .reduce((acc, a) => acc + dec(a.importe), 0);

  db.relations = db.relations.filter((rel) => rel.destino !== payId);
  if (detail.relacion) {
    db.relations.push({
      destino: payId,
      origen: detail.relacion.origen,
      total: detail.relacion.total,
    });
  }

  const pay = db.pays.find((p) => p.id === payId);
  if (!pay) throw new Error('Vínculo no disponible');

  pay.descuento = moneyStr(dec(v.descuento) + dec(v.otros));
  pay.extra = moneyStr(extrasTotal);
  pay.monto = v.pago;
  pay.regla = JSON.stringify(detail);
  const { trabajados: _t, origen: _o, total_acordado: _ta, ...cleanRule } = rule;
  pay.condicion = JSON.stringify(cleanRule);
  pay.importe_validado = 1;

  db.calculations.push({
    id: uid(),
    pago: payId,
    fecha: nowUtcString(),
    detalle: JSON.stringify(detail),
  });
  invalidateDependentRelations(db, payId);
  addAudit(db, 'Liquidación aprobada', payId);
  return detail;
}

export function getPaymentReceipt(pay: PayLink): PaymentReceipt | null {
  try {
    const parsed = JSON.parse(pay.datos || '{}') as { comprobante?: PaymentReceipt };
    if (parsed?.comprobante?.dataUrl) return parsed.comprobante;
  } catch {
    // Ignore malformed JSON
  }
  return null;
}

export function attachPaymentReceipt(
  db: AppDatabase,
  payId: string,
  receipt: PaymentReceipt | null
): void {
  const pay = db.pays.find((x) => x.id === payId && !x.eliminado);
  if (!pay) throw new Error('Vínculo no disponible');
  getActivePeriod(db, pay.periodo);
  let dataObj: Record<string, unknown> = {};
  try {
    dataObj = JSON.parse(pay.datos || '{}');
  } catch {
    dataObj = {};
  }
  if (receipt) {
    dataObj.comprobante = receipt;
  } else {
    delete dataObj.comprobante;
  }
  pay.datos = JSON.stringify(dataObj);
  addAudit(db, receipt ? 'Comprobante de pago adjuntado' : 'Comprobante de pago retirado', pay.id);
}

export function invalidateDependentRelations(db: AppDatabase, originPayId: string): void {
  const dependents = db.relations.filter((r) => r.origen === originPayId).map((r) => r.destino);
  for (const destId of dependents) {
    const p = db.pays.find((x) => x.id === destId);
    if (p) {
      if ((p.estado || '').toUpperCase() === 'PAGADO' && !p.eliminado) {
        throw new Error('Reabrir primero el pago combinado dependiente');
      }
      p.importe_validado = 0;
    }
  }
}

export type TrashTable = 'pagos' | 'asistencia' | 'ajustes' | 'documentos' | 'periodos';

export function deleteOrRestoreItem(
  db: AppDatabase,
  table: TrashTable,
  id: string,
  restore = false
): void {
  const findRow = () => {
    if (table === 'periodos') return db.periods.find((x) => String(x.id) === String(id));
    if (table === 'pagos') return db.pays.find((x) => x.id === id);
    if (table === 'asistencia') return db.attendance.find((x) => x.id === id);
    if (table === 'ajustes') return db.adjustments.find((x) => x.id === id);
    if (table === 'documentos') return db.documents.find((x) => x.id === id);
    return undefined;
  };
  const r = findRow();
  if (!r) throw new Error('Elemento no disponible');

  if (table === 'periodos') {
    const p = r as Period;
    if (p.cerrado && !restore) throw new Error('Reabrir periodo primero');
    p.eliminado = restore ? 0 : 1;
  } else if (table === 'pagos') {
    const p = r as PayLink;
    getActivePeriod(db, p.periodo);
    if (!restore) {
      const hasPaidDep = db.relations.some(
        (rel) =>
          rel.origen === p.id &&
          db.pays.some((d) => d.id === rel.destino && !d.eliminado && (d.estado || '').toUpperCase() === 'PAGADO')
      );
      if (hasPaidDep) throw new Error('Reabrir primero el pago combinado dependiente');
    }
    p.eliminado = restore ? 0 : 1;
  } else if (table === 'documentos') {
    const d = r as (typeof db.documents)[number];
    if (d.pago) getWritablePay(db, d.pago);
    else if (d.periodo) getActivePeriod(db, d.periodo);
    d.eliminado = restore ? 0 : 1;
  } else {
    const row = r as AttendanceRecord | (typeof db.adjustments)[number];
    if (row.pago) {
      getWritablePay(db, row.pago);
      const pay = db.pays.find((x) => x.id === row.pago);
      if (pay) pay.importe_validado = 0;
    }
    row.eliminado = restore ? 0 : 1;
  }

  addAudit(db, restore ? 'Recuperar' : 'Papelera', `${table}:${id}`);
}

export function purgeItem(db: AppDatabase, table: TrashTable, id: string): void {
  if (table === 'periodos') {
    const p = db.periods.find((x) => String(x.id) === String(id));
    if (!p) throw new Error('Periodo no encontrado');
    if (p.cerrado && !p.eliminado) throw new Error('Reabrir periodo primero');
    const periodPays = db.pays.filter((x) => x.periodo === p.id).map((x) => x.id);
    const paySet = new Set(periodPays);
    db.attendance = db.attendance.filter((a) => !paySet.has(a.pago));
    db.justifications = db.justifications.filter((j) => !paySet.has(j.pago));
    db.adjustments = db.adjustments.filter((a) => !paySet.has(a.pago));
    db.calculations = db.calculations.filter((c) => !paySet.has(c.pago));
    db.relations = db.relations.filter((r) => !paySet.has(r.origen) && !paySet.has(r.destino));
    db.documents = db.documents.filter((d) => d.periodo !== p.id && (!d.pago || !paySet.has(d.pago)));
    db.events = db.events.filter((e) => e.periodo !== p.id);
    db.pays = db.pays.filter((x) => x.periodo !== p.id);
    db.periods = db.periods.filter((x) => x.id !== p.id);
  } else if (table === 'pagos') {
    const p = db.pays.find((x) => x.id === id);
    if (!p) throw new Error('Vínculo no encontrado');
    const period = db.periods.find((x) => x.id === p.periodo);
    if (period?.cerrado) throw new Error('Periodo cerrado');
    db.attendance = db.attendance.filter((a) => a.pago !== id);
    db.justifications = db.justifications.filter((j) => j.pago !== id);
    db.adjustments = db.adjustments.filter((a) => a.pago !== id);
    db.calculations = db.calculations.filter((c) => c.pago !== id);
    db.relations = db.relations.filter((r) => r.origen !== id && r.destino !== id);
    db.documents.forEach((d) => {
      if (d.pago === id) d.pago = null;
    });
    db.pays = db.pays.filter((x) => x.id !== id);
  } else if (table === 'asistencia') {
    db.attendance = db.attendance.filter((a) => a.id !== id);
  } else if (table === 'ajustes') {
    db.adjustments = db.adjustments.filter((a) => a.id !== id);
  } else if (table === 'documentos') {
    db.documents = db.documents.filter((d) => d.id !== id);
  }
  addAudit(db, 'Eliminar definitivo', `${table}:${id}`);
}

export function deleteYearFolder(db: AppDatabase, targetYear: number): number {
  const yearPeriods = db.periods.filter((p) => p.anio === targetYear);
  if (yearPeriods.some((p) => !p.eliminado && p.cerrado)) {
    throw new Error(`Reabre primero los periodos cerrados de ${targetYear} antes de eliminar el año.`);
  }
  for (const p of yearPeriods) {
    purgeItem(db, 'periodos', String(p.id));
  }
  db.years = db.years.filter((y) => y !== targetYear);
  addAudit(db, 'Eliminar año', `${targetYear} (${yearPeriods.length} periodo(s))`);
  return yearPeriods.length;
}

export const AUTO_BACKUP_KEY = 'gpi_ercon_auto_backup_v1';

export function createPreImportBackup(
  db: AppDatabase,
  label: string
): { fileName: string; savedAt: string } {
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(
    now.getMinutes()
  ).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
  const safeLabel = label.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const fileName = `respaldo_antes_importar_${safeLabel}_${stamp}.json`;

  try {
    localStorage.setItem(
      AUTO_BACKUP_KEY,
      JSON.stringify({ savedAt: now.toISOString(), label, fileName, db })
    );
  } catch {
    throw new Error('No se pudo guardar el respaldo previo. Importación cancelada para proteger los datos.');
  }

  return { fileName, savedAt: now.toISOString() };
}

export function clearPeriodRecords(db: AppDatabase, periodId: number): number {
  const period = getActivePeriod(db, periodId);
  const periodPays = db.pays.filter((x) => x.periodo === period.id).map((x) => x.id);
  const paySet = new Set(periodPays);
  db.attendance = db.attendance.filter((a) => !paySet.has(a.pago));
  db.justifications = db.justifications.filter((j) => !paySet.has(j.pago));
  db.adjustments = db.adjustments.filter((a) => !paySet.has(a.pago));
  db.calculations = db.calculations.filter((c) => !paySet.has(c.pago));
  db.relations = db.relations.filter((r) => !paySet.has(r.origen) && !paySet.has(r.destino));
  db.documents = db.documents.filter((d) => d.periodo !== period.id && (!d.pago || !paySet.has(d.pago)));
  db.events = db.events.filter((e) => e.periodo !== period.id);
  db.pays = db.pays.filter((x) => x.periodo !== period.id);
  addAudit(
    db,
    'Reemplazar registros del periodo',
    `${period.mes} ${period.anio} (${periodPays.length} vínculos previos)`
  );
  return periodPays.length;
}

export function purgeAllTrash(db: AppDatabase): number {
  let count = 0;
  const trashedPeriods = db.periods.filter((p) => p.eliminado).map((p) => String(p.id));
  for (const id of trashedPeriods) {
    purgeItem(db, 'periodos', id);
    count++;
  }
  const trashedPays = db.pays.filter((p) => p.eliminado).map((p) => p.id);
  for (const id of trashedPays) {
    purgeItem(db, 'pagos', id);
    count++;
  }
  const attBefore = db.attendance.length;
  db.attendance = db.attendance.filter((a) => !a.eliminado);
  count += attBefore - db.attendance.length;

  const adjBefore = db.adjustments.length;
  db.adjustments = db.adjustments.filter((a) => !a.eliminado);
  count += adjBefore - db.adjustments.length;

  const docBefore = db.documents.length;
  db.documents = db.documents.filter((d) => !d.eliminado);
  count += docBefore - db.documents.length;

  addAudit(db, 'Vaciar papelera', `${count} registro(s) eliminados`);
  return count;
}

export function deletePerson(db: AppDatabase, personId: string): void {
  const activeLinks = db.pays.filter(
    (p) =>
      p.persona === personId &&
      !p.eliminado &&
      db.periods.some((q) => q.id === p.periodo && !q.eliminado)
  );
  if (activeLinks.length > 0) {
    throw new Error('Esta persona tiene vínculos activos en el mes. Retira primero sus vínculos en Sueldos o en la pestaña Vínculos.');
  }
  const trashedPayIds = db.pays.filter((p) => p.persona === personId).map((p) => p.id);
  for (const id of trashedPayIds) {
    purgeItem(db, 'pagos', id);
  }
  db.profiles = db.profiles.filter((f) => f.persona !== personId);
  db.people = db.people.filter((p) => p.id !== personId);
  addAudit(db, 'Eliminar persona', personId);
}

export interface MonthOverview {
  period: Period | null;
  company: string;
  links: number;
  total: number;
  paid: number;
  pending: number;
  discounts: number;
  extras: number;
  missing: string[];
  invalid: string[];
  calculated: string[];
  toCalculate: string[];
  unpaid: string[];
  readyToPay: string[];
  paidCount: number;
  attendanceCount: number;
  attendancePending: string[];
  documentsCount: number;
  documentsPending: string[];
  globalDocumentsPending: number;
  groups: { company: string; project: string; count: number; total: number }[];
  closed: boolean;
}

export function computeMonthOverview(
  db: AppDatabase,
  periodId: number | null,
  company = 'Todas'
): MonthOverview {
  const period = db.periods.find((p) => p.id === periodId && !p.eliminado) || null;
  if (!period) {
    return {
      period: null,
      company,
      links: 0,
      total: 0,
      paid: 0,
      pending: 0,
      discounts: 0,
      extras: 0,
      missing: [],
      invalid: [],
      calculated: [],
      toCalculate: [],
      unpaid: [],
      readyToPay: [],
      paidCount: 0,
      attendanceCount: 0,
      attendancePending: [],
      documentsCount: 0,
      documentsPending: [],
      globalDocumentsPending: 0,
      groups: [],
      closed: false,
    };
  }

  const rows = db.pays.filter(
    (p) => p.periodo === periodId && !p.eliminado && (company === 'Todas' || p.empresa === company)
  );
  const payIds = new Set(rows.map((r) => r.id));
  const attendance = db.attendance.filter((a) => !a.eliminado && payIds.has(a.pago));
  const documents = db.documents.filter(
    (d) =>
      !d.eliminado &&
      (d.periodo === periodId || (d.periodo === null && d.pago === null)) &&
      (d.pago === null || payIds.has(d.pago))
  );

  const groupMap = new Map<string, { company: string; project: string; count: number; total: number }>();
  for (const r of rows) {
    const comp = r.empresa || 'Sin empresa';
    const proj = r.proyecto || 'Sin proyecto';
    const key = `${comp}\0${proj}`;
    const existing = groupMap.get(key) || { company: comp, project: proj, count: 0, total: 0 };
    existing.count += 1;
    existing.total += dec(r.monto);
    groupMap.set(key, existing);
  }
  const groups = Array.from(groupMap.values()).sort((a, b) =>
    `${a.company}|${a.project}`.localeCompare(`${b.company}|${b.project}`)
  );

  const hasAmount = (r: PayLink) => r.monto !== '' && r.monto !== null && r.monto !== undefined;
  const isPaid = (r: PayLink) => (r.estado || '').toUpperCase() === 'PAGADO';

  const missing = rows.filter((r) => !hasAmount(r)).map((r) => r.id);
  const invalid = rows.filter((r) => !r.importe_validado || !hasAmount(r)).map((r) => r.id);
  const invalidSet = new Set(invalid);
  const unpaid = rows.filter((r) => !isPaid(r)).map((r) => r.id);
  const readyToPay = rows
    .filter((r) => !isPaid(r) && r.importe_validado && hasAmount(r))
    .map((r) => r.id);
  const calcSet = new Set(db.calculations.map((c) => c.pago));

  return {
    period,
    company,
    links: rows.length,
    total: rows.reduce((s, r) => s + dec(r.monto), 0),
    paid: rows.filter(isPaid).reduce((s, r) => s + dec(r.monto), 0),
    pending: rows.filter((r) => !isPaid(r)).reduce((s, r) => s + dec(r.monto), 0),
    discounts: rows.reduce((s, r) => s + dec(r.descuento), 0),
    extras: rows.reduce((s, r) => s + dec(r.extra), 0),
    missing,
    invalid,
    calculated: rows.filter((r) => calcSet.has(r.id)).map((r) => r.id),
    toCalculate: rows.filter((r) => invalidSet.has(r.id) && !isPaid(r)).map((r) => r.id),
    unpaid,
    readyToPay,
    paidCount: rows.length - unpaid.length,
    attendanceCount: attendance.length,
    attendancePending: attendance
      .filter((a) => !a.aprobado || a.esperados === null || a.minutos === null)
      .map((a) => a.id),
    documentsCount: documents.length,
    documentsPending: documents.filter((d) => !d.confirmado).map((d) => d.id),
    globalDocumentsPending: documents.filter((d) => !d.confirmado && d.periodo === null).length,
    groups,
    closed: Boolean(period.cerrado),
  };
}

export type Tone = 'neutral' | 'success' | 'warning' | 'danger';

export function computeStages(data: MonthOverview): { state: string; tone: Tone }[] {
  if (!data.period) return Array(6).fill({ state: 'Sin mes', tone: 'neutral' as Tone });
  const loaded: { state: string; tone: Tone } = data.links
    ? { state: `${data.links} vínculos`, tone: 'success' }
    : { state: 'Sin vínculos', tone: 'warning' };
  const review: { state: string; tone: Tone } = data.attendancePending.length
    ? { state: `${data.attendancePending.length} por revisar`, tone: 'warning' }
    : data.attendanceCount
      ? { state: 'Registrada y revisada', tone: 'success' }
      : { state: 'Sin registros', tone: 'neutral' };
  const calculation: { state: string; tone: Tone } = !data.links
    ? { state: 'Sin vínculos', tone: 'neutral' }
    : data.invalid.length
      ? { state: `${data.calculated.length} con cálculo`, tone: 'warning' }
      : data.calculated.length === data.links
        ? { state: 'Cálculos registrados', tone: 'success' }
        : { state: 'Importes confirmados', tone: 'neutral' };
  const validate: { state: string; tone: Tone } = data.invalid.length
    ? { state: `${data.invalid.length} por validar`, tone: 'warning' }
    : data.links
      ? { state: 'Validados', tone: 'success' }
      : { state: 'Sin vínculos', tone: 'neutral' };
  const pay: { state: string; tone: Tone } = data.unpaid.length
    ? { state: `${data.unpaid.length} por pagar`, tone: 'warning' }
    : data.links
      ? { state: 'Marcados pagados', tone: 'success' }
      : { state: 'Sin vínculos', tone: 'neutral' };
  const close: { state: string; tone: Tone } = data.closed
    ? { state: 'Cerrado', tone: 'success' }
    : { state: 'Abierto', tone: 'warning' };
  return [loaded, review, calculation, validate, pay, close];
}

export function computePaymentActions(rows: PayLink[], opened: boolean, periodId: number | null) {
  const single = rows.length === 1;
  const current = rows.length > 0 && opened && rows.every((r) => r.periodo === periodId);
  const unpaid = current && rows.every((r) => (r.estado || '').toUpperCase() !== 'PAGADO');
  const editable = single && unpaid;
  const hasAmount = single && rows[0].monto !== '' && rows[0].monto !== null;
  return {
    Ficha: single,
    'Detalle de cálculo': single,
    Revisar: single,
    Editar: editable,
    Calcular: editable,
    'Pago combinado': editable,
    'Validar histórico': editable && hasAmount && !rows[0].importe_validado,
    'Marcar pagado':
      unpaid && rows.every((r) => Boolean(r.importe_validado) && r.monto !== '' && r.monto !== null),
    'Reabrir pago': single && current && (rows[0].estado || '').toUpperCase() === 'PAGADO',
    Papelera: current,
  };
}

export function nextPendingPayId(
  db: AppDatabase,
  orderedIds: string[],
  currentId: string,
  periodId: number
): string | null {
  const idx = orderedIds.indexOf(currentId);
  if (idx < 0) return null;
  const rotated = [...orderedIds.slice(idx + 1), ...orderedIds.slice(0, idx)];
  for (const id of rotated) {
    const r = db.pays.find((p) => p.id === id && p.periodo === periodId && !p.eliminado);
    const period = db.periods.find((q) => q.id === periodId && !q.eliminado);
    if (
      r &&
      period &&
      !period.cerrado &&
      (r.estado || '').toUpperCase() !== 'PAGADO' &&
      (!r.importe_validado || r.monto === '' || r.monto === null)
    ) {
      return id;
    }
  }
  return null;
}

export interface UpcomingBirthday {
  personId: string;
  fullName: string;
  nacimiento: string;
  daysLeft: number;
  dateLabel: string;
  monthIndex: number;
  dayOfMonth: number;
  turningAge: number | null;
}

export function getUpcomingBirthdays(
  db: AppDatabase,
  refDate: Date = new Date(),
  maxDays = 3
): UpcomingBirthday[] {
  const baseUtc = Date.UTC(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  const curYear = refDate.getFullYear();
  const out: UpcomingBirthday[] = [];

  for (const prof of db.profiles) {
    if (!prof.nacimiento) continue;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(prof.nacimiento.trim());
    if (!match) continue;
    const birthYear = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;

    const person = db.people.find((p) => p.id === prof.persona);
    if (!person) continue;

    const safeBdayUtc = (yr: number) => {
      const clampedDay = month === 2 && day === 29 && !((yr % 4 === 0 && yr % 100 !== 0) || yr % 400 === 0) ? 28 : day;
      return Date.UTC(yr, month - 1, clampedDay);
    };

    let targetYear = curYear;
    let targetUtc = safeBdayUtc(curYear);
    if (targetUtc < baseUtc) {
      targetYear = curYear + 1;
      targetUtc = safeBdayUtc(targetYear);
    }

    const daysLeft = Math.round((targetUtc - baseUtc) / 86400000);
    if (daysLeft >= 0 && daysLeft <= maxDays) {
      const mesName = MONTHS[month - 1] || String(month);
      out.push({
        personId: person.id,
        fullName: `${person.nombres} ${person.apellidos}`.trim(),
        nacimiento: prof.nacimiento,
        daysLeft,
        dateLabel: `${String(day).padStart(2, '0')} de ${mesName}`,
        monthIndex: month,
        dayOfMonth: day,
        turningAge: birthYear > 1900 && targetYear > birthYear ? targetYear - birthYear : null,
      });
    }
  }

  return out.sort((a, b) => a.daysLeft - b.daysLeft || a.fullName.localeCompare(b.fullName));
}

