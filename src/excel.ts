import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AppDatabase, AttendanceStatus, PayLink } from './types';
import { MONTHS } from './types';
import {
  addAudit,
  checkDateInPeriod,
  clearPeriodRecords,
  getActivePeriod,
  getWritablePay,
  saveAttendance,
  uid,
} from './services';
import { dec, extractTimeMarks, normalizeTimeStr } from './motor';

function norm(v: unknown): string {
  return String(v ?? '')
    .toLowerCase()
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function normLoose(v: unknown): string {
  return norm(v)
    .replace(/[.,;:/\\|_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripLeadingZeros(s: string): string {
  const trimmed = s.trim();
  if (/^\d+$/.test(trimmed)) return trimmed.replace(/^0+/, '') || '0';
  return trimmed;
}

function formatLocalDate(d: Date): string {
  const rounded = new Date(d.getTime() + 30000);
  const y = rounded.getFullYear();
  const m = String(rounded.getMonth() + 1).padStart(2, '0');
  const day = String(rounded.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const rounded = new Date(v.getTime() + 500);
    if (rounded.getFullYear() < 1910) {
      return normalizeTimeStr(v) || '';
    }
    return formatLocalDate(v);
  }
  return String(v).trim();
}

function validateCalendarDate(y: number, m: number, d: number): string | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function normalizeAttendanceDate(
  v: unknown,
  periodYear: number,
  periodMonth: number
): { date: string | null; embeddedTimes: string[] } {
  if (v === null || v === undefined || v === '') return { date: null, embeddedTimes: [] };

  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const rounded = new Date(v.getTime() + 500);
    if (rounded.getFullYear() < 1910) {
      const t = normalizeTimeStr(v);
      return { date: null, embeddedTimes: t ? [t] : [] };
    }
    const date = formatLocalDate(v);
    const hasTime = rounded.getHours() !== 0 || rounded.getMinutes() !== 0;
    const t = hasTime ? normalizeTimeStr(v) : null;
    return { date, embeddedTimes: t ? [t] : [] };
  }

  if (typeof v === 'number' && Number.isFinite(v)) {
    if (Number.isInteger(v) && v >= 1 && v <= 31) {
      return { date: validateCalendarDate(periodYear, periodMonth, v), embeddedTimes: [] };
    }
    if (v >= 20000 && v < 80000) {
      const parsed = XLSX.SSF.parse_date_code(v);
      if (parsed && parsed.y >= 1910) {
        const date = validateCalendarDate(parsed.y, parsed.m, parsed.d);
        const hasTime = parsed.H > 0 || parsed.M > 0 || parsed.S > 0;
        const t = hasTime ? normalizeTimeStr(v % 1) : null;
        return { date, embeddedTimes: t ? [t] : [] };
      }
    }
    if (v >= 0 && v < 1) {
      const t = normalizeTimeStr(v);
      return { date: null, embeddedTimes: t ? [t] : [] };
    }
    return { date: null, embeddedTimes: [] };
  }

  const raw = String(v).trim();
  if (!raw) return { date: null, embeddedTimes: [] };

  // Pure integer day e.g. "1".."31" or "Día 5" / "Dia 05"
  const dayOnlyMatch = /^(?:d[ií]a\s*)?([1-9]|[12]\d|3[01])$/i.exec(raw);
  if (dayOnlyMatch) {
    return {
      date: validateCalendarDate(periodYear, periodMonth, Number(dayOnlyMatch[1])),
      embeddedTimes: [],
    };
  }

  // Extract any embedded times (e.g. "2026-11-05 08:03:12")
  const embeddedTimes = extractTimeMarks(raw);

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = /(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(raw);
  if (isoMatch) {
    return {
      date: validateCalendarDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3])),
      embeddedTimes,
    };
  }

  // DD/MM/YYYY or DD-MM-YYYY (or 2-digit year DD/MM/YY)
  const dmyMatch = /(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/.exec(raw);
  if (dmyMatch) {
    let y = Number(dmyMatch[3]);
    if (y < 100) y += 2000;
    const d1 = Number(dmyMatch[1]);
    const m1 = Number(dmyMatch[2]);
    // Prefer DD/MM in Peru, fallback to MM/DD if month matches period or d1 > 12 invalid
    let date = validateCalendarDate(y, m1, d1);
    if (!date || (m1 !== periodMonth && d1 === periodMonth && m1 <= 31)) {
      const alt = validateCalendarDate(y, d1, m1);
      if (alt) date = alt;
    }
    return { date, embeddedTimes };
  }

  // DD/MM (without year -> assume periodYear)
  const dmMatch = /^(\d{1,2})[-/](\d{1,2})(?:\s|$)/.exec(raw);
  if (dmMatch) {
    const d1 = Number(dmMatch[1]);
    const m1 = Number(dmMatch[2]);
    const date =
      validateCalendarDate(periodYear, m1, d1) || validateCalendarDate(periodYear, d1, m1);
    return { date, embeddedTimes };
  }

  return { date: null, embeddedTimes };
}

export function isTemplateV3(workbook: XLSX.WorkBook): boolean {
  return workbook.SheetNames.includes('Periodo') && workbook.SheetNames.includes('Vinculos');
}

function isLikelyAttendanceSheetName(name: string): boolean {
  const n = norm(name);
  return /asistencia|marcacion|marcas|tareo|biometric|reloj|jornada|horario|registros|punch|check/.test(
    n
  );
}

export interface OriginalExcelInspection {
  kind: 'original';
  sheetName: string;
  headerTitle: string;
  rows: { rowNum: number; cells: (string | number | null)[]; formulas: Record<string, string> }[];
  attendanceSheets: string[];
}

export interface TemplateV3Inspection {
  kind: 'template';
  year: string;
  month: string;
  counts: Record<string, number>;
}

export interface AttendanceOnlyInspection {
  kind: 'attendance';
  sheetNames: string[];
  formatLabel: string;
  estimatedRows: number;
}

export type WorkbookInspection =
  | OriginalExcelInspection
  | TemplateV3Inspection
  | AttendanceOnlyInspection;

export interface ParsedAttendanceEntry {
  payId: string;
  workerLabel: string;
  date: string;
  marks: string[];
  breakMin: number;
  expected: number | null;
  status: AttendanceStatus;
  overnight: boolean;
  approved: boolean;
  manual: number | null;
  note: string;
}

export interface UnmatchedAttendanceWorker {
  rawKey: string;
  label: string;
  daysCount: number;
  sampleDates: string[];
}

export interface AttendanceParseResult {
  formatLabel: string;
  sheetNames: string[];
  entries: ParsedAttendanceEntry[];
  unmatchedWorkers: UnmatchedAttendanceWorker[];
  skippedRows: number;
  outOfPeriodDates: string[];
}

interface PayMatcher {
  byLink: Map<string, string>;
  byDni: Map<string, string>;
  byName: Map<string, string>;
  payList: { payId: string; label: string; tokens: string[] }[];
  resolve: (candidates: { link?: string; dni?: string; name?: string }, fallbackPayId?: string) => string | null;
}

function buildPayMatcher(db: AppDatabase, pid: number, manualWorkerMap: Record<string, string> = {}): PayMatcher {
  const pays = db.pays.filter((p) => p.periodo === pid && !p.eliminado);
  const byLink = new Map<string, string>();
  const byDni = new Map<string, string>();
  const byName = new Map<string, string>();
  const payList: { payId: string; label: string; tokens: string[] }[] = [];

  for (const p of pays) {
    if (p.vinculo) byLink.set(norm(p.vinculo), p.id);
    byLink.set(norm(p.id), p.id);

    const person = db.people.find((x) => x.id === p.persona);
    if (!person) continue;

    if (person.dni) {
      const cleanDni = norm(person.dni).replace(/\s+/g, '');
      if (!byDni.has(cleanDni)) byDni.set(cleanDni, p.id);
      const noZeroDni = stripLeadingZeros(cleanDni);
      if (!byDni.has(noZeroDni)) byDni.set(noZeroDni, p.id);
    }

    const full1 = normLoose(`${person.apellidos} ${person.nombres}`);
    const full2 = normLoose(`${person.nombres} ${person.apellidos}`);
    if (full1 && !byName.has(full1)) byName.set(full1, p.id);
    if (full2 && !byName.has(full2)) byName.set(full2, p.id);

    const tokens = Array.from(new Set(full1.split(' ').filter((t) => t.length >= 2)));
    payList.push({
      payId: p.id,
      label: `${person.apellidos} ${person.nombres}`,
      tokens,
    });
  }

  const resolve = (
    candidates: { link?: string; dni?: string; name?: string },
    fallbackPayId?: string
  ): string | null => {
    const rawKey = [candidates.link, candidates.dni, candidates.name]
      .filter(Boolean)
      .map((s) => String(s).trim())
      .join(' · ');
    if (rawKey && manualWorkerMap[rawKey]) return manualWorkerMap[rawKey];
    if (candidates.name && manualWorkerMap[candidates.name.trim()]) {
      return manualWorkerMap[candidates.name.trim()];
    }
    if (candidates.dni && manualWorkerMap[candidates.dni.trim()]) {
      return manualWorkerMap[candidates.dni.trim()];
    }

    if (candidates.link) {
      const hit = byLink.get(norm(candidates.link));
      if (hit) return hit;
    }

    if (candidates.dni) {
      const clean = norm(candidates.dni).replace(/\s+/g, '');
      const hit = byDni.get(clean) || byDni.get(stripLeadingZeros(clean));
      if (hit) return hit;
    }

    if (candidates.name) {
      const loose = normLoose(candidates.name);
      if (loose) {
        const direct = byName.get(loose);
        if (direct) return direct;

        // Check if string contains a DNI (e.g. "44821903 - Mendoza")
        const dniInName = /\b\d{7,9}\b/.exec(candidates.name);
        if (dniInName) {
          const hit = byDni.get(dniInName[0]) || byDni.get(stripLeadingZeros(dniInName[0]));
          if (hit) return hit;
        }

        // Token subset match: if all query tokens (min 2 tokens) uniquely match one worker
        const qTokens = Array.from(new Set(loose.split(' ').filter((t) => t.length >= 2)));
        if (qTokens.length >= 2) {
          const matchedPays = payList.filter((w) =>
            qTokens.every((qt) => w.tokens.includes(qt))
          );
          if (matchedPays.length === 1) return matchedPays[0].payId;

          // Reverse: all worker tokens inside query (e.g. query includes extra middle info)
          const reverseMatches = payList.filter(
            (w) => w.tokens.length >= 2 && w.tokens.every((wt) => qTokens.includes(wt))
          );
          if (reverseMatches.length === 1) return reverseMatches[0].payId;
        }
      }
    }

    if (fallbackPayId && !candidates.link && !candidates.dni && !candidates.name) {
      return fallbackPayId;
    }
    return null;
  };

  return { byLink, byDni, byName, payList, resolve };
}

function parseAttendanceCellToken(
  rawCell: unknown,
  defaultExpected: number
): {
  status: AttendanceStatus;
  marks: string[];
  manual: number | null;
  note: string;
} | null {
  if (rawCell === null || rawCell === undefined || rawCell === '') return null;

  const marks = extractTimeMarks(rawCell);
  if (marks.length > 0) {
    return { status: 'Marcado', marks, manual: null, note: '' };
  }

  if (typeof rawCell === 'number' && Number.isFinite(rawCell)) {
    if (rawCell === 0) {
      return { status: 'Inasistencia', marks: [], manual: 0, note: 'No asistió (0)' };
    }
    if (rawCell === 1) {
      return {
        status: 'Marcado',
        marks: [],
        manual: defaultExpected,
        note: 'Asistió (sin hora de reloj)',
      };
    }
    if (rawCell > 0 && rawCell <= 24) {
      const mins = Math.round(rawCell * 60);
      return {
        status: 'Marcado',
        marks: [],
        manual: mins,
        note: `${rawCell}h registradas (por revisar)`,
      };
    }
    return null;
  }

  const txt = cellText(rawCell);
  if (!txt) return null;
  const lower = norm(txt);

  if (
    /^(1|x|✓|✔|a|as|asist|asistio|si|vino|ok|p|presente|n|normal|l|lab|laborado|trab|trabajo|t|tar|tardanza)$/.test(
      lower
    )
  ) {
    return {
      status: 'Marcado',
      marks: [],
      manual: defaultExpected,
      note:
        lower === 't' || lower.startsWith('tar')
          ? 'Tardanza / asistió (por revisar)'
          : 'Asistió (sin hora de reloj)',
    };
  }

  if (
    /^(0|f|fa|fal|falt|falta|falto|no|i|in|inas|inasistencia|aus|ausente|nsp|fi|np|no vino|no asistio|no marco)$/.test(
      lower
    )
  ) {
    return {
      status: 'Inasistencia',
      marks: [],
      manual: 0,
      note: 'No asistió / falta',
    };
  }

  if (/^(d|dl|dso|des|desc|descanso|lib|libre|s\/l|fer|feriado)$/.test(lower)) {
    return {
      status: 'Descanso',
      marks: [],
      manual: defaultExpected,
      note: txt,
    };
  }

  if (
    /^(dm|descanso medico|vac|vacaciones|v|per|perm|permiso|lic|licencia|sub|subsidio|fj|justificado|justificacion)$/.test(
      lower
    )
  ) {
    return {
      status: 'Permiso',
      marks: [],
      manual: defaultExpected,
      note: txt,
    };
  }

  if (/^(c|campo|obra)$/.test(lower)) {
    return { status: 'Campo', marks: [], manual: defaultExpected, note: txt };
  }

  if (/^(viaje|comision)$/.test(lower)) {
    return { status: 'Viaje', marks: [], manual: defaultExpected, note: txt };
  }

  // Also check explicit numeric hour strings like "8h", "8.5h", "8", or "8.5"
  const hrsMatch = /^(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:h(?:rs?)?)?$/i.exec(lower);
  if (hrsMatch) {
    const hrs = Number(hrsMatch[1].replace(',', '.'));
    if (Number.isFinite(hrs) && hrs > 0 && hrs <= 24) {
      return {
        status: 'Marcado',
        marks: [],
        manual: Math.round(hrs * 60),
        note: `${hrs}h registradas (por revisar)`,
      };
    }
  }

  return null;
}

function parseDayHeaderCell(
  rawCell: unknown,
  colIdx: number
): { colIdx: number; day: number; dateStr?: string } | null {
  if (rawCell instanceof Date && !Number.isNaN(rawCell.getTime()) && rawCell.getFullYear() >= 1910) {
    const rounded = new Date(rawCell.getTime() + 500);
    return {
      colIdx,
      day: rounded.getDate(),
      dateStr: formatLocalDate(rawCell),
    };
  }

  const txt = cellText(rawCell);
  if (!txt) return null;
  const clean = norm(txt);

  // "1".."31", "01".."31", "Día 1", "D1"
  const numMatch = /^(?:(?:d[ií]a|d)\s*#?\s*)?0*([1-9]|[12]\d|3[01])$/i.exec(clean);
  if (numMatch) {
    return { colIdx, day: Number(numMatch[1]) };
  }

  // "L 01", "Lun 1", "Mié 05", "V-12"
  const wkMatch =
    /^(?:lun|lunes|mar|martes|mie|miercoles|jue|jueves|vie|viernes|sab|sabado|dom|domingo|[lmxjvsd])\s*[-./]?\s*0*([1-9]|[12]\d|3[01])$/i.exec(
      clean
    );
  if (wkMatch) {
    return { colIdx, day: Number(wkMatch[1]) };
  }

  // "01/11", "01-11", "01.11.2026", "01-nov", "Lun 01/11"
  const dmMatch =
    /^(?:(?:lun|lunes|mar|martes|mie|miercoles|jue|jueves|vie|viernes|sab|sabado|dom|domingo)\s*[-./]?\s*)?0*([1-9]|[12]\d|3[01])\s*[-/. ]\s*(?:ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic|\d{1,2})(?:\s*[-/. ]\s*\d{2,4})?$/i.exec(
      clean
    );
  if (dmMatch) {
    return { colIdx, day: Number(dmMatch[1]) };
  }

  // ISO date string "2026-11-01" or "2026/11/01"
  const isoMatch = /^(\d{4})[-/](\d{2})[-/](\d{2})$/.exec(clean);
  if (isoMatch) {
    return { colIdx, day: Number(isoMatch[3]), dateStr: `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}` };
  }

  return null;
}

function scanRowColumns(row: unknown[]) {
  const colMap: Record<string, number> = {};
  const markCols: number[] = [];
  const dayCols: { colIdx: number; day: number; dateStr?: string }[] = [];

  for (let c = 0; c < row.length; c++) {
    const rawCell = row[c];
    const h = normLoose(cellText(rawCell));
    if (!h) continue;

    if (/^(codigo vinculo|vinculo|cod vinculo)$/.test(h)) colMap.link = c;
    else if (
      /^(dni|documento|doc identidad|num doc|nro doc|cedula|id empleado|codigo|cod)$/.test(h) ||
      h === 'no' ||
      h === 'id'
    ) {
      if (colMap.dni === undefined) colMap.dni = c;
    } else if (
      /^(colaborador|operario|obrero|trabajador|empleado|persona|apellidos y nombres|nombres y apellidos|apellidos y nombre|nombre completo|datos del trabajador|nombre|apellidos|personal)$/.test(
        h
      )
    ) {
      if (colMap.name === undefined) colMap.name = c;
    } else if (colMap.lastName === undefined && /^(apellidos|apellido)$/.test(h)) {
      colMap.lastName = c;
    } else if (colMap.firstName === undefined && /^(nombres|nombre)$/.test(h)) {
      colMap.firstName = c;
    } else if (/^(fecha y hora|fecha hora|fechahora|timestamp|datetime|marca de tiempo)$/.test(h)) {
      colMap.datetime = c;
    } else if (/^(fecha|dia|date|jornada)$/.test(h)) {
      if (colMap.date === undefined) colMap.date = c;
    } else if (
      /^(marcaciones|marcas|horas|horarios|asistencia|asistio|vino|presencia|registros|timbradas|tareo)$/.test(
        h
      )
    ) {
      colMap.marks = c;
    } else if (
      /^(entrada|salida|ingreso|egreso|hora|marcacion|check in|check out|in|out)(\s*\d+)?$/.test(h) ||
      /^(hora\s*(de\s*)?(entrada|salida|ingreso|egreso|inicio|fin|almuerzo|refrigerio)(\s*\d+)?)$/.test(
        h
      )
    ) {
      markCols.push(c);
    } else if (/^(refrigerio|almuerzo|refrigerio min|colacion|break)$/.test(h)) {
      colMap.breakMin = c;
    } else if (/^(minutos esperados|esperados|meta|jornada esperada)$/.test(h)) {
      colMap.expected = c;
    } else if (/^(estado|condicion|situacion|tipo)$/.test(h)) {
      colMap.status = c;
    } else if (/^(minutos manuales|manual|minutos efectivos|efectivos)$/.test(h)) {
      colMap.manual = c;
    } else if (/^(cruza medianoche|nocturno)$/.test(h)) {
      colMap.overnight = c;
    } else if (/^(aprobado|validado|revisado)$/.test(h)) {
      colMap.approved = c;
    } else if (/^(nota|observacion|observaciones|detalle|comentario)$/.test(h)) {
      colMap.note = c;
    }

    const dayCol = parseDayHeaderCell(rawCell, c);
    if (dayCol) dayCols.push(dayCol);
  }

  return { colMap, markCols, dayCols };
}

function findSheetHeaderMatch(rows: unknown[][]): {
  headerRowIdx: number;
  colMap: Record<string, number>;
  markCols: number[];
  dayCols: { colIdx: number; day: number; dateStr?: string }[];
} | null {
  const maxScan = Math.min(rows.length, 60);
  for (let r = 0; r < maxScan; r++) {
    const primary = scanRowColumns(rows[r] || []);

    // Try single row first
    const checkMatch = (
      colMap: Record<string, number>,
      markCols: number[],
      dayCols: { colIdx: number; day: number; dateStr?: string }[]
    ) => {
      const hasWorkerCol =
        colMap.dni !== undefined ||
        colMap.name !== undefined ||
        colMap.link !== undefined ||
        colMap.lastName !== undefined;
      const hasDateAndValue =
        ((colMap.date !== undefined || colMap.datetime !== undefined) &&
          (colMap.marks !== undefined || colMap.status !== undefined || markCols.length > 0)) ||
        (colMap.datetime !== undefined && hasWorkerCol);
      const hasMatrix = dayCols.length >= 5 && hasWorkerCol;
      return hasDateAndValue || hasMatrix;
    };

    if (checkMatch(primary.colMap, primary.markCols, primary.dayCols)) {
      return {
        headerRowIdx: r,
        colMap: primary.colMap,
        markCols: primary.markCols,
        dayCols: primary.dayCols,
      };
    }

    // Try combined 2-row or 3-row merged header (e.g. row r has "Trabajador/DNI", row r+1 has weekdays or "1..31", row r+2 has "1..31")
    for (const offset of [1, 2]) {
      const target = r + offset < rows.length ? scanRowColumns(rows[r + offset] || []) : null;
      if (!target) continue;
      const mergedColMap = { ...target.colMap, ...primary.colMap };
      const mergedMarkCols = primary.markCols.length > 0 ? primary.markCols : target.markCols;
      const mergedDayCols = target.dayCols.length >= primary.dayCols.length ? target.dayCols : primary.dayCols;
      if (checkMatch(mergedColMap, mergedMarkCols, mergedDayCols)) {
        return {
          headerRowIdx: r + offset,
          colMap: mergedColMap,
          markCols: mergedMarkCols,
          dayCols: mergedDayCols,
        };
      }
    }
  }
  return null;
}

function parseZKTecoStackedSheet(
  rows: unknown[][],
  matcher: PayMatcher,
  periodYear: number,
  periodMonth: number,
  fallbackPayId?: string
): {
  entries: ParsedAttendanceEntry[];
  unmatched: Map<string, UnmatchedAttendanceWorker>;
} | null {
  const entries: ParsedAttendanceEntry[] = [];
  const unmatched = new Map<string, UnmatchedAttendanceWorker>();
  let foundBlocks = 0;

  for (let r = 0; r < rows.length; r++) {
    const rowText = (rows[r] || []).map(cellText).join(' ');
    // Detect patterns like "No : 104 Name : ALIAGA Dept : ..." or "ID: 123 Nombre: ..."
    const blockMatch =
      /(?:no|id|cod(?:igo)?|dni)\s*[:.]\s*([^\s|]+).*?(?:name|nombre|trabajador)\s*[:.]\s*(.+?)(?:\s+(?:dept|area|cargo|dpto)\s*[:.]|$)/i.exec(
        rowText
      );
    if (!blockMatch) continue;

    const rawId = blockMatch[1].trim();
    const rawName = blockMatch[2].trim();
    const payId = matcher.resolve({ dni: rawId, link: rawId, name: rawName }, fallbackPayId);

    // Search next 6 rows for day number row (has >= 5 numbers 1..31)
    let dayHeaderIdx = -1;
    const dayColList: { colIdx: number; day: number }[] = [];
    for (let k = r + 1; k < Math.min(rows.length, r + 8); k++) {
      const candidateRow = rows[k] || [];
      const foundDays: { colIdx: number; day: number }[] = [];
      candidateRow.forEach((cell, cIdx) => {
        const t = cellText(cell);
        if (/^([1-9]|[12]\d|3[01])$/.test(t)) {
          foundDays.push({ colIdx: cIdx, day: Number(t) });
        }
      });
      if (foundDays.length >= 5) {
        dayHeaderIdx = k;
        dayColList.push(...foundDays);
        break;
      }
    }

    if (dayHeaderIdx < 0) continue;
    foundBlocks++;

    // Gather marks from rows between r+1 and dayHeaderIdx (or below dayHeaderIdx if times sit under header)
    const timeRowsAbove = rows.slice(r + 1, dayHeaderIdx);
    const timeRowsBelow: unknown[][] = [];
    for (let k = dayHeaderIdx + 1; k < Math.min(rows.length, dayHeaderIdx + 10); k++) {
      const txt = (rows[k] || []).map(cellText).join(' ');
      if (/(?:no|id|dni)\s*[:.]/i.test(txt)) break;
      if (extractTimeMarks(txt).length > 0) {
        timeRowsBelow.push(rows[k] || []);
      } else if (timeRowsBelow.length > 0) {
        break;
      }
    }

    const scanRows =
      timeRowsAbove.some((tr) => tr.some((c) => extractTimeMarks(c).length > 0))
        ? timeRowsAbove
        : timeRowsBelow;

    for (const { colIdx, day } of dayColList) {
      const dateStr = validateCalendarDate(periodYear, periodMonth, day);
      if (!dateStr) continue;
      const marks: string[] = [];
      for (const tr of scanRows) {
        marks.push(...extractTimeMarks(tr[colIdx]));
      }
      if (marks.length === 0) continue;

      if (!payId) {
        const key = `${rawId} · ${rawName}`;
        const prev = unmatched.get(key) || { rawKey: key, label: key, daysCount: 0, sampleDates: [] };
        prev.daysCount++;
        if (prev.sampleDates.length < 3) prev.sampleDates.push(dateStr);
        unmatched.set(key, prev);
        continue;
      }

      entries.push({
        payId,
        workerLabel: rawName || rawId,
        date: dateStr,
        marks,
        breakMin: 0,
        expected: 480,
        status: 'Marcado',
        overnight: false,
        approved: false,
        manual: null,
        note: `Importado de bloque biométrico (${rawName || rawId})`,
      });
    }
  }

  return foundBlocks > 0 ? { entries, unmatched } : null;
}

export function parseAttendanceWorkbook(
  db: AppDatabase,
  buffer: ArrayBuffer,
  pid: number,
  options: {
    fallbackPayId?: string;
    defaultBreakMin?: number;
    defaultExpected?: number;
    autoApproveComplete?: boolean;
    manualWorkerMap?: Record<string, string>;
    onlyAttendanceSheets?: boolean;
    targetSheets?: string[];
  } = {}
): AttendanceParseResult {
  const period = getActivePeriod(db, pid);
  const periodMonth = MONTHS.indexOf(period.mes as (typeof MONTHS)[number]) + 1;
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true, cellFormula: true });

  const matcher = buildPayMatcher(db, pid, options.manualWorkerMap);
  const defaultBreak = options.defaultBreakMin ?? 0;
  const defaultExpected = options.defaultExpected ?? 480;
  const autoApprove = Boolean(options.autoApproveComplete);

  const candidateSheets =
    options.targetSheets && options.targetSheets.length > 0
      ? wb.SheetNames.filter((n) => options.targetSheets!.includes(n))
      : options.onlyAttendanceSheets
        ? wb.SheetNames.filter(isLikelyAttendanceSheetName)
        : wb.SheetNames;

  const aggregated = new Map<string, ParsedAttendanceEntry>();
  const unmatchedMap = new Map<string, UnmatchedAttendanceWorker>();
  const usedSheets: string[] = [];
  const formatLabels = new Set<string>();
  const outOfPeriodDates = new Set<string>();
  let skippedRows = 0;

  const upsertEntry = (entry: ParsedAttendanceEntry) => {
    const key = `${entry.payId}::${entry.date}`;
    const existing = aggregated.get(key);
    if (!existing) {
      aggregated.set(key, entry);
      return;
    }
    const mergedMarks = Array.from(new Set([...existing.marks, ...entry.marks])).sort();
    existing.marks = mergedMarks;
    if (existing.status === 'Pendiente' && entry.status !== 'Pendiente') existing.status = entry.status;
    if (entry.note && !existing.note.includes(entry.note)) {
      existing.note = [existing.note, entry.note].filter(Boolean).join(' · ');
    }
  };

  for (const sheetName of candidateSheets) {
    if (['Guia', 'Periodo', 'Personal', 'Vinculos', 'Justificaciones', 'Calendario', 'Liquidacion'].includes(sheetName)) {
      continue;
    }
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
    if (rows.length === 0) continue;

    // 1) Try stacked ZKTeco block layout first if applicable
    const zkteco = parseZKTecoStackedSheet(rows, matcher, period.anio, periodMonth, options.fallbackPayId);
    if (zkteco && (zkteco.entries.length > 0 || zkteco.unmatched.size > 0)) {
      usedSheets.push(sheetName);
      formatLabels.add('Reporte biométrico por bloques');
      for (const e of zkteco.entries) upsertEntry(e);
      zkteco.unmatched.forEach((v, k) => unmatchedMap.set(k, v));
      continue;
    }

    // 2) Try header-based table or horizontal day matrix
    const header = findSheetHeaderMatch(rows);
    if (!header) continue;

    usedSheets.push(sheetName);
    const { headerRowIdx, colMap, markCols, dayCols } = header;

    if (dayCols.length >= 5) {
      formatLabels.add('Matriz mensual de asistencias');
      for (let r = headerRowIdx + 1; r < rows.length; r++) {
        const row = rows[r] || [];
        if (!row.some((c) => cellText(c) !== '')) continue;

        const linkVal = colMap.link !== undefined ? cellText(row[colMap.link]) : '';
        const dniVal = colMap.dni !== undefined ? cellText(row[colMap.dni]) : '';
        const nameVal =
          colMap.name !== undefined
            ? cellText(row[colMap.name])
            : [
                colMap.lastName !== undefined ? cellText(row[colMap.lastName]) : '',
                colMap.firstName !== undefined ? cellText(row[colMap.firstName]) : '',
              ]
                .filter(Boolean)
                .join(' ');

        if (!linkVal && !dniVal && !nameVal) continue;
        if (/^(total|totales|subtotal|resumen|dia|dias|semana|leyenda|observaciones?)$/i.test(norm(nameVal || dniVal))) {
          continue;
        }
        const payId = matcher.resolve({ link: linkVal, dni: dniVal, name: nameVal }, options.fallbackPayId);

        let anyMarkOnRow = false;
        for (const dc of dayCols) {
          const dateStr = dc.dateStr || validateCalendarDate(period.anio, periodMonth, dc.day);
          if (!dateStr) continue;
          const [yStr, mStr] = dateStr.split('-');
          if (Number(yStr) !== period.anio || Number(mStr) !== periodMonth) {
            outOfPeriodDates.add(dateStr);
            continue;
          }

          const cellVal = row[dc.colIdx];
          const parsedCell = parseAttendanceCellToken(cellVal, defaultExpected);
          if (!parsedCell) continue;

          anyMarkOnRow = true;
          if (!payId) {
            const rawKey = [dniVal || linkVal, nameVal].filter(Boolean).join(' · ');
            const prev = unmatchedMap.get(rawKey) || {
              rawKey,
              label: rawKey || `Fila ${r + 1}`,
              daysCount: 0,
              sampleDates: [],
            };
            prev.daysCount++;
            if (prev.sampleDates.length < 3) prev.sampleDates.push(dateStr);
            unmatchedMap.set(rawKey, prev);
            continue;
          }

          const complete =
            parsedCell.marks.length === 2 ||
            parsedCell.marks.length === 4 ||
            parsedCell.manual !== null ||
            parsedCell.status === 'Inasistencia';

          upsertEntry({
            payId,
            workerLabel: nameVal || dniVal || linkVal,
            date: dateStr,
            marks: parsedCell.marks,
            breakMin: defaultBreak,
            expected: defaultExpected,
            status: parsedCell.status,
            overnight: false,
            approved: autoApprove && complete,
            manual: parsedCell.manual,
            note: parsedCell.note || `Importado desde ${sheetName}`,
          });
        }
        if (!anyMarkOnRow && payId === null) skippedRows++;
      }
      continue;
    }

    // Tabular day-rows or single-punch log
    const isPunchLog = colMap.datetime !== undefined || (colMap.marks === undefined && markCols.length === 1);
    formatLabels.add(isPunchLog ? 'Registro de marcaciones (reloj/CSV)' : 'Tabla de asistencias');

    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      if (!row.some((c) => cellText(c) !== '')) continue;

      const linkVal = colMap.link !== undefined ? cellText(row[colMap.link]) : '';
      const dniVal = colMap.dni !== undefined ? cellText(row[colMap.dni]) : '';
      const nameVal =
        colMap.name !== undefined
          ? cellText(row[colMap.name])
          : [
              colMap.lastName !== undefined ? cellText(row[colMap.lastName]) : '',
              colMap.firstName !== undefined ? cellText(row[colMap.firstName]) : '',
            ]
              .filter(Boolean)
              .join(' ');

      const dateRaw = colMap.datetime !== undefined ? row[colMap.datetime] : row[colMap.date];
      const { date: dateStr, embeddedTimes } = normalizeAttendanceDate(dateRaw, period.anio, periodMonth);
      if (!dateStr) {
        skippedRows++;
        continue;
      }

      // Verify date belongs to active period
      const [yStr, mStr] = dateStr.split('-');
      if (Number(yStr) !== period.anio || Number(mStr) !== periodMonth) {
        outOfPeriodDates.add(dateStr);
        skippedRows++;
        continue;
      }

      const rawMarks: string[] = [...embeddedTimes];
      if (colMap.marks !== undefined) {
        rawMarks.push(...extractTimeMarks(row[colMap.marks]));
      }
      for (const mc of markCols) {
        rawMarks.push(...extractTimeMarks(row[mc]));
      }

      const rawStatusCell = colMap.status !== undefined ? row[colMap.status] : '';
      const rawMarksCell = colMap.marks !== undefined ? row[colMap.marks] : '';
      const rawStatus = cellText(rawStatusCell);

      const tokenFromStatus = parseAttendanceCellToken(rawStatusCell, defaultExpected);
      const tokenFromMarks = rawMarks.length === 0 ? parseAttendanceCellToken(rawMarksCell, defaultExpected) : null;
      const inferredToken = tokenFromStatus || tokenFromMarks;

      const validStatuses: AttendanceStatus[] = [
        'Marcado',
        'Inasistencia',
        'Descanso',
        'Permiso',
        'Campo',
        'Viaje',
        'Pendiente',
      ];
      const matchedStatus: AttendanceStatus =
        validStatuses.find((st) => norm(st) === norm(rawStatus)) ||
        inferredToken?.status ||
        'Marcado';

      if (rawMarks.length === 0 && !inferredToken && matchedStatus === 'Marcado') {
        skippedRows++;
        continue;
      }

      const payId = matcher.resolve({ link: linkVal, dni: dniVal, name: nameVal }, options.fallbackPayId);
      if (!payId) {
        const rawKey = [dniVal || linkVal, nameVal].filter(Boolean).join(' · ') || `Fila ${r + 1}`;
        const prev = unmatchedMap.get(rawKey) || {
          rawKey,
          label: rawKey,
          daysCount: 0,
          sampleDates: [],
        };
        prev.daysCount++;
        if (prev.sampleDates.length < 3) prev.sampleDates.push(dateStr);
        unmatchedMap.set(rawKey, prev);
        continue;
      }

      const brkStr = colMap.breakMin !== undefined ? cellText(row[colMap.breakMin]) : '';
      const expStr = colMap.expected !== undefined ? cellText(row[colMap.expected]) : '';
      const manStr = colMap.manual !== undefined ? cellText(row[colMap.manual]) : '';
      const nightStr = colMap.overnight !== undefined ? cellText(row[colMap.overnight]) : '';
      const appStr = colMap.approved !== undefined ? cellText(row[colMap.approved]) : '';
      const noteVal =
        (colMap.note !== undefined ? cellText(row[colMap.note]) : '') ||
        inferredToken?.note ||
        '';

      const marks = matchedStatus === 'Inasistencia' ? [] : rawMarks;
      const expNum = expStr !== '' && Number.isFinite(Number(expStr)) ? Number(expStr) : defaultExpected;
      const manualNum =
        manStr !== '' && Number.isFinite(Number(manStr))
          ? Number(manStr)
          : marks.length === 0
            ? (inferredToken?.manual ?? null)
            : null;
      const overnight = norm(nightStr) === 'si' || norm(nightStr) === '1' || norm(nightStr) === 'true';
      const approvedFlag =
        norm(appStr) === 'si' ||
        norm(appStr) === 'aprobado' ||
        norm(appStr) === '1' ||
        (autoApprove &&
          (marks.length === 2 ||
            marks.length === 4 ||
            manualNum !== null ||
            matchedStatus === 'Inasistencia'));

      upsertEntry({
        payId,
        workerLabel: nameVal || dniVal || linkVal || 'Trabajador seleccionado',
        date: dateStr,
        marks,
        breakMin: brkStr !== '' && Number.isFinite(Number(brkStr)) ? Number(brkStr) : defaultBreak,
        expected: expNum,
        status: matchedStatus,
        overnight,
        approved: approvedFlag,
        manual: manualNum,
        note: noteVal,
      });
    }
  }

  return {
    formatLabel: Array.from(formatLabels).join(' + ') || 'Archivo de asistencias',
    sheetNames: usedSheets,
    entries: Array.from(aggregated.values()).sort((a, b) => a.date.localeCompare(b.date)),
    unmatchedWorkers: Array.from(unmatchedMap.values()),
    skippedRows,
    outOfPeriodDates: Array.from(outOfPeriodDates).slice(0, 5),
  };
}

