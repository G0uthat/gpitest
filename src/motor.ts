/**
 * Payroll calculations with HALF_UP rounding (not a complete decimal-arithmetic engine)
 * and attendance mark duration validation.
 */

export function roundHalfUp2(val: number): number {
  // High-precision rounding to 2 decimals using string scaling to avoid float drift
  const sign = val < 0 ? -1 : 1;
  const abs = Math.abs(val);
  const [mantissa, exponent = '0'] = String(abs).split('e');
  const scaled = Number(`${Math.round(Number(`${mantissa}e${Number(exponent) + 2}`))}e-2`);
  return sign * scaled;
}

export function dec(x: unknown): number {
  if (x === '' || x === null || x === undefined) return 0;
  let text = String(x).trim();
  if (text.includes(',') && text.includes('.')) {
    text = text.lastIndexOf(',') > text.lastIndexOf('.') ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if (text.includes(',')) {
    // A single comma with one or two decimal digits is decimal; standard thousands groups are retained.
    if (/^[+-]?[1-9]\d{0,2}(,\d{3})+$/.test(text)) text = text.replace(/,/g, '');
    else text = text.replace(',', '.');
  }
  const n = typeof x === 'number' ? x : Number(text);
  if (!Number.isFinite(n)) {
    throw new Error('Número no finito');
  }
  return n;
}

export function moneyStr(x: unknown): string {
  return roundHalfUp2(dec(x)).toFixed(2);
}

export function formatMoney(x: unknown): string {
  if (x === '' || x === null || x === undefined) return 'Sin dato';
  try {
    const val = roundHalfUp2(dec(x));
    return `S/ ${val.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  } catch {
    return 'Sin dato';
  }
}

export interface CalcularParams {
  base: string | number;
  dias: string | number;
  jornada: string | number;
  faltas?: string | number;
  extras?: string | number;
  tarifa?: string | number | null;
  factor?: string | number;
  otros?: string | number;
  trabajados?: string | number | null;
  adicionales?: string | number;
}

export function calcular({
  base,
  dias,
  jornada,
  faltas = 0,
  extras = 0,
  tarifa = null,
  factor = 1,
  otros = 0,
  trabajados = null,
  adicionales = 0,
}: CalcularParams) {
  const b = dec(base);
  const d = dec(dias);
  const j = dec(jornada);
  const f = dec(faltas);
  const e = dec(extras);
  const k = dec(factor);
  const o = dec(otros);
  const a = dec(adicionales);

  if (d <= 0 || j <= 0 || Math.min(b, f, e, k, o, a) < 0) {
    throw new Error('Valores o divisores inválidos');
  }
  if (trabajados !== null && trabajados !== '' && trabajados !== undefined) {
    const t = dec(trabajados);
    if (t < 0 || t > d) {
      throw new Error('Días trabajados inválidos');
    }
  }
  const rate = b / d / j;
  const te = tarifa === null || tarifa === '' || tarifa === undefined ? rate : dec(tarifa);
  if (te < 0) {
    throw new Error('Tarifa negativa');
  }
  const sueldo = roundHalfUp2(
    trabajados === null || trabajados === '' || trabajados === undefined
      ? b
      : (b / d) * dec(trabajados)
  );
  const descuento = roundHalfUp2(rate * f);
  const adicional = roundHalfUp2(e * te * k);
  const otrosRounded = roundHalfUp2(o);
  const adicionalesRounded = roundHalfUp2(a);
  const pago = roundHalfUp2(sueldo - descuento + adicional - otrosRounded + adicionalesRounded);

  return {
    base: sueldo.toFixed(2),
    tarifa: rate.toFixed(4).replace(/\.?0+$/, (m) => (m.includes('.') ? '' : m)) || '0',
    tarifa_extra: (te * k).toFixed(4).replace(/\.?0+$/, (m) => (m.includes('.') ? '' : m)) || '0',
    descuento: descuento.toFixed(2),
    extra: adicional.toFixed(2),
    otros: otrosRounded.toFixed(2),
    adicionales: adicionalesRounded.toFixed(2),
    pago: pago.toFixed(2),
  };
}

export function normalizeTimeStr(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const rounded = new Date(raw.getTime() + 500);
    const totalMin = (rounded.getHours() * 60 + rounded.getMinutes() + (rounded.getSeconds() >= 30 ? 1 : 0)) % 1440;
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    const frac = raw >= 1 ? raw % 1 : raw;
    const totalMin = Math.round(frac * 1440) % 1440;
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  const clean = String(raw).trim();
  if (!clean) return null;

  // Match HH:MM(:SS)? with optional AM/PM, or HHhMM
  const m = /^(\d{1,2})[:hH]([0-5]\d)(?::[0-5]\d)?\s*(a\.?\s*m\.?|p\.?\s*m\.?)?$/i.exec(clean);
  if (!m) return null;
  let hh = Number(m[1]);
  const mm = Number(m[2]);
  const ampm = (m[3] || '').replace(/[\s.]/g, '').toLowerCase();
  if (ampm === 'am' || ampm === 'pm') {
    if (hh < 1 || hh > 12) return null;
    if (ampm === 'am' && hh === 12) hh = 0;
    if (ampm === 'pm' && hh < 12) hh += 12;
  } else if (hh < 0 || hh > 23) {
    return null;
  }
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function extractTimeMarks(raw: unknown): string[] {
  if (raw === null || raw === undefined || raw === '') return [];
  if (raw instanceof Date) {
    const t = normalizeTimeStr(raw);
    return t ? [t] : [];
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw < 1) {
    const t = normalizeTimeStr(raw);
    return t ? [t] : [];
  }
  const text = String(raw);
  const pattern = /\b(\d{1,2}[:hH][0-5]\d(?::[0-5]\d)?(?:\s*(?:a\.?\s*m\.?|p\.?\s*m\.?))?)\b/gi;
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const normalized = normalizeTimeStr(match[1]);
    if (normalized) out.push(normalized);
  }
  return out;
}

export function minutos(h: string): number {
  const normTime = normalizeTimeStr(h);
  if (!normTime) {
    throw new Error(`Hora inválida "${h}". Usa formato HH:MM (ej. 08:00).`);
  }
  const [hh, mm] = normTime.split(':').map(Number);
  return hh * 60 + mm;
}

export function jornadaMin(
  marcas: string[],
  refrigerio: number | string = 0,
  nocturno = false
): number {
  if (marcas.length !== 2 && marcas.length !== 4) {
    throw new Error('Se requieren 2 o 4 marcaciones verificadas');
  }
  const xs = marcas.map((x) => minutos(x));
  let roll = 0;
  let prev = xs[0];
  const out = [prev];
  for (const x of xs.slice(1)) {
    if (x + roll <= prev) {
      if (!nocturno || roll > 0 || x + roll === prev) {
        throw new Error('Orden de horas inválido; verificar cambio de día');
      }
      roll = 1440;
    }
    prev = x + roll;
    out.push(prev);
  }
  if (out[out.length - 1] - out[0] >= 1440) {
    throw new Error('Jornada de 24 horas o más; revisar');
  }
  const r = Number(refrigerio || 0);
  if (!Number.isInteger(r) || r < 0 || (xs.length === 4 && r > 0)) {
    throw new Error(
      xs.length === 4 && r > 0
        ? 'No duplicar refrigerio en cuatro marcaciones'
        : 'Refrigerio inválido'
    );
  }
  let sum = 0;
  for (let i = 0; i < out.length; i += 2) sum += out[i + 1] - out[i];
  const n = sum - r;
  if (n < 0) {
    throw new Error('Refrigerio superior a jornada');
  }
  return n;
}

export function durationLabel(mins: number | null | undefined): string {
  if (mins === null || mins === undefined) return 'Sin dato';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h} h ${String(m).padStart(2, '0')} min`;
}

export function decimalHours(mins: number): number {
  return roundHalfUp2(mins / 60);
}

export interface MonthlyHoursOptions {
  refrigerioMin?: number; // Default: 60 (1h)
  umbralJornadaMin?: number; // Default: 360 (6h)
  corteMadrugadaMin?: number; // Default: 360 (06:00)
  nocturnoDays?: Set<number> | number[];
}

export interface DayHoursBreakdown {
  dia: number;
  marcasOriginales: string[];
  marcasAplicadas: string[];
  brutasMin: number;
  netasMin: number;
  brutasLabel: string;
  netasLabel: string;
  estado: 'OK' | 'REVISAR' | 'NOCTURNO' | 'ABSORBIDO_NOCTURNO' | 'ERROR';
  nota: string;
  nocturno: boolean;
  refrigerioAplicadoMin: number;
}

export interface MonthlyHoursSummary {
  dias: DayHoursBreakdown[];
  totalBrutasMin: number;
  totalNetasMin: number;
  totalBrutasLabel: string;
  totalNetasLabel: string;
  brutasDecimal: number;
  netasDecimal: number;
  diasConRegistro: number;
  diasPorRevisar: number;
  turnosNocturnos: number;
}

export function calcularHorasMensuales(
  diasInput: Record<string | number, string[]> | { dia: number; marcas: string[] }[],
  options: MonthlyHoursOptions = {}
): MonthlyHoursSummary {
  const refrigerioMin = Math.max(0, Math.round(options.refrigerioMin ?? 60));
  const umbralJornadaMin = Math.max(0, Math.round(options.umbralJornadaMin ?? 360));
  const corteMadrugadaMin = Math.max(0, Math.min(720, Math.round(options.corteMadrugadaMin ?? 360)));
  const nocturnoDaySet =
    options.nocturnoDays instanceof Set
      ? options.nocturnoDays
      : new Set(options.nocturnoDays || []);

  const dayMap = new Map<number, string[]>();
  const rawEntries: [number, string[]][] = Array.isArray(diasInput)
    ? diasInput.map((d) => [Number(d.dia), d.marcas || []])
    : Object.entries(diasInput).map(([k, v]) => [Number(k), v || []]);

  for (const [dayNum, rawMarks] of rawEntries) {
    if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 31) continue;
    const clean = rawMarks
      .map((m) => normalizeTimeStr(m))
      .filter((m): m is string => Boolean(m));
    if (clean.length > 0) {
      dayMap.set(dayNum, clean);
    }
  }

  const sortedDays = Array.from(dayMap.keys()).sort((a, b) => a - b);
  const consumedNextDays = new Map<number, number>(); // nextDay -> originDay
  const overnightPairs = new Map<number, { outMark: string; nextDay: number }>();

  for (const day of sortedDays) {
    if (consumedNextDays.has(day)) continue;
    const cur = dayMap.get(day) || [];
    const nextDay = day + 1;
    const next = dayMap.get(nextDay);
    if (cur.length === 1 && next && next.length === 1 && !consumedNextDays.has(nextDay)) {
      const nextMin = minutos(next[0]);
      const startMin = minutos(cur[0]);
      const duration = 1440 - startMin + nextMin;
      if (startMin >= 18 * 60 && nextMin <= corteMadrugadaMin && duration <= 12 * 60) {
        overnightPairs.set(day, { outMark: next[0], nextDay });
        consumedNextDays.set(nextDay, day);
      }
    }
  }

  const breakdown: DayHoursBreakdown[] = [];
  let totalBrutasMin = 0;
  let totalNetasMin = 0;
  let diasPorRevisar = 0;
  let turnosNocturnos = 0;

  for (const day of sortedDays) {
    const orig = dayMap.get(day) || [];

    if (consumedNextDays.has(day)) {
      const originDay = consumedNextDays.get(day)!;
      breakdown.push({
        dia: day,
        marcasOriginales: orig,
        marcasAplicadas: [],
        brutasMin: 0,
        netasMin: 0,
        brutasLabel: '0 h 00 min',
        netasLabel: '0 h 00 min',
        estado: 'ABSORBIDO_NOCTURNO',
        nota: `Salida de turno nocturno del día ${originDay}`,
        nocturno: false,
        refrigerioAplicadoMin: 0,
      });
      continue;
    }

    const pair = overnightPairs.get(day);
    if (pair) {
      const applied = [orig[0], pair.outMark];
      try {
        const brutasMin = jornadaMin(applied, 0, true);
        const applyBreak = brutasMin >= umbralJornadaMin ? refrigerioMin : 0;
        const netasMin = Math.max(0, brutasMin - applyBreak);
        totalBrutasMin += brutasMin;
        totalNetasMin += netasMin;
        turnosNocturnos++;
        breakdown.push({
          dia: day,
          marcasOriginales: orig,
          marcasAplicadas: applied,
          brutasMin,
          netasMin,
          brutasLabel: durationLabel(brutasMin),
          netasLabel: durationLabel(netasMin),
          estado: 'NOCTURNO',
          nota: `Turno nocturno (${orig[0]} día ${day} → ${pair.outMark} día ${pair.nextDay})`,
          nocturno: true,
          refrigerioAplicadoMin: applyBreak,
        });
      } catch (err) {
        diasPorRevisar++;
        breakdown.push({
          dia: day,
          marcasOriginales: orig,
          marcasAplicadas: applied,
          brutasMin: 0,
          netasMin: 0,
          brutasLabel: '0 h 00 min',
          netasLabel: '0 h 00 min',
          estado: 'ERROR',
          nota: err instanceof Error ? err.message : 'Turno nocturno inválido',
          nocturno: true,
          refrigerioAplicadoMin: 0,
        });
      }
      continue;
    }

    if (orig.length === 1 || orig.length === 3) {
      diasPorRevisar++;
      breakdown.push({
        dia: day,
        marcasOriginales: orig,
        marcasAplicadas: orig,
        brutasMin: 0,
        netasMin: 0,
        brutasLabel: '0 h 00 min',
        netasLabel: '0 h 00 min',
        estado: 'REVISAR',
        nota: `REVISAR (${orig.length} marcas, falta una marcación)`,
        nocturno: false,
        refrigerioAplicadoMin: 0,
      });
      continue;
    }

    if (orig.length === 2 || orig.length === 4) {
      try {
        const isNightRoll =
          nocturnoDaySet.has(day) ||
          (orig.length === 2 && minutos(orig[1]) < minutos(orig[0]) && minutos(orig[1]) <= corteMadrugadaMin && minutos(orig[0]) >= 18 * 60);
        const brutasMin = jornadaMin(orig, 0, isNightRoll);
        const deductLunch =
          orig.length === 2 && brutasMin >= umbralJornadaMin
            ? refrigerioMin
            : 0;
        const netasMin = Math.max(0, brutasMin - deductLunch);
        totalBrutasMin += brutasMin;
        totalNetasMin += netasMin;
        if (isNightRoll && minutos(orig[orig.length - 1]) < minutos(orig[0])) {
          turnosNocturnos++;
        }
        breakdown.push({
          dia: day,
          marcasOriginales: orig,
          marcasAplicadas: orig,
          brutasMin,
          netasMin,
          brutasLabel: durationLabel(brutasMin),
          netasLabel: durationLabel(netasMin),
          estado: isNightRoll && minutos(orig[orig.length - 1]) < minutos(orig[0]) ? 'NOCTURNO' : 'OK',
          nota: isNightRoll && minutos(orig[orig.length - 1]) < minutos(orig[0])
            ? `Turno nocturno (${orig[0]} → ${orig[orig.length - 1]})`
            : orig.length === 4
              ? 'Pausa descontada (4 marcas)'
              : deductLunch > 0
                  ? `2 marcas (−${deductLunch}m ref.)`
                  : '2 marcas',
          nocturno: isNightRoll && minutos(orig[orig.length - 1]) < minutos(orig[0]),
          refrigerioAplicadoMin: deductLunch,
        });
      } catch (err) {
        diasPorRevisar++;
        breakdown.push({
          dia: day,
          marcasOriginales: orig,
          marcasAplicadas: orig,
          brutasMin: 0,
          netasMin: 0,
          brutasLabel: '0 h 00 min',
          netasLabel: '0 h 00 min',
          estado: 'ERROR',
          nota: err instanceof Error ? err.message : 'Orden de horas inválido',
          nocturno: false,
          refrigerioAplicadoMin: 0,
        });
      }
      continue;
    }

    // >4 marks: mark REVISAR if odd, or pair sequentially if even
    if (orig.length % 2 === 0) {
      try {
        const xs = orig.map((x) => minutos(x));
        let sum = 0;
        for (let i = 0; i < xs.length; i += 2) {
          if (xs[i + 1] <= xs[i]) throw new Error('Orden de horas inválido');
          sum += xs[i + 1] - xs[i];
        }
        totalBrutasMin += sum;
        totalNetasMin += sum;
        breakdown.push({
          dia: day,
          marcasOriginales: orig,
          marcasAplicadas: orig,
          brutasMin: sum,
          netasMin: sum,
          brutasLabel: durationLabel(sum),
          netasLabel: durationLabel(sum),
          estado: 'OK',
          nota: `${orig.length} marcas`,
          nocturno: false,
          refrigerioAplicadoMin: 0,
        });
      } catch (err) {
        diasPorRevisar++;
        breakdown.push({
          dia: day,
          marcasOriginales: orig,
          marcasAplicadas: orig,
          brutasMin: 0,
          netasMin: 0,
          brutasLabel: '0 h 00 min',
          netasLabel: '0 h 00 min',
          estado: 'ERROR',
          nota: err instanceof Error ? err.message : 'Marcas inválidas',
          nocturno: false,
          refrigerioAplicadoMin: 0,
        });
      }
    } else {
      diasPorRevisar++;
      breakdown.push({
        dia: day,
        marcasOriginales: orig,
        marcasAplicadas: orig,
        brutasMin: 0,
        netasMin: 0,
        brutasLabel: '0 h 00 min',
        netasLabel: '0 h 00 min',
        estado: 'REVISAR',
        nota: `REVISAR (${orig.length} marcas impares)`,
        nocturno: false,
        refrigerioAplicadoMin: 0,
      });
    }
  }

  return {
    dias: breakdown,
    totalBrutasMin,
    totalNetasMin,
    totalBrutasLabel: durationLabel(totalBrutasMin),
    totalNetasLabel: durationLabel(totalNetasMin),
    brutasDecimal: decimalHours(totalBrutasMin),
    netasDecimal: decimalHours(totalNetasMin),
    diasConRegistro: breakdown.filter((d) => d.estado !== 'ABSORBIDO_NOCTURNO').length,
    diasPorRevisar,
    turnosNocturnos,
  };
}