export function applyParsedAttendance(
  db: AppDatabase,
  entries: ParsedAttendanceEntry[]
): { saved: number; errors: string[] } {
  let saved = 0;
  const errors: string[] = [];

  for (const e of entries) {
    try {
      saveAttendance(db, {
        payId: e.payId,
        date: e.date,
        marks: e.marks,
        breakMin: e.breakMin,
        expected: e.expected,
        status: e.status,
        approved: e.approved,
        overnight: e.overnight,
        manual: e.manual,
        note: e.note,
        replace: true,
      });
      saved++;
    } catch (err) {
      // If auto-approval failed (e.g. odd punch count or invalid overnight order), save as unapproved for user review
      try {
        saveAttendance(db, {
          payId: e.payId,
          date: e.date,
          marks: e.marks,
          breakMin: e.breakMin,
          expected: e.expected,
          status: e.marks.length > 0 ? 'Marcado' : e.status,
          approved: false,
          overnight: e.overnight,
          manual: e.manual,
          note: e.note || 'Revisar marcaciones importadas',
          replace: true,
        });
        saved++;
      } catch (innerErr) {
        errors.push(
          `${e.workerLabel} (${e.date}): ${innerErr instanceof Error ? innerErr.message : String(innerErr)}`
        );
      }
    }
  }

  addAudit(db, 'Importar asistencias', `${saved} jornada(s) registradas`);
  return { saved, errors };
}

export function inspectWorkbook(buffer: ArrayBuffer): WorkbookInspection {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true, cellFormula: true });
  if (isTemplateV3(wb)) {
    const pSheet = wb.Sheets['Periodo'];
    const pRows = XLSX.utils.sheet_to_json<(string | number)[]>(pSheet, { header: 1 });
    const periodRow = pRows[1] || [];
    const counts: Record<string, number> = {};
    for (const name of ['Personal', 'Vinculos', 'Asistencia', 'Justificaciones', 'Calendario']) {
      const s = wb.Sheets[name];
      if (!s) continue;
      const arr = XLSX.utils.sheet_to_json<unknown[]>(s, { header: 1 });
      counts[name] = arr.slice(1).filter((r) => r.some((c) => cellText(c) !== '')).length;
    }
    return {
      kind: 'template',
      year: cellText(periodRow[0]),
      month: cellText(periodRow[1]),
      counts,
    };
  }

  let sheetName = wb.SheetNames.includes('Noviembre') ? 'Noviembre' : '';
  if (!sheetName) {
    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name];
      const cell = ws['E6'];
      if (cell && norm(cell.v) === 'dni') {
        sheetName = name;
        break;
      }
    }
  }

  if (sheetName) {
    const ws = wb.Sheets[sheetName];
    const ref = ws['!ref'] || 'A1:S100';
    const range = XLSX.utils.decode_range(ref);
    const rows: OriginalExcelInspection['rows'] = [];
    for (let r = 6; r <= range.e.r; r++) {
      const c3 = ws[XLSX.utils.encode_cell({ r, c: 2 })]?.v;
      const c4 = ws[XLSX.utils.encode_cell({ r, c: 3 })]?.v;
      if (!c3 || !c4) continue;
      const cells: (string | number | null)[] = [];
      const formulas: Record<string, string> = {};
      for (let k = 0; k < 19; k++) {
        const addr = XLSX.utils.encode_cell({ r, c: k });
        const cell = ws[addr];
        cells.push(cell?.v !== undefined ? (cell.v as string | number) : null);
        if (cell?.f) formulas[addr] = '=' + cell.f;
      }
      rows.push({ rowNum: r + 1, cells, formulas });
    }
    const headerTitle = cellText(ws['A4']?.v || sheetName);
    const attendanceSheets: string[] = [];
    for (const n of wb.SheetNames) {
      const candidateWs = wb.Sheets[n];
      if (!candidateWs) continue;
      const arr = XLSX.utils.sheet_to_json<unknown[]>(candidateWs, { header: 1 });
      const header = findSheetHeaderMatch(arr);
      const hasZKTeco = arr.some((r) =>
        /(?:no|id|dni)\s*[:.].*(?:name|nombre|trabajador)\s*[:.]/i.test(r.map(cellText).join(' '))
      );
      // Include other attendance sheets automatically, or the main sheet itself only if it embeds >= 5 day columns
      if (n !== sheetName && (header || hasZKTeco || isLikelyAttendanceSheetName(n))) {
        attendanceSheets.push(n);
      } else if (n === sheetName && header && header.dayCols.length >= 5) {
        attendanceSheets.push(n);
      }
    }
    return { kind: 'original', sheetName, headerTitle, rows, attendanceSheets };
  }

  // Fallback: check if this Excel/CSV is an attendance workbook/sheet
  const attSheets: string[] = [];
  let estimatedRows = 0;
  let formatLabel = 'Reporte de asistencias';
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const arr = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
    const header = findSheetHeaderMatch(arr);
    const hasZKTeco = arr.some((r) =>
      /(?:no|id|dni)\s*[:.].*(?:name|nombre|trabajador)\s*[:.]/i.test(r.map(cellText).join(' '))
    );
    if (header || hasZKTeco || isLikelyAttendanceSheetName(name)) {
      attSheets.push(name);
      if (hasZKTeco) formatLabel = 'Reporte biométrico por bloques';
      else if (header && header.dayCols.length >= 5) formatLabel = 'Matriz mensual de asistencias';
      const nonEmpty = arr.slice(header ? header.headerRowIdx + 1 : 0).filter((r) => r.some((c) => cellText(c) !== '')).length;
      estimatedRows += nonEmpty;
    }
  }

  if (attSheets.length > 0 && estimatedRows > 0) {
    return { kind: 'attendance', sheetNames: attSheets, formatLabel, estimatedRows };
  }

  throw new Error(
    'No se encontró hoja de sueldos (Noviembre / E6="DNI"), Plantilla V3 ni tabla de asistencias reconocible.'
  );
}

export interface ImportWorkbookOptions {
  replaceExisting?: boolean;
  ignorePeriodMismatch?: boolean;
}

export function importWorkbook(
  db: AppDatabase,
  buffer: ArrayBuffer,
  pid: number,
  options: ImportWorkbookOptions = {}
): string {
  getActivePeriod(db, pid);
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true, cellFormula: true });
  if (isTemplateV3(wb)) {
    const counts = importTemplateV3(db, wb, pid, options);
    return Object.entries(counts)
      .map(([k, v]) => `${k}: ${v}`)
      .join(' · ');
  }

  const info = inspectWorkbook(buffer);
  if (info.kind === 'attendance') {
    const parsed = parseAttendanceWorkbook(db, buffer, pid);
    if (parsed.entries.length === 0) {
      const hint =
        parsed.unmatchedWorkers.length > 0
          ? `Se detectaron ${parsed.unmatchedWorkers.length} trabajador(es) que no coinciden con los vínculos de este mes. Impórtalos desde Asistencia para asignarlos.`
          : 'No se encontraron marcaciones válidas para este mes en el archivo.';
      throw new Error(hint);
    }
    const { saved } = applyParsedAttendance(db, parsed.entries);
    return `${saved} asistencia(s) importadas (${parsed.formatLabel}).`;
  }

  if (info.kind !== 'original') throw new Error('Formato inesperado');

  const hasExisting = db.pays.some((p) => p.periodo === pid && !p.eliminado);
  if (hasExisting) {
    if (options.replaceExisting) {
      clearPeriodRecords(db, pid);
    } else {
      throw new Error('Periodo con registros; importar en un periodo vacío');
    }
  }

  for (const { rowNum, cells, formulas } of info.rows) {
    const dni = cellText(cells[4]);
    const apellidos = cellText(cells[2]);
    const nombres = cellText(cells[3]);
    let person = db.people.find(
      (p) => dni && p.dni === dni && p.apellidos === apellidos && p.nombres === nombres
    );
    if (!person) {
      person = { id: uid(), dni, apellidos, nombres };
      db.people.push(person);
    }
    const id = uid();
    db.pays.push({
      id,
      periodo: pid,
      persona: person.id,
      empresa: cellText(cells[1]),
      regimen: cellText(cells[5]),
      cargo: cellText(cells[6]),
      proyecto: cellText(cells[7]),
      sueldo: cellText(cells[9]),
      descuento: cellText(cells[10]) || '0',
      extra: cellText(cells[11]) || '0',
      monto: cellText(cells[12]),
      estado: cellText(cells[13]) || 'Pendiente',
      datos: JSON.stringify({ fila: rowNum, original: cells, formulas }),
      regla: '',
      eliminado: 0,
      vinculo: id,
      condicion: '',
      estado_laboral: cellText(cells[18]),
      importe_validado: 0,
    });
  }

  let attMsg = '';
  if (info.attendanceSheets.length > 0) {
    const parsedAtt = parseAttendanceWorkbook(db, buffer, pid, {
      targetSheets: info.attendanceSheets,
    });
    if (parsedAtt.entries.length > 0) {
      const { saved } = applyParsedAttendance(db, parsedAtt.entries);
      if (saved > 0) attMsg = ` · ${saved} asistencia(s) leídas automáticamente`;
    }
  }

  addAudit(db, 'Importación', `${info.rows.length} registros; periodo ${pid}${attMsg}`);
  return `${info.rows.length} vínculos importados${attMsg}. Revisa documentos y reglas.`;
}

function importTemplateV3(
  db: AppDatabase,
  wb: XLSX.WorkBook,
  pid: number,
  options: ImportWorkbookOptions = {}
): Record<string, number> {
  const period = getActivePeriod(db, pid);
  const periodMonth = MONTHS.indexOf(period.mes as (typeof MONTHS)[number]) + 1;
  const pRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Periodo'], { header: 1 });
  const pVal = pRows[1] || [];
  if (
    !options.ignorePeriodMismatch &&
    (cellText(pVal[0]) !== String(period.anio) || cellText(pVal[1]) !== period.mes)
  ) {
    throw new Error('Año/mes de la plantilla no coincide con la carpeta seleccionada');
  }
  if (options.replaceExisting && db.pays.some((p) => p.periodo === pid && !p.eliminado)) {
    clearPeriodRecords(db, pid);
  }

  const readSheet = (name: string) => {
    const s = wb.Sheets[name];
    if (!s) throw new Error(`Falta hoja ${name}`);
    const all = XLSX.utils.sheet_to_json<unknown[]>(s, { header: 1 });
    return all.slice(1).filter((r) => r.some((x) => cellText(x) !== ''));
  };

  const counts: Record<string, number> = {
    Personal: 0,
    Vinculos: 0,
    Asistencia: 0,
    Justificaciones: 0,
    Calendario: 0,
  };

  const links: Record<string, string> = {};
  const personIdMap = new Map<string, string>();

  for (const row of readSheet('Personal')) {
    const [personId, last, first, dni, bday, note] = row.map(cellText);
    if (!personId || !last || !first) throw new Error('Código, apellidos y nombres obligatorios en Personal');
    let existing = db.people.find((p) => p.id === personId);
    if (!existing && dni) {
      existing = db.people.find((p) => p.dni === dni);
    }
    const targetPersonId = existing ? existing.id : personId;
    if (!existing) {
      db.people.push({ id: targetPersonId, dni, apellidos: last, nombres: first });
    }
    personIdMap.set(personId, targetPersonId);
    const profIdx = db.profiles.findIndex((f) => f.persona === targetPersonId);
    if (profIdx >= 0) {
      if (bday) db.profiles[profIdx].nacimiento = bday;
      if (note) db.profiles[profIdx].observaciones = note;
    } else {
      db.profiles.push({ persona: targetPersonId, nacimiento: bday || '', observaciones: note || '' });
    }
    counts.Personal++;
  }

  for (const row of readSheet('Vinculos')) {
    const [link, rawPersonId, company, regime, role, project, salary, status, ...bank] = row.map(cellText);
    const personId = personIdMap.get(rawPersonId) || rawPersonId;
    if (!link || !personId || !company || !regime) {
      throw new Error('Datos obligatorios faltantes en Vinculos');
    }
    if (salary && dec(salary) < 0) throw new Error('Sueldo negativo en Vinculos');
    const existing = db.pays.find((p) => p.vinculo === link && p.periodo === pid && !p.eliminado);
    const banco = {
      'Fecha de ingreso': bank[0] || '',
      BCP: bank[1] || '',
      Interbank: bank[2] || '',
      BBVA: bank[3] || '',
      CCI: bank[4] || '',
      Moneda: bank[5] || '',
    };
    if (existing) {
      getWritablePay(db, existing.id);
      existing.empresa = company;
      existing.regimen = regime;
      existing.cargo = role;
      existing.proyecto = project;
      if (salary) existing.sueldo = String(dec(salary));
      existing.estado_laboral = status;
      existing.importe_validado = 0;
      let oldData: Record<string, unknown> = {};
      try {
        oldData = JSON.parse(existing.datos || '{}');
      } catch {
        oldData = {};
      }
      oldData.banco = banco;
      existing.datos = JSON.stringify(oldData);
      links[link] = existing.id;
    } else {
      const id = uid();
      db.pays.push({
        id,
        periodo: pid,
        persona: personId,
        empresa: company,
        regimen: regime,
        cargo: role,
        proyecto: project,
        sueldo: salary ? String(dec(salary)) : '0',
        descuento: '0',
        extra: '0',
        monto: '',
        estado: 'Pendiente',
        datos: JSON.stringify({ banco }),
        regla: '',
        eliminado: 0,
        vinculo: link,
        condicion: '',
        estado_laboral: status || 'Activo',
        importe_validado: 0,
      });
      links[link] = id;
    }
    counts.Vinculos++;
  }

  const matcher = buildPayMatcher(db, pid);
  for (const row of readSheet('Asistencia')) {
    const rawLink = cellText(row[0]);
    const rawDay = row[1];
    const rawMarks = row[2];
    const brk = cellText(row[3]);
    const expected = cellText(row[4]);
    const status = cellText(row[5]);
    const manual = cellText(row[6]);
    const night = cellText(row[7]);
    const approve = cellText(row[8]);
    const note = cellText(row[9]);

    const payId =
      links[rawLink] || matcher.resolve({ link: rawLink, dni: rawLink, name: rawLink });
    if (!payId) continue;

    const { date: normalizedDay, embeddedTimes } = normalizeAttendanceDate(
      rawDay,
      period.anio,
      periodMonth
    );
    if (!normalizedDay) continue;

    const marksList = [...embeddedTimes, ...extractTimeMarks(rawMarks)];
    saveAttendance(db, {
      payId,
      date: normalizedDay,
      marks: marksList,
      breakMin: Number(brk || 0),
      expected: expected ? Number(expected) : null,
      status: (status || 'Marcado') as AttendanceStatus,
      approved: norm(approve) === 'si',
      overnight: norm(night) === 'si',
      manual: manual ? Number(manual) : null,
      note,
      replace: true,
    });
    counts.Asistencia++;
  }

  for (const row of readSheet('Justificaciones')) {
    const [link, rawDay, kind, reason, status] = row.map(cellText);
    const payId = links[link] || matcher.resolve({ link, dni: link, name: link });
    if (!payId) continue;
    const { date: day } = normalizeAttendanceDate(rawDay, period.anio, periodMonth);
    if (!day) continue;
    checkDateInPeriod(db, payId, day);
    if (!db.justifications.some((j) => j.pago === payId && j.fecha === day && j.tipo === kind && !j.eliminado)) {
      db.justifications.push({
        id: uid(),
        pago: payId,
        fecha: day,
        tipo: kind,
        motivo: reason,
        estado: (status as 'Pendiente' | 'Aprobada' | 'Rechazada') || 'Pendiente',
        eliminado: 0,
      });
    }
    counts.Justificaciones++;
  }

  for (const row of readSheet('Calendario')) {
    const [day, title, note] = row.map(cellText);
    if (!title) continue;
    if (!db.events.some((e) => e.periodo === pid && e.fecha === day && e.titulo === title && !e.eliminado)) {
      db.events.push({ id: uid(), periodo: pid, fecha: day, titulo: title, nota: note || '', eliminado: 0 });
    }
    counts.Calendario++;
  }

  addAudit(db, 'Importar plantilla V3', JSON.stringify(counts));
  return counts;
}

export function exportTableXlsx(filename: string, headers: string[], rows: (string | number)[][]) {
  const wb = XLSX.utils.book_new();
  const numericCols = new Set(['Sueldo', 'Descuento', 'Adicional', 'A pagar']);
  const data = [
    headers,
    ...rows.map((r) =>
      r.map((val, idx) => {
        if (numericCols.has(headers[idx]) && val !== '' && val !== null && val !== undefined) {
          const n = Number(String(val).replace(/,/g, ''));
          return Number.isFinite(n) ? n : val;
        }
        return val ?? '';
      })
    ),
  ];
  const ws = XLSX.utils.aoa_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, 'Datos');
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportTableCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportTablePdf(
  title: string,
  subtitle: string,
  headers: string[],
  rows: (string | number)[][],
  filename: string
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.setFontSize(14);
  doc.text(`GPI & ERCON | ${title}`, 32, 34);
  doc.setFontSize(10);
  doc.setTextColor(90);
  doc.text(subtitle, 32, 50);
  autoTable(doc, {
    startY: 62,
    head: [headers],
    body: rows.map((r) => r.map((v) => String(v ?? ''))),
    styles: { fontSize: 7.5, cellPadding: 4 },
    headStyles: { fillColor: [23, 50, 74], textColor: 255 },
    alternateRowStyles: { fillColor: [237, 243, 247] },
  });
  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

export function exportTemplateV3(db: AppDatabase, pid: number) {
  const period = db.periods.find((p) => p.id === pid && !p.eliminado);
  if (!period) throw new Error('Selecciona un mes');

  const wb = XLSX.utils.book_new();
  const guide = [
    ['PLANTILLA GPI & ERCON | V3'],
    ['Una plantilla por mes; selecciona el mismo periodo en el programa.'],
    ['Personal: un código único por persona. DNI y cuentas en formato texto.'],
    ['Vinculos: un código distinto por contrato. Usa el código de persona anterior.'],
    ['Asistencia: una fila por vínculo y fecha. Marcaciones: 08:00 13:00 14:00 18:00.'],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(guide), 'Guia');
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ['Año', 'Mes'],
      [period.anio, period.mes],
    ]),
    'Periodo'
  );

  const pays = db.pays.filter((p) => p.periodo === pid && !p.eliminado);
  const peopleRows: unknown[][] = [
    ['Código persona', 'Apellidos', 'Nombres', 'DNI', 'Fecha nacimiento', 'Observaciones'],
  ];
  const linkRows: unknown[][] = [
    [
      'Código vínculo',
      'Código persona',
      'Empresa',
      'Régimen',
      'Cargo',
      'Proyecto',
      'Sueldo',
      'Estado laboral',
      'Fecha ingreso',
      'BCP',
      'Interbank',
      'BBVA',
      'CCI',
      'Moneda',
    ],
  ];
  const liqRows: unknown[][] = [
    ['Código vínculo', 'Sueldo', 'Descuentos', 'Horas extras S/', 'Monto a pagar', 'Estado pago'],
  ];
  const attRows: unknown[][] = [
    [
      'Código vínculo',
      'Fecha',
      'Marcaciones',
      'Refrigerio min',
      'Minutos esperados',
      'Estado',
      'Minutos manuales',
      'Cruza medianoche',
      'Aprobado',
      'Nota',
    ],
  ];
  const justRows: unknown[][] = [['Código vínculo', 'Fecha', 'Tipo', 'Motivo', 'Estado']];

  const seenPeople = new Set<string>();
  for (const r of pays) {
    const person = db.people.find((x) => x.id === r.persona);
    const prof = db.profiles.find((x) => x.persona === r.persona);
    if (person && !seenPeople.has(person.id)) {
      seenPeople.add(person.id);
      peopleRows.push([
        person.id,
        person.apellidos,
        person.nombres,
        person.dni,
        prof?.nacimiento || '',
        prof?.observaciones || '',
      ]);
    }
    let raw: Record<string, any> = {};
    try {
      raw = JSON.parse(r.datos || '{}');
    } catch {
      raw = {};
    }
    const orig = raw.original || [];
    const bank = raw.banco || {};
    linkRows.push([
      r.vinculo || r.id,
      r.persona,
      r.empresa,
      r.regimen,
      r.cargo,
      r.proyecto,
      r.sueldo ? Number(dec(r.sueldo)) : null,
      r.estado_laboral,
      bank['Fecha de ingreso'] ?? orig[8] ?? '',
      bank['BCP'] ?? orig[14] ?? '',
      bank['Interbank'] ?? orig[15] ?? '',
      bank['BBVA'] ?? orig[16] ?? '',
      bank['CCI'] ?? '',
      bank['Moneda'] ?? orig[17] ?? '',
    ]);
    liqRows.push([
      r.vinculo || r.id,
      r.sueldo ? Number(dec(r.sueldo)) : null,
      r.descuento ? Number(dec(r.descuento)) : null,
      r.extra ? Number(dec(r.extra)) : null,
      r.monto ? Number(dec(r.monto)) : null,
      r.estado,
    ]);
    for (const a of db.attendance.filter((x) => x.pago === r.id && !x.eliminado)) {
      let marks: string[] = [];
      try {
        marks = JSON.parse(a.marcas || '[]');
      } catch {
        marks = [];
      }
      attRows.push([
        r.vinculo || r.id,
        a.fecha,
        marks.join(' '),
        a.refrigerio,
        a.esperados,
        a.estado,
        a.estado !== 'Marcado' ? a.minutos : null,
        a.nocturno ? 'si' : 'no',
        a.aprobado ? 'si' : 'no',
        a.nota,
      ]);
    }
    for (const j of db.justifications.filter((x) => x.pago === r.id && !x.eliminado)) {
      justRows.push([r.vinculo || r.id, j.fecha, j.tipo, j.motivo, j.estado]);
    }
  }

  const calRows: unknown[][] = [['Fecha', 'Evento', 'Nota']];
  for (const e of db.events.filter((x) => x.periodo === pid && !x.eliminado)) {
    calRows.push([e.fecha, e.titulo, e.nota]);
  }

  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(peopleRows), 'Personal');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linkRows), 'Vinculos');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(attRows), 'Asistencia');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(justRows), 'Justificaciones');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(calRows), 'Calendario');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(liqRows), 'Liquidacion');

  XLSX.writeFile(wb, `Plantilla_${period.anio}_${period.mes}.xlsx`);
}
