import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AppDatabase, AttendanceRecord, AttendanceStatus, BankDetails, PayLink } from './types';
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
import { calcularHorasMensuales, dec, decimalHours, durationLabel, extractTimeMarks, normalizeTimeStr } from './motor';
import { scanBiometricStripLocal } from './ocr';

function norm(v: unknown): string {
  return String(v ?? '')
    .toLowerCase()
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function normLoose(v: unknown): string {
  return norm(v)
    .replace(/[.,;:/\\|_()[\]-]+/g, ' ')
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

  // Strict DD/MM/YYYY or DD-MM-YYYY (fallback only if month > 12)
  const dmyMatch = /(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/.exec(raw);
  if (dmyMatch) {
    let y = Number(dmyMatch[3]);
    if (y < 100) y += 2000;
    const d1 = Number(dmyMatch[1]);
    const m1 = Number(dmyMatch[2]);
    const date = validateCalendarDate(y, m1, d1) || validateCalendarDate(y, d1, m1);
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

export interface ImportValidationIssue {
  sheet: string;
  rowNum: number;
  severity: 'error' | 'warning';
  field: string;
  message: string;
}

export interface OriginalExcelInspection {
  kind: 'original';
  sheetName: string;
  headerTitle: string;
  rows: { rowNum: number; cells: (string | number | null)[]; formulas: Record<string, string> }[];
  attendanceSheets: string[];
  workerNotesCount: number;
  swappedNameRows: number[];
  issues: ImportValidationIssue[];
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

export interface FlatExcelInspection {
  kind: 'flat';
  sheetNames: string[];
  year: string;
  month: string;
  counts: Record<string, number>;
  issues: ImportValidationIssue[];
}

export type WorkbookInspection =
  | OriginalExcelInspection
  | TemplateV3Inspection
  | AttendanceOnlyInspection
  | FlatExcelInspection;

export interface RosterCandidate {
  id: string;
  dni: string;
  apellidos: string;
  nombres: string;
  fullName: string;
  empresa: string;
  regimen: string;
  vinculo?: string;
}

export interface WorkerMatchSuggestion {
  payId: string;
  label: string;
  score: number;
  reason: string;
}

export interface DetectedScheduleEntry {
  date: string;
  marks: string[];
  breakMin: number;
  expected: number | null;
  status: AttendanceStatus;
  overnight: boolean;
  approved: boolean;
  manual: number | null;
  note: string;
  brutasMin: number;
  netasMin: number;
  calcStatus: 'OK' | 'NOCTURNO' | 'ABSORBIDO_NOCTURNO' | 'REVISAR' | 'ERROR' | 'INASISTENCIA' | 'OTRO';
  calcNote: string;
}

export interface DetectedScheduleGroup {
  groupKey: string;
  sheetName: string;
  rawLabel: string;
  rawDni: string;
  formatLabel: string;
  sourceKind?: 'cells' | 'image_ocr';
  previewImageUrl?: string;
  ocrDudas?: { dia: number; motivo: string }[];
  matchConfidence: 'exact' | 'suggested' | 'ambiguous' | 'none';
  assignedPayId: string;
  suggestions: WorkerMatchSuggestion[];
  entries: DetectedScheduleEntry[];
  outOfPeriodCount: number;
  ignored: boolean;
  summary: {
    totalDays: number;
    okDays: number;
    reviewDays: number;
    absentDays: number;
    restDays: number;
    overnightDays: number;
    netasMin: number;
    netasLabel: string;
  };
}

export interface WorkbookScheduleScanResult {
  roster: RosterCandidate[];
  groups: DetectedScheduleGroup[];
  scannedSheets: string[];
  scheduleSheets: string[];
  outOfPeriodDates: string[];
  ocrImagesScanned?: number;
  ocrErrors?: string[];
}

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

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      edits++;
      if (edits > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  if (i < a.length || j < b.length) edits++;
  return edits <= 1;
}

export function rankRosterMatches(
  query: { link?: string; dni?: string; name?: string; altName?: string },
  roster: RosterCandidate[]
): {
  confidence: 'exact' | 'suggested' | 'ambiguous' | 'none';
  bestPayId: string | null;
  suggestions: WorkerMatchSuggestion[];
} {
  if (roster.length === 0) {
    return { confidence: 'none', bestPayId: null, suggestions: [] };
  }

  const qLink = norm(query.link || '');
  const qDni = norm(query.dni || '').replace(/\s+/g, '');
  const qDniNoZero = qDni ? stripLeadingZeros(qDni) : '';
  const combinedQueries = Array.from(
    new Set(
      [query.name || '', query.altName || '']
        .map((x) => normLoose(x))
        .filter(Boolean)
    )
  );
  const dniInNameMatch = /\b\d{7,9}\b/.exec(`${query.name || ''} ${query.altName || ''}`);
  const embeddedDni = dniInNameMatch ? stripLeadingZeros(dniInNameMatch[0]) : '';

  const collapseRepeats = (s: string) => s.replace(/(.)\1{2,}/g, '$1');

  const scored: WorkerMatchSuggestion[] = [];

  for (const w of roster) {
    const wDni = norm(w.dni).replace(/\s+/g, '');
    const wDniNoZero = wDni ? stripLeadingZeros(wDni) : '';
    const wFull1 = normLoose(`${w.apellidos} ${w.nombres}`);
    const wFull2 = normLoose(`${w.nombres} ${w.apellidos}`);
    const wTokens = Array.from(new Set(wFull1.split(' ').filter((t) => t.length >= 2)));
    const label = `${w.apellidos} ${w.nombres}${w.empresa ? ` · ${w.empresa}` : ''}`;

    if (qLink && w.vinculo && norm(w.vinculo) === qLink) {
      scored.push({ payId: w.id, label, score: 100, reason: 'Código vínculo exacto' });
      continue;
    }
    if (qDni && wDni && (wDni === qDni || wDniNoZero === qDniNoZero)) {
      scored.push({ payId: w.id, label, score: 100, reason: 'DNI exacto' });
      continue;
    }
    if (embeddedDni && wDniNoZero && wDniNoZero === embeddedDni) {
      scored.push({ payId: w.id, label, score: 98, reason: 'DNI encontrado en texto' });
      continue;
    }

    if (combinedQueries.length === 0) continue;

    let bestScore = 0;
    let bestReason = '';

    for (const qNameLoose of combinedQueries) {
      if (qNameLoose === wFull1 || qNameLoose === wFull2) {
        bestScore = 96;
        bestReason = 'Nombre completo exacto';
        break;
      }

      const qTokens = Array.from(new Set(qNameLoose.split(' ').filter((t) => t.length >= 2)));
      if (qTokens.length >= 2 && wTokens.length > 0) {
        const allQInW = qTokens.every((qt) => wTokens.includes(qt));
        const allWInQ = wTokens.length >= 2 && wTokens.every((wt) => qTokens.includes(wt));
        if (allQInW || allWInQ) {
          if (90 > bestScore) {
            bestScore = 90;
            bestReason = 'Nombre y apellido coinciden';
          }
          continue;
        }
      }

      let matchedTokens = 0;
      let fuzzyHits = 0;
      for (const qt of qTokens) {
        const qtNorm = collapseRepeats(qt);
        if (wTokens.includes(qt) || (qtNorm !== qt && wTokens.includes(qtNorm))) {
          matchedTokens++;
        } else if (
          qtNorm.length >= 3 &&
          wTokens.some(
            (wt) =>
              wt.startsWith(qtNorm) ||
              (qtNorm.length >= 4 && qtNorm.startsWith(wt)) ||
              (wt.length >= 5 && editDistanceAtMostOne(qtNorm, wt))
          )
        ) {
          fuzzyHits++;
        }
      }

      let score = 0;
      let reason = '';
      if (matchedTokens > 0) {
        const ratioQ = matchedTokens / Math.max(1, qTokens.length);
        const ratioW = matchedTokens / Math.max(1, wTokens.length);
        score = Math.round(52 + ratioQ * 20 + ratioW * 15);
        reason = qTokens.length === 1 ? `Coincide con "${qTokens[0]}"` : 'Coincidencia parcial de nombre';
      } else if (fuzzyHits > 0) {
        score = 48 + fuzzyHits * 10;
        reason = qTokens.length === 1 ? `Similar a "${qTokens[0]}"` : 'Nombre similar';
      } else if (qNameLoose.length >= 4 && (wFull1.includes(qNameLoose) || qNameLoose.includes(wFull1))) {
        score = 54;
        reason = 'Subcadena de nombre';
      }

      if (score > bestScore) {
        bestScore = score;
        bestReason = reason;
      }
    }

    if (bestScore >= 45) {
      scored.push({ payId: w.id, label, score: bestScore, reason: bestReason });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  if (scored.length === 0) {
    return { confidence: 'none', bestPayId: null, suggestions: [] };
  }

  const top = scored[0];
  const second = scored[1];
  const sameTopScore = second && top.score - second.score <= 4;

  if (top.score >= 88 && (!second || top.score - second.score >= 10)) {
    return { confidence: 'exact', bestPayId: top.payId, suggestions: scored.slice(0, 5) };
  }
  if (scored.length === 1 || (top.score >= 60 && second && top.score - second.score >= 15)) {
    return { confidence: 'suggested', bestPayId: top.payId, suggestions: scored.slice(0, 5) };
  }
  if (sameTopScore || scored.length > 1) {
    return { confidence: 'ambiguous', bestPayId: null, suggestions: scored.slice(0, 5) };
  }
  return { confidence: 'suggested', bestPayId: top.payId, suggestions: scored.slice(0, 5) };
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
    } else if (/^(fecha|fecha dd mm aaaa|dia|date|jornada)$/.test(h)) {
      if (colMap.date === undefined) colMap.date = c;
    } else if (
      /^(marcaciones|marcas|horas|horarios|asistencia|asistio|vino|presencia|registros|timbradas|tareo)$/.test(
        h
      )
    ) {
      colMap.marks = c;
    } else if (
      /^(entrada|salida|ingreso|egreso|hora|marcacion|check in|check out|in|out|inicio almuerzo|fin almuerzo|salida almuerzo|retorno almuerzo)(\s*\d+)?$/.test(
        h
      ) ||
      /^(hora\s*(de\s*)?(entrada|salida|ingreso|egreso|inicio|fin|salida almuerzo|retorno almuerzo|almuerzo|refrigerio)(\s*\d+)?)$/.test(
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
    } else if (/^(nota|observacion|observaciones|detalle|comentario|origen qr)$/.test(h)) {
      if (colMap.note === undefined) colMap.note = c;
    }

    const dayCol = parseDayHeaderCell(rawCell, c);
    if (dayCol) dayCols.push(dayCol);
  }

  return { colMap, markCols, dayCols };
}

function findSheetHeaderMatch(
  rows: unknown[][],
  allowMatrixWithoutWorker = false
): {
  headerRowIdx: number;
  colMap: Record<string, number>;
  markCols: number[];
  dayCols: { colIdx: number; day: number; dateStr?: string }[];
} | null {
  const maxScan = Math.min(rows.length, 60);
  for (let r = 0; r < maxScan; r++) {
    const primary = scanRowColumns(rows[r] || []);

    const hasScheduleDataBelow = (
      headerRow: number,
      dayCols: { colIdx: number; day: number; dateStr?: string }[]
    ): boolean => {
      for (let k = headerRow + 1; k < Math.min(rows.length, headerRow + 12); k++) {
        const candRow = rows[k] || [];
        for (const dc of dayCols) {
          const val = candRow[dc.colIdx];
          if (extractTimeMarks(val).length > 0 || parseAttendanceCellToken(val, 480) !== null) {
            return true;
          }
        }
      }
      return false;
    };

    // Try single row first
    const checkMatch = (
      headerRow: number,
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
      const hasMatrix =
        dayCols.length >= 5 &&
        (hasWorkerCol || (allowMatrixWithoutWorker && hasScheduleDataBelow(headerRow, dayCols)));
      return hasDateAndValue || hasMatrix;
    };

    if (checkMatch(r, primary.colMap, primary.markCols, primary.dayCols)) {
      return {
        headerRowIdx: r,
        colMap: primary.colMap,
        markCols: primary.markCols,
        dayCols: primary.dayCols,
      };
    }

    // Try combined 2-row or 3-row merged header
    for (const offset of [1, 2]) {
      const target = r + offset < rows.length ? scanRowColumns(rows[r + offset] || []) : null;
      if (!target) continue;
      const mergedColMap = { ...target.colMap, ...primary.colMap };
      const mergedMarkCols = primary.markCols.length > 0 ? primary.markCols : target.markCols;
      const mergedDayCols = target.dayCols.length >= primary.dayCols.length ? target.dayCols : primary.dayCols;
      if (checkMatch(r + offset, mergedColMap, mergedMarkCols, mergedDayCols)) {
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

const GENERIC_SHEET_WORDS = new Set([
  'hoja', 'hoja1', 'hoja2', 'hoja3', 'sheet', 'sheet1', 'sheet2', 'sheet3',
  'asistencia', 'asistencias', 'asistencia_marcas', 'asistencia_resumen',
  'marcacion', 'marcaciones', 'marcas', 'tareo', 'biometrico', 'reloj',
  'jornada', 'jornadas', 'horario', 'horarios', 'registros', 'datos', 'resumen',
  'planilla', 'sueldos', 'personal', 'enero', 'febrero', 'marzo', 'abril',
  'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'setiembre', 'octubre',
  'noviembre', 'diciembre',
]);

function extractSheetWorkerHint(
  sheetName: string,
  rows: unknown[][]
): { name: string; dni: string } {
  let inlineName = '';
  let inlineDni = '';

  const topLimit = Math.min(rows.length, 10);
  for (let r = 0; r < topLimit; r++) {
    const row = rows[r] || [];
    for (let c = 0; c < row.length; c++) {
      const cell = cellText(row[c]);
      if (!cell) continue;
      const nameInline = /^(?:trabajador|colaborador|empleado|personal|nombre|apellidos\s*y\s*nombres)\s*[:.]\s*(.+)$/i.exec(
        cell
      );
      if (nameInline && nameInline[1].trim().length >= 2) {
        inlineName = nameInline[1].trim();
      } else if (
        /^(?:trabajador|colaborador|empleado|nombre|apellidos\s*y\s*nombres)\s*[:.]?$/i.test(cell) &&
        c + 1 < row.length &&
        cellText(row[c + 1]).length >= 2
      ) {
        inlineName = cellText(row[c + 1]);
      }

      const dniInline = /^(?:dni|doc|documento|codigo|id)\s*[:.]\s*(\d{6,9})$/i.exec(cell);
      if (dniInline) {
        inlineDni = dniInline[1].trim();
      } else if (/^(?:dni|doc|documento)\s*[:.]?$/i.test(cell) && c + 1 < row.length) {
        const nextDni = cellText(row[c + 1]);
        if (/^\d{7,9}$/.test(nextDni)) inlineDni = nextDni;
      }
    }
  }

  let tabHint = '';
  const cleanedTab = sheetName
    .replace(/^(?:asist(?:encia)?|horari[oa]s?|tareo|marcas?|marcaciones|reloj)\s*[-_:.\s]+/i, '')
    .trim();
  if (cleanedTab.length >= 2 && !GENERIC_SHEET_WORDS.has(norm(cleanedTab))) {
    tabHint = cleanedTab;
  } else if (!GENERIC_SHEET_WORDS.has(norm(sheetName))) {
    tabHint = sheetName.trim();
  }

  return {
    name: inlineName || tabHint,
    dni: inlineDni,
  };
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
    if (['Guia', 'Periodo', 'Personal', 'Vinculos', 'Justificaciones', 'Calendario', 'Liquidacion', 'Leeme', 'Asistencia_Resumen', 'Catalogo_Personal', 'Guia_QR_Dueno'].includes(sheetName)) {
      continue;
    }
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
    if (rows.length === 0) continue;

    const sheetHint = extractSheetWorkerHint(sheetName, rows);

    // 1) Try stacked ZKTeco block layout first if applicable
    const zkteco = parseZKTecoStackedSheet(rows, matcher, period.anio, periodMonth, options.fallbackPayId);
    if (zkteco && (zkteco.entries.length > 0 || zkteco.unmatched.size > 0)) {
      usedSheets.push(sheetName);
      formatLabels.add('Reporte biométrico por bloques');
      for (const e of zkteco.entries) upsertEntry(e);
      zkteco.unmatched.forEach((v, k) => unmatchedMap.set(k, v));
      continue;
    }

    // 2) Try header-based table or horizontal day matrix (including per-sheet without worker column)
    const header = findSheetHeaderMatch(rows, true);
    if (header) {
      usedSheets.push(sheetName);
      const { headerRowIdx, colMap, markCols, dayCols } = header;
      const hasExplicitWorkerCols =
        colMap.dni !== undefined ||
        colMap.name !== undefined ||
        colMap.link !== undefined ||
        colMap.lastName !== undefined;

      if (dayCols.length >= 5) {
        formatLabels.add('Matriz mensual de asistencias');
        if (!hasExplicitWorkerCols) {
          // Sheet-level horizontal matrix (e.g., sheet tab named "Marcos" with days 1..31 and punch rows below)
          const rawKey = sheetHint.name ? `Hoja "${sheetName}" · ${sheetHint.name}` : `Hoja "${sheetName}"`;
          const payId = matcher.resolve(
            { dni: sheetHint.dni, name: sheetHint.name },
            options.fallbackPayId
          );
          for (const dc of dayCols) {
            const dateStr = dc.dateStr || validateCalendarDate(period.anio, periodMonth, dc.day);
            if (!dateStr) continue;
            const [yStr, mStr] = dateStr.split('-');
            if (Number(yStr) !== period.anio || Number(mStr) !== periodMonth) {
              outOfPeriodDates.add(dateStr);
              continue;
            }
            const dayMarks: string[] = [];
            let firstToken: ReturnType<typeof parseAttendanceCellToken> = null;
            for (let r = headerRowIdx + 1; r < Math.min(rows.length, headerRowIdx + 12); r++) {
              const cellVal = rows[r]?.[dc.colIdx];
              const m = extractTimeMarks(cellVal);
              if (m.length > 0) dayMarks.push(...m);
              else if (!firstToken) firstToken = parseAttendanceCellToken(cellVal, defaultExpected);
            }
            if (dayMarks.length === 0 && !firstToken) continue;
            if (!payId) {
              const prev = unmatchedMap.get(rawKey) || { rawKey, label: rawKey, daysCount: 0, sampleDates: [] };
              prev.daysCount++;
              if (prev.sampleDates.length < 3) prev.sampleDates.push(dateStr);
              unmatchedMap.set(rawKey, prev);
              continue;
            }
            const st = dayMarks.length > 0 ? 'Marcado' : firstToken!.status;
            const man = dayMarks.length > 0 ? null : firstToken!.manual;
            const complete = dayMarks.length === 2 || dayMarks.length === 4 || man !== null || st === 'Inasistencia';
            upsertEntry({
              payId,
              workerLabel: sheetHint.name || sheetName,
              date: dateStr,
              marks: dayMarks,
              breakMin: defaultBreak,
              expected: defaultExpected,
              status: st,
              overnight: false,
              approved: autoApprove && complete,
              manual: man,
              note: firstToken?.note || `Importado desde ${sheetName}`,
            });
          }
          continue;
        }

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
        const dniVal = (colMap.dni !== undefined ? cellText(row[colMap.dni]) : '') || sheetHint.dni;
        const nameVal =
          (colMap.name !== undefined
            ? cellText(row[colMap.name])
            : [
                colMap.lastName !== undefined ? cellText(row[colMap.lastName]) : '',
                colMap.firstName !== undefined ? cellText(row[colMap.firstName]) : '',
              ]
                .filter(Boolean)
                .join(' ')) || sheetHint.name;

        const dateRaw = colMap.datetime !== undefined ? row[colMap.datetime] : row[colMap.date];
        const { date: dateStr, embeddedTimes } = normalizeAttendanceDate(dateRaw, period.anio, periodMonth);
        if (!dateStr) {
          skippedRows++;
          continue;
        }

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
        const tokenFromMarks =
          rawMarks.length === 0
            ? parseAttendanceCellToken(rawMarksCell, defaultExpected) ||
              markCols.map((mc) => parseAttendanceCellToken(row[mc], defaultExpected)).find(Boolean) ||
              null
            : null;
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
          const rawKey = [dniVal || linkVal, nameVal].filter(Boolean).join(' · ') || `Hoja "${sheetName}"`;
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
      continue;
    }

    // 3) Fallback: loose vertical date + time rows (e.g., sheet named "Jorge" with date in col A and times in col B/C)
    const looseRows = parseLooseScheduleRows(rows, period.anio, periodMonth, sheetName, sheetHint, defaultExpected);
    if (looseRows.length >= 2) {
      usedSheets.push(sheetName);
      formatLabels.add('Hoja de horario individual');
      for (const lr of looseRows) {
        const payId = matcher.resolve({ dni: lr.dni, name: lr.name }, options.fallbackPayId);
        if (!payId) {
          const rawKey = [lr.dni, lr.name].filter(Boolean).join(' · ') || `Hoja "${sheetName}"`;
          const prev = unmatchedMap.get(rawKey) || { rawKey, label: rawKey, daysCount: 0, sampleDates: [] };
          prev.daysCount++;
          if (prev.sampleDates.length < 3) prev.sampleDates.push(lr.date);
          unmatchedMap.set(rawKey, prev);
          continue;
        }
        const complete =
          lr.marks.length === 2 || lr.marks.length === 4 || lr.manual !== null || lr.status === 'Inasistencia';
        upsertEntry({
          payId,
          workerLabel: lr.name || sheetName,
          date: lr.date,
          marks: lr.marks,
          breakMin: defaultBreak,
          expected: defaultExpected,
          status: lr.status,
          overnight: false,
          approved: autoApprove && complete,
          manual: lr.manual,
          note: lr.note || `Importado desde ${sheetName}`,
        });
      }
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

interface LooseRowParsed {
  dni: string;
  name: string;
  date: string;
  marks: string[];
  status: AttendanceStatus;
  manual: number | null;
  note: string;
}

function parseLooseScheduleRows(
  rows: unknown[][],
  periodYear: number,
  periodMonth: number,
  sheetName: string,
  sheetHint: { name: string; dni: string },
  defaultExpected: number
): LooseRowParsed[] {
  const out: LooseRowParsed[] = [];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] || [];
    let dateStr: string | null = null;
    let dateCol = -1;
    const extraMarks: string[] = [];

    for (let c = 0; c < Math.min(row.length, 4); c++) {
      const cell = row[c];
      if (cell === null || cell === undefined || cell === '') continue;
      // Avoid treating raw integer day header row (1..31 across many columns) as loose rows
      if (typeof cell === 'number' && c > 2) continue;
      const dt = normalizeAttendanceDate(cell, periodYear, periodMonth);
      if (dt.date) {
        const [y, m] = dt.date.split('-').map(Number);
        if (y === periodYear && m === periodMonth) {
          dateStr = dt.date;
          dateCol = c;
          extraMarks.push(...dt.embeddedTimes);
          break;
        }
      }
    }
    if (!dateStr) continue;

    const marks = [...extraMarks];
    let token: ReturnType<typeof parseAttendanceCellToken> = null;
    for (let c = 0; c < row.length; c++) {
      if (c === dateCol) continue;
      const val = row[c];
      const tMarks = extractTimeMarks(val);
      if (tMarks.length > 0) {
        marks.push(...tMarks);
      } else if (!token && typeof val !== 'number') {
        const tok = parseAttendanceCellToken(val, defaultExpected);
        if (tok) token = tok;
      }
    }

    if (marks.length === 0 && !token) continue;
    out.push({
      dni: sheetHint.dni,
      name: sheetHint.name || sheetName,
      date: dateStr,
      marks,
      status: marks.length > 0 ? 'Marcado' : token!.status,
      manual: marks.length > 0 ? null : token!.manual,
      note: token?.note || `Hoja "${sheetName}"`,
    });
  }
  return out;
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

function flatText(v: unknown): string {
  return String(v ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeDni8(raw: unknown): { dni: string; correctedZero: boolean; valid8: boolean } {
  const txt = flatText(raw).replace(/\s+/g, '');
  if (!txt) return { dni: '', correctedZero: false, valid8: false };
  if (/^\d{8}$/.test(txt)) return { dni: txt, correctedZero: false, valid8: true };
  if (/^\d{7}$/.test(txt)) {
    return { dni: txt.padStart(8, '0'), correctedZero: true, valid8: true };
  }
  return { dni: txt, correctedZero: false, valid8: false };
}

function normalizeMixedDateStr(
  raw: unknown,
  _preference: 'DMY' | 'MDY' = 'DMY'
): { iso: string; ambiguous: boolean; valid: boolean } {
  if (raw === null || raw === undefined || raw === '') {
    return { iso: '', ambiguous: false, valid: true };
  }
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    if (raw.getFullYear() < 1910) return { iso: '', ambiguous: false, valid: false };
    return { iso: formatLocalDate(raw), ambiguous: false, valid: true };
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 15000 && raw < 80000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y >= 1910) {
      const iso = validateCalendarDate(parsed.y, parsed.m, parsed.d);
      if (iso) return { iso, ambiguous: false, valid: true };
    }
    return { iso: '', ambiguous: false, valid: false };
  }
  const s = flatText(raw);
  if (!s) return { iso: '', ambiguous: false, valid: true };
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (isoMatch) {
    const iso = validateCalendarDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    return { iso: iso || s, ambiguous: false, valid: Boolean(iso) };
  }
  const slashMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/.exec(s);
  if (slashMatch) {
    const d = Number(slashMatch[1]);
    const m = Number(slashMatch[2]);
    let y = Number(slashMatch[3]);
    if (y < 100) y += 2000;
    // Strict DD/MM/AAAA parsing (only fallback to MM/DD if month > 12)
    const iso = validateCalendarDate(y, m, d) || validateCalendarDate(y, d, m) || '';
    return { iso: iso || s, ambiguous: false, valid: Boolean(iso) };
  }
  return { iso: s, ambiguous: false, valid: false };
}

function splitBankCellData(
  rawBcp: string,
  rawIbk: string,
  rawBbva: string,
  rawCci: string,
  rawCurrency: string
): { banco: string; cuenta: string; cci: string; moneda: string } {
  const candidates: { bank: string; raw: string }[] = [
    { bank: 'BCP', raw: rawBcp },
    { bank: 'Interbank', raw: rawIbk },
    { bank: 'BBVA', raw: rawBbva },
  ];
  const foundBanks: string[] = [];
  const foundAccounts: string[] = [];
  let cci = flatText(rawCci);

  for (const c of candidates) {
    const text = String(c.raw ?? '').trim();
    if (!text) continue;
    const lines = text.split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const cciLine = /cci\s*[:#-]?\s*([0-9\s-]{10,})/i.exec(line);
      if (cciLine && !cci) {
        cci = flatText(cciLine[1]).replace(/\s+/g, '');
        continue;
      }
      const bankPrefix = /^(bcp|interbank|ibk|bbva|scotiabank|bn)\s*[:#-]?\s*(.+)$/i.exec(line);
      if (bankPrefix) {
        const bLabel = bankPrefix[1].toUpperCase() === 'IBK' ? 'Interbank' : bankPrefix[1].toUpperCase();
        if (!foundBanks.includes(bLabel)) foundBanks.push(bLabel);
        foundAccounts.push(flatText(bankPrefix[2]));
      } else {
        if (!foundBanks.includes(c.bank)) foundBanks.push(c.bank);
        foundAccounts.push(flatText(line));
      }
    }
  }

  return {
    banco: foundBanks.join(' / '),
    cuenta: foundAccounts.join(' / '),
    cci,
    moneda: flatText(rawCurrency || 'PEN'),
  };
}

function looksSwappedName(apellidos: string, nombres: string): boolean {
  const apTokens = normLoose(apellidos).split(' ').filter(Boolean);
  const nomTokens = normLoose(nombres).split(' ').filter(Boolean);
  return apTokens.length === 1 && nomTokens.length >= 2;
}

function sheetContainsSchedules(rows: unknown[][]): boolean {
  if (rows.length === 0) return false;
  const hasZKTeco = rows.some((r) =>
    /(?:no|id|cod(?:igo)?|dni)\s*[:.].*(?:name|nombre|trabajador)\s*[:.]/i.test(r.map(cellText).join(' '))
  );
  if (hasZKTeco) return true;
  if (findSheetHeaderMatch(rows, true)) return true;
  const loose = parseLooseScheduleRows(rows, 2026, 11, '', { name: '', dni: '' }, 480);
  if (loose.length >= 2) return true;
  // Also check year-agnostic loose rows if sheet uses calendar dates from any month
  let dateWithTimeCount = 0;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] || [];
    let hasDate = false;
    let hasTimeOrToken = false;
    for (let c = 0; c < Math.min(row.length, 4); c++) {
      const dt = normalizeAttendanceDate(row[c], 2026, 1);
      if (dt.date) {
        hasDate = true;
        break;
      }
    }
    if (!hasDate) continue;
    for (let c = 0; c < row.length; c++) {
      if (extractTimeMarks(row[c]).length > 0 || (typeof row[c] === 'string' && parseAttendanceCellToken(row[c], 480) !== null)) {
        hasTimeOrToken = true;
        break;
      }
    }
    if (hasTimeOrToken) dateWithTimeCount++;
    if (dateWithTimeCount >= 2) return true;
  }
  return false;
}

export interface ExtractedSheetImage {
  name: string;
  mimeType: string;
  dataUrl: string;
  sizeBytes: number;
  hash: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  if (typeof btoa === 'function') return btoa(binary);
  return Buffer.from(bytes).toString('base64');
}

function fnv1aHashHex(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return `${bytes.length}:${(h >>> 0).toString(16)}`;
}

function normalizeZipEntryPath(rawPath: string): string {
  return rawPath
    .replace(/^Root Entry\//i, '')
    .replace(/^\/+/, '')
    .replace(/\\/g, '/');
}

function resolveZipRelativePath(baseDir: string, target: string): string {
  const cleanTarget = target.replace(/\\/g, '/').split('#')[0];
  if (cleanTarget.startsWith('/')) {
    return cleanTarget.replace(/^\/+/, '');
  }
  const parts = baseDir ? baseDir.split('/').filter(Boolean) : [];
  for (const seg of cleanTarget.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

function parseXmlAttrs(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const rx = /([A-Za-z0-9_:-]+)\s*=\s*"([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(tag))) {
    attrs[m[1]] = m[2]
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
  }
  return attrs;
}

function parseRelsMap(relsXml: string, baseDir: string): Map<string, { target: string; type: string }> {
  const map = new Map<string, { target: string; type: string }>();
  const tags = relsXml.match(/<Relationship\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const attrs = parseXmlAttrs(tag);
    if (attrs.Id && attrs.Target) {
      map.set(attrs.Id, {
        target: resolveZipRelativePath(baseDir, attrs.Target),
        type: attrs.Type || '',
      });
    }
  }
  return map;
}

function imageMimeFromPath(pathStr: string): string | null {
  const lower = pathStr.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return null;
}

export function extractEmbeddedSheetImages(buffer: ArrayBuffer): Map<string, ExtractedSheetImage[]> {
  const bySheet = new Map<string, ExtractedSheetImage[]>();
  try {
    const cfbApi = (XLSX as unknown as {
      CFB?: {
        read: (data: Uint8Array, opts: { type: string }) => {
          FullPaths: string[];
          FileIndex: { content?: Uint8Array | number[] }[];
        };
      };
    }).CFB;
    if (!cfbApi?.read) return bySheet;

    const cfb = cfbApi.read(new Uint8Array(buffer), { type: 'array' });
    const files = new Map<string, Uint8Array>();
    for (let i = 0; i < cfb.FullPaths.length; i++) {
      const p = normalizeZipEntryPath(cfb.FullPaths[i] || '');
      const raw = cfb.FileIndex[i]?.content;
      if (!p || !raw || raw.length === 0) continue;
      files.set(p.toLowerCase(), raw instanceof Uint8Array ? raw : new Uint8Array(raw));
    }

    const decode = new TextDecoder('utf-8');
    const wbXmlBytes = files.get('xl/workbook.xml');
    const wbRelsBytes = files.get('xl/_rels/workbook.xml.rels');
    if (!wbXmlBytes || !wbRelsBytes) return bySheet;

    const wbXml = decode.decode(wbXmlBytes);
    const wbRels = parseRelsMap(decode.decode(wbRelsBytes), 'xl');

    const sheetTags = wbXml.match(/<(?:[a-z0-9]+:)?sheet\b[^>]*>/gi) || [];
    const rawPerSheet = new Map<string, ExtractedSheetImage[]>();
    const hashSheetCount = new Map<string, number>();

    for (const tag of sheetTags) {
      const attrs = parseXmlAttrs(tag);
      const sheetName = attrs.name;
      const rId = attrs['r:id'] || attrs.id;
      if (!sheetName || !rId) continue;
      const rel = wbRels.get(rId);
      if (!rel) continue;

      const sheetPath = rel.target;
      const slashIdx = sheetPath.lastIndexOf('/');
      const sheetDir = slashIdx >= 0 ? sheetPath.slice(0, slashIdx) : '';
      const sheetFile = slashIdx >= 0 ? sheetPath.slice(slashIdx + 1) : sheetPath;
      const sheetRelsPath = `${sheetDir}/_rels/${sheetFile}.rels`.toLowerCase();
      const sheetRelsBytes = files.get(sheetRelsPath);
      if (!sheetRelsBytes) continue;

      const sheetRels = parseRelsMap(decode.decode(sheetRelsBytes), sheetDir);
      const mediaPaths: string[] = [];

      for (const [, sRel] of sheetRels.entries()) {
        if (/\/drawing$/i.test(sRel.type) || /drawing\d*\.xml$/i.test(sRel.target)) {
          const dPath = sRel.target;
          const dBytes = files.get(dPath.toLowerCase());
          if (!dBytes) continue;
          const dSlash = dPath.lastIndexOf('/');
          const dDir = dSlash >= 0 ? dPath.slice(0, dSlash) : '';
          const dFile = dSlash >= 0 ? dPath.slice(dSlash + 1) : dPath;
          const dRelsBytes = files.get(`${dDir}/_rels/${dFile}.rels`.toLowerCase());
          if (!dRelsBytes) continue;
          const dRels = parseRelsMap(decode.decode(dRelsBytes), dDir);
          const dXml = decode.decode(dBytes);
          const embedIds = new Set<string>();
          const blipRx = /\br:(?:embed|link)\s*=\s*"([^"]+)"/gi;
          let bm: RegExpExecArray | null;
          while ((bm = blipRx.exec(dXml))) embedIds.add(bm[1]);
          for (const eid of embedIds) {
            const mRel = dRels.get(eid);
            if (mRel) mediaPaths.push(mRel.target);
          }
          // Fallback: if drawing XML regex missed namespace prefix, include drawing image rels directly
          if (embedIds.size === 0) {
            for (const [, mRel] of dRels.entries()) {
              if (/\/image$/i.test(mRel.type) || imageMimeFromPath(mRel.target)) {
                mediaPaths.push(mRel.target);
              }
            }
          }
        } else if (/\/image$/i.test(sRel.type)) {
          mediaPaths.push(sRel.target);
        }
      }

      const seenSheetHashes = new Set<string>();
      const collected: ExtractedSheetImage[] = [];
      for (const mp of mediaPaths) {
        const mime = imageMimeFromPath(mp);
        if (!mime) continue;
        const imgBytes = files.get(mp.toLowerCase());
        if (!imgBytes || imgBytes.length < 1500) continue;
        const hash = fnv1aHashHex(imgBytes);
        if (seenSheetHashes.has(hash)) continue;
        seenSheetHashes.add(hash);
        const fileName = mp.split('/').pop() || 'imagen.png';
        collected.push({
          name: fileName,
          mimeType: mime,
          dataUrl: `data:${mime};base64,${bytesToBase64(imgBytes)}`,
          sizeBytes: imgBytes.length,
          hash,
        });
      }

      if (collected.length > 0) {
        rawPerSheet.set(sheetName, collected);
        for (const img of collected) {
          hashSheetCount.set(img.hash, (hashSheetCount.get(img.hash) || 0) + 1);
        }
      }
    }

    // Filter out identical repeated company logos/headers appearing across 3+ tabs
    for (const [sheetName, imgs] of rawPerSheet.entries()) {
      const unique = imgs.filter((im) => (hashSheetCount.get(im.hash) || 0) < 3);
      if (unique.length > 0) {
        bySheet.set(sheetName, unique);
      }
    }
    return bySheet;
  } catch {
    return bySheet;
  }
}

function collectOriginalWorkerNotes(
  wb: XLSX.WorkBook,
  mainSheetName: string,
  sheetImages: Map<string, ExtractedSheetImage[]> = new Map()
): {
  entries: { workerHint: string; note: string }[];
} {
  const entries: { workerHint: string; note: string }[] = [];
  const reserved = new Set([mainSheetName, 'Guia', 'Periodo', 'Personal', 'Vinculos', 'Justificaciones', 'Calendario', 'Liquidacion', 'Leeme', 'Asistencia_Marcas', 'Asistencia_Resumen', 'Catalogo_Personal', 'Guia_QR_Dueno']);
  for (const name of wb.SheetNames) {
    if (reserved.has(name) || isLikelyAttendanceSheetName(name)) continue;
    if ((sheetImages.get(name)?.length ?? 0) > 0) continue;
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
    if (sheetContainsSchedules(rows)) continue;
    const textParts: string[] = [];
    for (const r of rows) {
      const line = r.map(flatText).filter(Boolean).join(' · ');
      if (line) textParts.push(line);
    }
    const note = textParts.join(' | ').trim();
    if (note && note.length >= 4) {
      entries.push({ workerHint: name.trim(), note });
    }
  }
  return { entries };
}

export function isFlatExportWorkbook(wb: XLSX.WorkBook): boolean {
  if (isTemplateV3(wb)) return false;
  const hasPersonal = wb.SheetNames.includes('Personal');
  const hasMarcas = wb.SheetNames.includes('Asistencia_Marcas');
  const hasResumen = wb.SheetNames.includes('Asistencia_Resumen');
  if (hasPersonal || hasMarcas || hasResumen) return true;
  if (wb.SheetNames.includes('Leeme')) {
    const ws = wb.Sheets['Leeme'];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
    const flatHeader = (rows[0] || []).map((x) => normLoose(cellText(x)));
    return flatHeader.includes('clave') && flatHeader.includes('valor');
  }
  return false;
}

function inspectFlatWorkbook(wb: XLSX.WorkBook): FlatExcelInspection {
  const counts: Record<string, number> = {};
  const issues: ImportValidationIssue[] = [];
  let year = '';
  let month = '';

  if (wb.Sheets['Leeme']) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Leeme'], { header: 1 });
    for (const r of rows.slice(1)) {
      const k = normLoose(cellText(r[0]));
      const v = flatText(r[1]);
      if (k === 'anio' || k === 'ano') year = v;
      if (k === 'mes') month = v;
    }
  }

  for (const sheetName of ['Personal', 'Asistencia_Marcas', 'Asistencia_Resumen']) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const arr = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
    const dataRows = arr.slice(1).filter((r) => r.some((c) => flatText(c) !== ''));
    counts[sheetName] = dataRows.length;

    if (sheetName === 'Personal') {
      const seenEmpDni = new Set<string>();
      const headers = (arr[0] || []).map((h) => normLoose(cellText(h)));
      const idxEmp = headers.indexOf('empresa');
      const idxDni = headers.indexOf('dni');
      const idxFecha = headers.findIndex((h) => h.includes('fecha'));
      const idxSueldo = headers.indexOf('sueldo');
      const idxMonto = headers.findIndex((h) => h.includes('monto'));

      arr.slice(1).forEach((row, i) => {
        if (!row.some((c) => flatText(c) !== '')) return;
        const rowNum = i + 2;
        const emp = idxEmp >= 0 ? flatText(row[idxEmp]) : '';
        const rawDni = idxDni >= 0 ? row[idxDni] : '';
        const dniRes = normalizeDni8(rawDni);
        if (!dniRes.valid8) {
          issues.push({
            sheet: 'Personal',
            rowNum,
            severity: 'error',
            field: 'DNI',
            message: `DNI inválido ("${flatText(rawDni)}"): debe tener 8 dígitos.`,
          });
        } else if (dniRes.correctedZero) {
          issues.push({
            sheet: 'Personal',
            rowNum,
            severity: 'warning',
            field: 'DNI',
            message: `DNI sin cero inicial ajustado a ${dniRes.dni}.`,
          });
        }

        if (emp && dniRes.dni) {
          const key = `${norm(emp)}::${dniRes.dni}`;
          if (seenEmpDni.has(key)) {
            issues.push({
              sheet: 'Personal',
              rowNum,
              severity: 'error',
              field: 'Duplicado',
              message: `Registro duplicado para (${emp}, DNI ${dniRes.dni}).`,
            });
          }
          seenEmpDni.add(key);
        }

        if (idxFecha >= 0 && flatText(row[idxFecha])) {
          const dt = normalizeMixedDateStr(row[idxFecha], 'DMY');
          if (!dt.valid) {
            issues.push({
              sheet: 'Personal',
              rowNum,
              severity: 'error',
              field: 'Fecha_Ingreso',
              message: `Fecha inválida ("${flatText(row[idxFecha])}"). Usa AAAA-MM-DD.`,
            });
          }
        }

        for (const [label, colIdx] of [
          ['Sueldo', idxSueldo],
          ['Monto_Pagar', idxMonto],
        ] as [string, number][]) {
          if (colIdx >= 0 && flatText(row[colIdx]) !== '') {
            try {
              const n = dec(row[colIdx]);
              if (n < 0) throw new Error('negativo');
            } catch {
              issues.push({
                sheet: 'Personal',
                rowNum,
                severity: 'error',
                field: label,
                message: `Monto no numérico o negativo ("${flatText(row[colIdx])}").`,
              });
            }
          }
        }
      });
    }

    if (sheetName === 'Asistencia_Marcas') {
      const headers = (arr[0] || []).map((h) => normLoose(cellText(h)));
      const idxDni = headers.indexOf('dni');
      const idxFecha = headers.indexOf('fecha');
      arr.slice(1).forEach((row, i) => {
        if (!row.some((c) => flatText(c) !== '')) return;
        const rowNum = i + 2;
        if (idxDni >= 0) {
          const dniRes = normalizeDni8(row[idxDni]);
          if (!dniRes.valid8) {
            issues.push({
              sheet: 'Asistencia_Marcas',
              rowNum,
              severity: 'error',
              field: 'DNI',
              message: `DNI inválido ("${flatText(row[idxDni])}").`,
            });
          }
        }
        if (idxFecha >= 0) {
          const dt = normalizeMixedDateStr(row[idxFecha], 'DMY');
          if (!dt.valid || !dt.iso) {
            issues.push({
              sheet: 'Asistencia_Marcas',
              rowNum,
              severity: 'error',
              field: 'Fecha',
              message: `Fecha inválida ("${flatText(row[idxFecha])}").`,
            });
          }
        }
      });
    }
  }

  return {
    kind: 'flat',
    sheetNames: wb.SheetNames,
    year,
    month,
    counts,
    issues,
  };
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

  if (isFlatExportWorkbook(wb)) {
    return inspectFlatWorkbook(wb);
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
    const issues: ImportValidationIssue[] = [];
    const swappedNameRows: number[] = [];
    const seenEmpDni = new Set<string>();

    for (let r = 6; r <= range.e.r; r++) {
      const c3 = ws[XLSX.utils.encode_cell({ r, c: 2 })]?.v;
      const c4 = ws[XLSX.utils.encode_cell({ r, c: 3 })]?.v;
      if (!c3 && !c4) continue;
      const cells: (string | number | null)[] = [];
      const formulas: Record<string, string> = {};
      for (let k = 0; k < 19; k++) {
        const addr = XLSX.utils.encode_cell({ r, c: k });
        const cell = ws[addr];
        cells.push(cell?.v !== undefined ? (cell.v as string | number) : null);
        if (cell?.f) formulas[addr] = '=' + cell.f;
      }
      const rowNum = r + 1;
      const emp = flatText(cells[1]);
      const ap = flatText(cells[2]);
      const nom = flatText(cells[3]);
      const dniInfo = normalizeDni8(cells[4]);
      if (!ap || !nom) {
        issues.push({
          sheet: sheetName,
          rowNum,
          severity: 'warning',
          field: 'Nombre',
          message: `Fila incompleta (${ap || 'sin apellidos'} ${nom || 'sin nombres'}).`,
        });
      }
      if (ap && nom && looksSwappedName(ap, nom)) {
        swappedNameRows.push(rowNum);
        issues.push({
          sheet: sheetName,
          rowNum,
          severity: 'warning',
          field: 'Apellidos/Nombres',
          message: `Posibles apellidos y nombres invertidos ("${ap}" / "${nom}").`,
        });
      }
      if (dniInfo.correctedZero) {
        issues.push({
          sheet: sheetName,
          rowNum,
          severity: 'warning',
          field: 'DNI',
          message: `DNI con cero inicial restaurado: ${dniInfo.dni}.`,
        });
      } else if (!dniInfo.valid8 && flatText(cells[4])) {
        issues.push({
          sheet: sheetName,
          rowNum,
          severity: 'warning',
          field: 'DNI',
          message: `DNI no tiene 8 dígitos ("${flatText(cells[4])}").`,
        });
      }
      if (emp && dniInfo.dni) {
        const key = `${norm(emp)}::${dniInfo.dni}`;
        if (seenEmpDni.has(key)) {
          issues.push({
            sheet: sheetName,
            rowNum,
            severity: 'warning',
            field: 'Duplicado',
            message: `Persona repetida en la misma empresa (${emp}, DNI ${dniInfo.dni}).`,
          });
        }
        seenEmpDni.add(key);
      }
      normalizeMixedDateStr(cells[8], 'DMY');
      rows.push({ rowNum, cells, formulas });
    }
    const sheetImages = extractEmbeddedSheetImages(buffer);
    const headerTitle = cellText(ws['A4']?.v || sheetName);
    const attendanceSheets: string[] = [];
    for (const n of wb.SheetNames) {
      const candidateWs = wb.Sheets[n];
      if (!candidateWs) continue;
      const arr = XLSX.utils.sheet_to_json<unknown[]>(candidateWs, { header: 1 });
      const header = findSheetHeaderMatch(arr, true);
      const hasImgs = (sheetImages.get(n)?.length ?? 0) > 0;
      if (n !== sheetName && (sheetContainsSchedules(arr) || isLikelyAttendanceSheetName(n) || hasImgs)) {
        attendanceSheets.push(n);
      } else if (n === sheetName && header && header.dayCols.length >= 5) {
        attendanceSheets.push(n);
      }
    }
    const workerNotes = collectOriginalWorkerNotes(wb, sheetName, sheetImages);
    return {
      kind: 'original',
      sheetName,
      headerTitle,
      rows,
      attendanceSheets,
      workerNotesCount: workerNotes.entries.length,
      swappedNameRows,
      issues,
    };
  }

  // Fallback: check if this Excel/CSV is an attendance workbook/sheet (cells OR embedded images)
  const sheetImages = extractEmbeddedSheetImages(buffer);
  const attSheets: string[] = [];
  let estimatedRows = 0;
  let formatLabel = 'Reporte de asistencias';
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const arr = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
    const header = findSheetHeaderMatch(arr, true);
    const hasZKTeco = arr.some((r) =>
      /(?:no|id|cod(?:igo)?|dni)\s*[:.].*(?:name|nombre|trabajador)\s*[:.]/i.test(r.map(cellText).join(' '))
    );
    const imgCount = sheetImages.get(name)?.length ?? 0;
    if (sheetContainsSchedules(arr) || isLikelyAttendanceSheetName(name) || imgCount > 0) {
      attSheets.push(name);
      if (hasZKTeco) formatLabel = 'Reporte biométrico por bloques';
      else if (imgCount > 0 && arr.length === 0) formatLabel = 'Capturas/imágenes de horarios en Excel';
      else if (header && header.dayCols.length >= 5) formatLabel = 'Matriz mensual de asistencias';
      else if (!header && !isLikelyAttendanceSheetName(name)) formatLabel = 'Hojas de horarios por trabajador';
      const nonEmpty = arr.slice(header ? header.headerRowIdx + 1 : 0).filter((r) => r.some((c) => cellText(c) !== '')).length;
      estimatedRows += Math.max(nonEmpty, imgCount);
    }
  }

  if (attSheets.length > 0 && estimatedRows > 0) {
    return { kind: 'attendance', sheetNames: attSheets, formatLabel, estimatedRows };
  }

  throw new Error(
    'No se encontró hoja de sueldos (Noviembre / E6="DNI"), Exportación Plana, Plantilla V3 ni tabla o imagen de asistencias reconocible.'
  );
}

export interface ImportWorkbookOptions {
  replaceExisting?: boolean;
  ignorePeriodMismatch?: boolean;
  dateFormatPreference?: 'DMY' | 'MDY';
  fixSwappedNames?: boolean;
  skipAutoAttendance?: boolean;
}

function importFlatWorkbook(
  db: AppDatabase,
  wb: XLSX.WorkBook,
  pid: number,
  options: ImportWorkbookOptions = {}
): string {
  const period = getActivePeriod(db, pid);
  const periodMonth = MONTHS.indexOf(period.mes as (typeof MONTHS)[number]) + 1;
  if (options.replaceExisting && db.pays.some((p) => p.periodo === pid && !p.eliminado)) {
    clearPeriodRecords(db, pid);
  }

  const datePref = options.dateFormatPreference || 'DMY';
  let peopleImported = 0;
  let attImported = 0;
  const rowErrors: string[] = [];

  if (wb.Sheets['Personal']) {
    const all = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Personal'], { header: 1 });
    const headers = (all[0] || []).map((h) => normLoose(cellText(h)));
    const col = (name: string) => headers.findIndex((h) => h === name || h.includes(name));
    const iEmp = col('empresa');
    const iAp = col('apellidos');
    const iNom = col('nombres');
    const iDni = col('dni');
    const iReg = col('regimen');
    const iCargo = col('cargo');
    const iProy = col('proyecto');
    const iFing = col('fecha_ingreso') >= 0 ? col('fecha_ingreso') : col('fecha');
    const iSueldo = col('sueldo');
    const iDesc = col('descuento');
    const iExtra = col('horas_extras') >= 0 ? col('horas_extras') : col('extra');
    const iMonto = col('monto');
    const iEstPago = col('estado_pago');
    const iBanco = col('banco');
    const iCuenta = col('cuenta');
    const iCci = col('cci');
    const iMoneda = col('moneda');
    const iEstLab = col('estado_laboral');
    const iObs = col('observacion');

    const seenInFile = new Set<string>();
    all.slice(1).forEach((row, idx) => {
      if (!row.some((c) => flatText(c) !== '')) return;
      const rowNum = idx + 2;
      const empresa = iEmp >= 0 ? flatText(row[iEmp]) : 'GPI';
      const apellidos = iAp >= 0 ? flatText(row[iAp]) : '';
      const nombres = iNom >= 0 ? flatText(row[iNom]) : '';
      const dniRes = normalizeDni8(iDni >= 0 ? row[iDni] : '');
      const dni = dniRes.dni;

      if (iDni >= 0 && !dniRes.valid8) {
        rowErrors.push(`Personal fila ${rowNum}: DNI inválido "${flatText(row[iDni])}"`);
        return;
      }
      if (!apellidos && !nombres) {
        rowErrors.push(`Personal fila ${rowNum}: falta nombre del trabajador`);
        return;
      }
      const dupKey = `${norm(empresa)}::${dni || normLoose(apellidos + ' ' + nombres)}`;
      if (seenInFile.has(dupKey)) {
        rowErrors.push(`Personal fila ${rowNum}: duplicado (${empresa}, ${dni})`);
        return;
      }
      seenInFile.add(dupKey);

      const fechaRes = iFing >= 0 ? normalizeMixedDateStr(row[iFing], datePref) : { iso: '', valid: true };
      if (!fechaRes.valid) {
        rowErrors.push(`Personal fila ${rowNum}: fecha inválida "${flatText(row[iFing])}"`);
        return;
      }

      const numField = (colIdx: number, fallback = '') => {
        if (colIdx < 0 || flatText(row[colIdx]) === '') return fallback;
        const val = dec(row[colIdx]);
        if (val < 0) throw new Error(`Monto negativo en fila ${rowNum}`);
        return String(val);
      };

      let sueldoStr = '0';
      let descStr = '0';
      let extraStr = '0';
      let montoStr = '';
      try {
        sueldoStr = numField(iSueldo, '0');
        descStr = numField(iDesc, '0');
        extraStr = numField(iExtra, '0');
        montoStr = numField(iMonto, '');
      } catch (err) {
        rowErrors.push(err instanceof Error ? err.message : `Personal fila ${rowNum}: monto inválido`);
        return;
      }

      let person = db.people.find((p) => dni && normalizeDni8(p.dni).dni === dni);
      if (!person) {
        person = db.people.find(
          (p) => normLoose(p.apellidos) === normLoose(apellidos) && normLoose(p.nombres) === normLoose(nombres)
        );
      }
      if (!person) {
        person = { id: uid(), dni, apellidos, nombres };
        db.people.push(person);
      } else {
        if (dni && !person.dni) person.dni = dni;
        if (apellidos) person.apellidos = apellidos;
        if (nombres) person.nombres = nombres;
      }

      const obsVal = iObs >= 0 ? flatText(row[iObs]) : '';
      if (obsVal) {
        const prof = db.profiles.find((f) => f.persona === person!.id);
        if (prof) prof.observaciones = obsVal;
        else db.profiles.push({ persona: person.id, nacimiento: '', observaciones: obsVal });
      }

      const bancoName = iBanco >= 0 ? flatText(row[iBanco]) : '';
      const cuentaVal = iCuenta >= 0 ? flatText(row[iCuenta]) : '';
      const cciVal = iCci >= 0 ? flatText(row[iCci]) : '';
      const monedaVal = iMoneda >= 0 ? flatText(row[iMoneda]) : 'PEN';
      const banco: BankDetails = {
        'Fecha de ingreso': fechaRes.iso,
        BCP: /bcp/i.test(bancoName) || !bancoName ? cuentaVal : '',
        Interbank: /interbank|ibk/i.test(bancoName) ? cuentaVal : '',
        BBVA: /bbva/i.test(bancoName) ? cuentaVal : '',
        CCI: cciVal,
        Moneda: monedaVal,
      };

      const regimen = (iReg >= 0 ? flatText(row[iReg]) : '') || 'Planilla';
      const existingPay = db.pays.find(
        (p) =>
          p.periodo === pid &&
          !p.eliminado &&
          p.persona === person!.id &&
          norm(p.empresa) === norm(empresa) &&
          norm(p.regimen) === norm(regimen)
      );
      if (existingPay) {
        getWritablePay(db, existingPay.id);
        existingPay.cargo = iCargo >= 0 ? flatText(row[iCargo]) : existingPay.cargo;
        existingPay.proyecto = iProy >= 0 ? flatText(row[iProy]) : existingPay.proyecto;
        existingPay.sueldo = sueldoStr;
        existingPay.descuento = descStr;
        existingPay.extra = extraStr;
        existingPay.monto = montoStr;
        existingPay.estado = (iEstPago >= 0 ? flatText(row[iEstPago]) : '') || existingPay.estado || 'Pendiente';
        existingPay.estado_laboral = (iEstLab >= 0 ? flatText(row[iEstLab]) : '') || existingPay.estado_laboral || 'Activo';
        existingPay.datos = JSON.stringify({ banco });
      } else {
        const id = uid();
        db.pays.push({
          id,
          periodo: pid,
          persona: person.id,
          empresa: empresa || 'GPI',
          regimen,
          cargo: iCargo >= 0 ? flatText(row[iCargo]) : '',
          proyecto: iProy >= 0 ? flatText(row[iProy]) : '',
          sueldo: sueldoStr,
          descuento: descStr,
          extra: extraStr,
          monto: montoStr,
          estado: (iEstPago >= 0 ? flatText(row[iEstPago]) : '') || 'Pendiente',
          datos: JSON.stringify({ banco }),
          regla: '',
          eliminado: 0,
          vinculo: id,
          condicion: '',
          estado_laboral: (iEstLab >= 0 ? flatText(row[iEstLab]) : '') || 'Activo',
          importe_validado: montoStr ? 1 : 0,
        });
      }
      peopleImported++;
    });
  }

  if (wb.Sheets['Asistencia_Marcas'] && !options.skipAutoAttendance) {
    const matcher = buildPayMatcher(db, pid);
    const all = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Asistencia_Marcas'], { header: 1 });
    const headers = (all[0] || []).map((h) => normLoose(cellText(h)));
    const col = (name: string) => headers.findIndex((h) => h === name || h.includes(name));
    const iEmp = col('empresa');
    const iDni = col('dni');
    const iTrab = col('trabajador');
    const iFecha = col('fecha');
    const iM1 = headers.indexOf('m1');
    const iM2 = headers.indexOf('m2');
    const iM3 = headers.indexOf('m3');
    const iM4 = headers.indexOf('m4');
    const iRef = col('refrigerio');
    const iEst = col('estado');
    const iConf = col('confirmado');
    const iNoc = col('nocturno');
    const iNota = col('nota');

    all.slice(1).forEach((row, idx) => {
      if (!row.some((c) => flatText(c) !== '')) return;
      const rowNum = idx + 2;
      const dni = iDni >= 0 ? normalizeDni8(row[iDni]).dni : '';
      const trab = iTrab >= 0 ? flatText(row[iTrab]) : '';
      const emp = iEmp >= 0 ? flatText(row[iEmp]) : '';
      const dateInfo = normalizeAttendanceDate(iFecha >= 0 ? row[iFecha] : '', period.anio, periodMonth);
      if (!dateInfo.date) {
        rowErrors.push(`Asistencia fila ${rowNum}: fecha inválida`);
        return;
      }

      // Resolve preferring exact (empresa, dni)
      let payId: string | null = null;
      if (emp && dni) {
        const hit = db.pays.find((p) => {
          if (p.periodo !== pid || p.eliminado || norm(p.empresa) !== norm(emp)) return false;
          const per = db.people.find((x) => x.id === p.persona);
          return per && normalizeDni8(per.dni).dni === dni;
        });
        if (hit) payId = hit.id;
      }
      if (!payId) {
        payId = matcher.resolve({ dni, name: trab });
      }
      if (!payId) {
        rowErrors.push(`Asistencia fila ${rowNum}: trabajador no encontrado (${dni || trab})`);
        return;
      }

      const rawMarks = [iM1, iM2, iM3, iM4]
        .filter((i) => i >= 0)
        .flatMap((i) => extractTimeMarks(row[i]));
      const rawStatus = iEst >= 0 ? flatText(row[iEst]) : 'Marcado';
      const status: AttendanceStatus = /inas|falta/i.test(rawStatus)
        ? 'Inasistencia'
        : /desc/i.test(rawStatus)
          ? 'Descanso'
          : /perm/i.test(rawStatus)
            ? 'Permiso'
            : /camp/i.test(rawStatus)
              ? 'Campo'
              : /viaj/i.test(rawStatus)
                ? 'Viaje'
                : 'Marcado';
      const overnight = iNoc >= 0 && /^(si|1|true)$/i.test(norm(row[iNoc]));
      const confirmed = iConf >= 0 && /^(si|1|true|aprobado)$/i.test(norm(row[iConf]));
      const breakMin = iRef >= 0 && flatText(row[iRef]) !== '' ? Number(row[iRef]) || 0 : 0;
      const note = iNota >= 0 ? flatText(row[iNota]) : '';

      try {
        saveAttendance(db, {
          payId,
          date: dateInfo.date,
          marks: rawMarks,
          breakMin,
          expected: 480,
          status,
          approved: confirmed && (rawMarks.length >= 2 || status === 'Inasistencia'),
          overnight,
          manual: status === 'Inasistencia' ? 0 : null,
          note,
          replace: true,
        });
        attImported++;
      } catch (err) {
        rowErrors.push(`Asistencia fila ${rowNum}: ${err instanceof Error ? err.message : String(err)}`);
      }
    });
  }

  if (rowErrors.length > 0 && peopleImported === 0 && attImported === 0) {
    throw new Error(rowErrors.slice(0, 5).join(' | '));
  }

  addAudit(db, 'Importación formato plano', `${peopleImported} personal · ${attImported} marcas · ${rowErrors.length} avisos`);
  return `${peopleImported} registro(s) de personal y ${attImported} marca(s) importados${
    rowErrors.length > 0 ? ` (${rowErrors.length} fila(s) omitidas: ${rowErrors[0]})` : ''
  }.`;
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

  if (isFlatExportWorkbook(wb)) {
    return importFlatWorkbook(db, wb, pid, options);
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

  const datePref = options.dateFormatPreference || 'DMY';
  const workerNotes = collectOriginalWorkerNotes(wb, info.sheetName);

  for (const { rowNum, cells, formulas } of info.rows) {
    const dni = normalizeDni8(cells[4]).dni;
    let apellidos = flatText(cells[2]);
    let nombres = flatText(cells[3]);
    if (options.fixSwappedNames && looksSwappedName(apellidos, nombres)) {
      const tmp = apellidos;
      apellidos = nombres;
      nombres = tmp;
    }

    let person = db.people.find(
      (p) => dni && normalizeDni8(p.dni).dni === dni && normLoose(p.apellidos) === normLoose(apellidos) && normLoose(p.nombres) === normLoose(nombres)
    );
    if (!person && dni) {
      person = db.people.find((p) => normalizeDni8(p.dni).dni === dni);
    }
    if (!person) {
      person = { id: uid(), dni, apellidos, nombres };
      db.people.push(person);
    }

    const bankParsed = splitBankCellData(
      cellText(cells[14]),
      cellText(cells[15]),
      cellText(cells[16]),
      '',
      cellText(cells[17])
    );
    const fechaIngreso = normalizeMixedDateStr(cells[8], datePref);
    const banco: BankDetails = {
      'Fecha de ingreso': fechaIngreso.iso || cellText(cells[8]),
      BCP: cellText(cells[14]),
      Interbank: cellText(cells[15]),
      BBVA: cellText(cells[16]),
      CCI: bankParsed.cci,
      Moneda: bankParsed.moneda,
    };

    const fullNorm = normLoose(`${apellidos} ${nombres}`);
    const matchedNote = workerNotes.entries.find((wn) => {
      const hn = normLoose(wn.workerHint);
      return hn && (fullNorm.includes(hn) || hn.includes(normLoose(apellidos)));
    });
    if (matchedNote) {
      const prof = db.profiles.find((f) => f.persona === person!.id);
      if (prof) {
        if (!prof.observaciones.includes(matchedNote.note)) {
          prof.observaciones = [prof.observaciones, matchedNote.note].filter(Boolean).join(' · ');
        }
      } else {
        db.profiles.push({ persona: person.id, nacimiento: '', observaciones: matchedNote.note });
      }
    }

    const numCell = (val: string | number | null, fallback = '') => {
      if (val === null || val === undefined || val === '') return fallback;
      try {
        return String(dec(val));
      } catch {
        return flatText(val);
      }
    };

    const id = uid();
    db.pays.push({
      id,
      periodo: pid,
      persona: person.id,
      empresa: flatText(cells[1]),
      regimen: flatText(cells[5]),
      cargo: flatText(cells[6]),
      proyecto: flatText(cells[7]),
      sueldo: numCell(cells[9], ''),
      descuento: numCell(cells[10], '0'),
      extra: numCell(cells[11], '0'),
      monto: numCell(cells[12], ''),
      estado: flatText(cells[13]) || 'Pendiente',
      datos: JSON.stringify({ fila: rowNum, original: cells, formulas, banco }),
      regla: '',
      eliminado: 0,
      vinculo: id,
      condicion: '',
      estado_laboral: flatText(cells[18]),
      importe_validado: 0,
    });
  }

  let attMsg = '';
  if (info.attendanceSheets.length > 0 && !options.skipAutoAttendance) {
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

export function buildRosterCandidatesForPreview(
  db: AppDatabase,
  buffer: ArrayBuffer,
  pid: number | null,
  options: { fixSwappedNames?: boolean; replaceExisting?: boolean } = {}
): RosterCandidate[] {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true, cellFormula: true });
  const list: RosterCandidate[] = [];
  const seenKey = new Set<string>();

  const pushCandidate = (c: RosterCandidate) => {
    const key = `${norm(c.empresa)}::${c.dni || normLoose(c.fullName)}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    list.push(c);
  };

  // 1) Extract from workbook payroll if it carries payroll rows
  const info = inspectWorkbook(buffer);
  if (info.kind === 'original') {
    for (const { rowNum, cells } of info.rows) {
      const dni = normalizeDni8(cells[4]).dni;
      let apellidos = flatText(cells[2]);
      let nombres = flatText(cells[3]);
      if (options.fixSwappedNames && looksSwappedName(apellidos, nombres)) {
        const tmp = apellidos;
        apellidos = nombres;
        nombres = tmp;
      }
      const fullName = `${apellidos} ${nombres}`.trim();
      if (!fullName && !dni) continue;
      pushCandidate({
        id: `__preview_orig_${rowNum}`,
        dni,
        apellidos,
        nombres,
        fullName,
        empresa: flatText(cells[1]),
        regimen: flatText(cells[5]),
      });
    }
  } else if (info.kind === 'flat' && wb.Sheets['Personal']) {
    const all = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Personal'], { header: 1 });
    const headers = (all[0] || []).map((h) => normLoose(cellText(h)));
    const col = (name: string) => headers.findIndex((h) => h === name || h.includes(name));
    const iEmp = col('empresa');
    const iAp = col('apellidos');
    const iNom = col('nombres');
    const iDni = col('dni');
    const iReg = col('regimen');
    all.slice(1).forEach((row, idx) => {
      if (!row.some((c) => flatText(c) !== '')) return;
      const apellidos = iAp >= 0 ? flatText(row[iAp]) : '';
      const nombres = iNom >= 0 ? flatText(row[iNom]) : '';
      const dni = iDni >= 0 ? normalizeDni8(row[iDni]).dni : '';
      const fullName = `${apellidos} ${nombres}`.trim();
      if (!fullName && !dni) return;
      pushCandidate({
        id: `__preview_flat_${idx}`,
        dni,
        apellidos,
        nombres,
        fullName,
        empresa: iEmp >= 0 ? flatText(row[iEmp]) : 'GPI',
        regimen: iReg >= 0 ? flatText(row[iReg]) : 'Planilla',
      });
    });
  } else if (info.kind === 'template' && wb.Sheets['Personal'] && wb.Sheets['Vinculos']) {
    const pRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Personal'], { header: 1 }).slice(1);
    const vRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Vinculos'], { header: 1 }).slice(1);
    const pMap = new Map<string, { apellidos: string; nombres: string; dni: string }>();
    for (const r of pRows) {
      const [id, last, first, dni] = r.map(cellText);
      if (id) pMap.set(id, { apellidos: last, nombres: first, dni: normalizeDni8(dni).dni });
    }
    for (const r of vRows) {
      const [link, pidCode, emp, reg] = r.map(cellText);
      const per = pMap.get(pidCode);
      if (!link || !per) continue;
      pushCandidate({
        id: `__preview_v3_${link}`,
        dni: per.dni,
        apellidos: per.apellidos,
        nombres: per.nombres,
        fullName: `${per.apellidos} ${per.nombres}`.trim(),
        empresa: emp,
        regimen: reg,
        vinculo: link,
      });
    }
  }

  // 2) Merge existing active period workers if applicable (e.g. attendance-only import or combining)
  if (pid && (!options.replaceExisting || info.kind === 'attendance')) {
    for (const p of db.pays.filter((x) => x.periodo === pid && !x.eliminado)) {
      const per = db.people.find((x) => x.id === p.persona);
      if (!per) continue;
      pushCandidate({
        id: p.id,
        dni: normalizeDni8(per.dni).dni,
        apellidos: per.apellidos,
        nombres: per.nombres,
        fullName: `${per.apellidos} ${per.nombres}`.trim(),
        empresa: p.empresa,
        regimen: p.regimen,
        vinculo: p.vinculo || p.id,
      });
    }
  }

  return list.sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export function recomputeScheduleGroupHours(
  group: DetectedScheduleGroup,
  options: {
    refrigerioMin?: number;
    umbralJornadaMin?: number;
    corteMadrugadaMin?: number;
    autoApproveComplete?: boolean;
  } = {}
): DetectedScheduleGroup {
  const refMin = options.refrigerioMin ?? 60;
  const umbralMin = options.umbralJornadaMin ?? 360;
  const corteMin = options.corteMadrugadaMin ?? 360;
  const autoApprove = options.autoApproveComplete ?? true;

  const diasDict: Record<string, string[]> = {};
  const nocturnoDays = new Set<number>();
  for (const e of group.entries) {
    if (e.status === 'Marcado' && e.marks.length > 0) {
      const dayNum = Number(e.date.split('-')[2]);
      if (Number.isInteger(dayNum)) {
        diasDict[String(dayNum)] = e.marks;
        if (e.overnight) nocturnoDays.add(dayNum);
      }
    }
  }

  const calc = calcularHorasMensuales(diasDict, {
    refrigerioMin: refMin,
    umbralJornadaMin: umbralMin,
    corteMadrugadaMin: corteMin,
    nocturnoDays,
  });
  const byDay = new Map(calc.dias.map((d) => [d.dia, d]));

  let okDays = 0;
  let reviewDays = 0;
  let absentDays = 0;
  let restDays = 0;
  let overnightDays = 0;
  let netasMinTotal = 0;

  const nextEntries: DetectedScheduleEntry[] = group.entries.map((e) => {
    const dayNum = Number(e.date.split('-')[2]);
    if (e.status === 'Inasistencia') {
      absentDays++;
      return {
        ...e,
        brutasMin: 0,
        netasMin: 0,
        approved: autoApprove ? true : e.approved,
        calcStatus: 'INASISTENCIA' as const,
        calcNote: e.note || 'Inasistencia',
      };
    }
    if (e.status !== 'Marcado') {
      restDays++;
      const mins = e.manual ?? (e.expected ?? 480);
      netasMinTotal += mins;
      return {
        ...e,
        brutasMin: mins,
        netasMin: mins,
        approved: autoApprove ? true : e.approved,
        calcStatus: 'OTRO' as const,
        calcNote: e.note || e.status,
      };
    }

    const breakdown = byDay.get(dayNum);
    if (breakdown) {
      if (breakdown.estado === 'REVISAR' || breakdown.estado === 'ERROR') {
        reviewDays++;
        return {
          ...e,
          brutasMin: breakdown.brutasMin,
          netasMin: breakdown.netasMin,
          approved: false,
          calcStatus: breakdown.estado,
          calcNote: breakdown.nota,
        };
      }
      if (breakdown.estado === 'ABSORBIDO_NOCTURNO') {
        return {
          ...e,
          brutasMin: 0,
          netasMin: 0,
          approved: autoApprove ? true : e.approved,
          calcStatus: 'ABSORBIDO_NOCTURNO',
          calcNote: breakdown.nota,
        };
      }
      okDays++;
      if (breakdown.estado === 'NOCTURNO') overnightDays++;
      netasMinTotal += breakdown.netasMin;
      return {
        ...e,
        breakMin: breakdown.refrigerioAplicadoMin,
        overnight: breakdown.nocturno || e.overnight,
        brutasMin: breakdown.brutasMin,
        netasMin: breakdown.netasMin,
        approved: autoApprove ? true : e.approved,
        calcStatus: breakdown.estado,
        calcNote: breakdown.nota,
      };
    }

    // Manual hours without HH:MM punch marks -> flag for review unless manual hours already set
    if (e.manual !== null && e.manual > 0) {
      reviewDays++;
      netasMinTotal += e.manual;
      return {
        ...e,
        brutasMin: e.manual,
        netasMin: e.manual,
        approved: false,
        calcStatus: 'REVISAR' as const,
        calcNote: e.note || 'Sin hora exacta de reloj (por revisar)',
      };
    }

    reviewDays++;
    return {
      ...e,
      brutasMin: 0,
      netasMin: 0,
      approved: false,
      calcStatus: 'REVISAR' as const,
      calcNote: 'Marcaciones incompletas',
    };
  });

  return {
    ...group,
    entries: nextEntries.sort((a, b) => a.date.localeCompare(b.date)),
    summary: {
      totalDays: nextEntries.length,
      okDays,
      reviewDays,
      absentDays,
      restDays,
      overnightDays,
      netasMin: netasMinTotal,
      netasLabel: durationLabel(netasMinTotal),
    },
  };
}

export interface SheetOcrImageResult {
  es_horario?: boolean;
  no_reloj: number | null;
  nombre_reloj: string;
  dias: Record<string, string[]>;
  faltas_explicitas: number[];
  dudas: { dia: number; motivo: string }[];
}

async function normalizeImageDataUrlForOcr(dataUrl: string, mimeType: string): Promise<string> {
  if (
    mimeType === 'image/png' ||
    mimeType === 'image/jpeg' ||
    mimeType === 'image/webp' ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return dataUrl;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width || 800;
        canvas.height = img.naturalHeight || img.height || 300;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/png'));
          return;
        }
      } catch {
        // fallback to original dataUrl
      }
      resolve(dataUrl);
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

async function defaultBrowserOcrImageFn(params: {
  dataUrl: string;
  mimeType: string;
  sheetName: string;
  monthLabel: string;
  year: number;
}): Promise<SheetOcrImageResult | null> {
  const normalizedUrl = await normalizeImageDataUrlForOcr(params.dataUrl, params.mimeType);

  const isFileProtocol =
    typeof window !== 'undefined' && window.location && window.location.protocol === 'file:';

  if (typeof window !== 'undefined' && window.electronWindow?.ocrAttendance) {
    try {
      const ipcRes = await window.electronWindow.ocrAttendance({
        dataUrl: normalizedUrl,
        monthLabel: params.monthLabel,
        year: params.year,
      });
      if (ipcRes && !('unavailable' in ipcRes && ipcRes.unavailable)) {
        return ipcRes as unknown as SheetOcrImageResult;
      }
    } catch {
      // Fall back to local OCR below
    }
  }

  if (!isFileProtocol && typeof fetch !== 'undefined') {
    try {
      const res = await fetch('/api/ocr/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dataUrl: normalizedUrl,
          monthLabel: params.monthLabel,
          year: params.year,
        }),
      });
      if (res.ok) {
        const payload = (await res.json()) as SheetOcrImageResult & { error?: string };
        return payload;
      }
    } catch {
      // Network/offline/"Failed to fetch": seamlessly use local on-device OCR
    }
  }

  // Offline / Electron desktop / fallback local OCR via Tesseract.js (never fails with Failed to fetch)
  if (typeof document !== 'undefined') {
    try {
      return await scanBiometricStripLocal(normalizedUrl);
    } catch {
      // Even if image decoding fails, return null cleanly so tab image can still be manually reviewed
    }
  }

  return null;
}

export async function scanWorkbookSchedulesAsync(
  db: AppDatabase,
  buffer: ArrayBuffer,
  pid: number | null,
  options: {
    targetYear: number;
    targetMonth: string;
    fixSwappedNames?: boolean;
    replaceExisting?: boolean;
    refrigerioMin?: number;
    umbralJornadaMin?: number;
    corteMadrugadaMin?: number;
    defaultExpected?: number;
    autoApproveComplete?: boolean;
    enableImageOcr?: boolean;
    ocrImageFn?: (params: {
      dataUrl: string;
      mimeType: string;
      sheetName: string;
      monthLabel: string;
      year: number;
    }) => Promise<SheetOcrImageResult | null>;
  },
  onProgress?: (p: { index: number; total: number; sheetName: string; stage: string }) => void
): Promise<WorkbookScheduleScanResult> {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true, cellFormula: true });
  const sheetImages = extractEmbeddedSheetImages(buffer);
  const roster = buildRosterCandidatesForPreview(db, buffer, pid, {
    fixSwappedNames: options.fixSwappedNames,
    replaceExisting: options.replaceExisting,
  });

  const periodYear = options.targetYear;
  const periodMonth = MONTHS.indexOf(options.targetMonth as (typeof MONTHS)[number]) + 1;
  const defaultBreak = options.refrigerioMin ?? 60;
  const defaultExpected = options.defaultExpected ?? 480;
  const enableImageOcr = options.enableImageOcr ?? true;
  const ocrFn = options.ocrImageFn || defaultBrowserOcrImageFn;

  const skipSheets = new Set([
    'Guia',
    'Periodo',
    'Personal',
    'Vinculos',
    'Justificaciones',
    'Calendario',
    'Liquidacion',
    'Leeme',
    'Asistencia_Resumen',
    'Catalogo_Personal',
    'Guia_QR_Dueno',
  ]);

  let mainPayrollSheetName = wb.SheetNames.includes('Noviembre') ? 'Noviembre' : '';
  if (!mainPayrollSheetName) {
    for (const n of wb.SheetNames) {
      const wsCandidate = wb.Sheets[n];
      if (wsCandidate?.['E6'] && norm(wsCandidate['E6'].v) === 'dni') {
        mainPayrollSheetName = n;
        break;
      }
    }
  }

  const rawGroups = new Map<
    string,
    {
      groupKey: string;
      sheetName: string;
      rawLabel: string;
      altName: string;
      rawDni: string;
      rawLink: string;
      formatLabel: string;
      sourceKind: 'cells' | 'image_ocr';
      previewImageUrl?: string;
      ocrDudas?: { dia: number; motivo: string }[];
      outOfPeriodCount: number;
      entryMap: Map<string, Omit<DetectedScheduleEntry, 'brutasMin' | 'netasMin' | 'calcStatus' | 'calcNote'>>;
    }
  >();

  const outOfPeriodDates = new Set<string>();
  const scheduleSheets: string[] = [];
  const scannedSheets: string[] = [];
  const ocrErrors: string[] = [];
  let ocrImagesScanned = 0;

  const ensureGroup = (
    sheetName: string,
    rawLabel: string,
    rawDni: string,
    rawLink: string,
    formatLabel: string,
    extra: {
      altName?: string;
      sourceKind?: 'cells' | 'image_ocr';
      previewImageUrl?: string;
      ocrDudas?: { dia: number; motivo: string }[];
    } = {}
  ) => {
    const cleanLabel = rawLabel.trim() || `Hoja "${sheetName}"`;
    const key = `${sheetName}::${normLoose(rawDni || rawLink || cleanLabel)}`;
    let grp = rawGroups.get(key);
    if (!grp) {
      grp = {
        groupKey: key,
        sheetName,
        rawLabel: cleanLabel,
        altName: extra.altName || '',
        rawDni: rawDni.trim(),
        rawLink: rawLink.trim(),
        formatLabel,
        sourceKind: extra.sourceKind || 'cells',
        previewImageUrl: extra.previewImageUrl,
        ocrDudas: extra.ocrDudas,
        outOfPeriodCount: 0,
        entryMap: new Map(),
      };
      rawGroups.set(key, grp);
    }
    return grp;
  };

  const addDay = (
    grp: ReturnType<typeof ensureGroup>,
    date: string,
    marks: string[],
    status: AttendanceStatus,
    manual: number | null,
    note: string,
    overnight = false
  ) => {
    const prev = grp.entryMap.get(date);
    if (!prev) {
      grp.entryMap.set(date, {
        date,
        marks,
        breakMin: defaultBreak,
        expected: defaultExpected,
        status,
        overnight,
        approved: false,
        manual,
        note,
      });
      return;
    }
    const mergedMarks = Array.from(new Set([...prev.marks, ...marks])).sort();
    prev.marks = mergedMarks;
    if (mergedMarks.length > 0) prev.status = 'Marcado';
    else if (prev.status === 'Pendiente' && status !== 'Pendiente') prev.status = status;
    if (note && !prev.note.includes(note)) {
      prev.note = [prev.note, note].filter(Boolean).join(' · ');
    }
  };

  const totalSheets = wb.SheetNames.length;
  for (let idx = 0; idx < totalSheets; idx++) {
    const sheetName = wb.SheetNames[idx];
    scannedSheets.push(sheetName);
    onProgress?.({
      index: idx + 1,
      total: totalSheets,
      sheetName,
      stage: `Analizando hoja ${idx + 1} de ${totalSheets}: "${sheetName}"...`,
    });
    // Yield to browser paint loop so the analyzing progress bar renders smoothly per sheet
    if (typeof window !== 'undefined') {
      await new Promise((r) => window.setTimeout(r, 12));
    }

    if (skipSheets.has(sheetName)) continue;
    const ws = wb.Sheets[sheetName];
    const imgs = sheetImages.get(sheetName) || [];
    const rows = ws ? XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 }) : [];
    if (rows.length === 0 && imgs.length === 0) continue;

    const sheetHint = extractSheetWorkerHint(sheetName, rows);
    let foundInSheet = false;

    // 1) Stacked ZKTeco blocks
    let zktecoBlocks = 0;
    for (let r = 0; r < rows.length; r++) {
      const rowText = (rows[r] || []).map(cellText).join(' ');
      const blockMatch =
        /(?:no|id|cod(?:igo)?|dni)\s*[:.]\s*([^\s|]+).*?(?:name|nombre|trabajador)\s*[:.]\s*(.+?)(?:\s+(?:dept|area|cargo|dpto)\s*[:.]|$)/i.exec(
          rowText
        );
      if (!blockMatch) continue;
      const rawId = blockMatch[1].trim();
      const rawName = blockMatch[2].trim();

      let dayHeaderIdx = -1;
      const dayColList: { colIdx: number; day: number }[] = [];
      for (let k = r + 1; k < Math.min(rows.length, r + 8); k++) {
        const candidateRow = rows[k] || [];
        const foundDays: { colIdx: number; day: number }[] = [];
        candidateRow.forEach((cell, cIdx) => {
          const t = cellText(cell);
          if (/^([1-9]|[12]\d|3[01])$/.test(t)) foundDays.push({ colIdx: cIdx, day: Number(t) });
        });
        if (foundDays.length >= 5) {
          dayHeaderIdx = k;
          dayColList.push(...foundDays);
          break;
        }
      }
      if (dayHeaderIdx < 0) continue;
      zktecoBlocks++;
      foundInSheet = true;

      const timeRowsAbove = rows.slice(r + 1, dayHeaderIdx);
      const timeRowsBelow: unknown[][] = [];
      for (let k = dayHeaderIdx + 1; k < Math.min(rows.length, dayHeaderIdx + 10); k++) {
        const txt = (rows[k] || []).map(cellText).join(' ');
        if (/(?:no|id|dni)\s*[:.]/i.test(txt)) break;
        if (extractTimeMarks(txt).length > 0 || (rows[k] || []).some((c) => parseAttendanceCellToken(c, defaultExpected) !== null)) {
          timeRowsBelow.push(rows[k] || []);
        } else if (timeRowsBelow.length > 0) {
          break;
        }
      }
      const scanRows = timeRowsAbove.some((tr) => tr.some((c) => extractTimeMarks(c).length > 0))
        ? timeRowsAbove
        : timeRowsBelow;

      const grp = ensureGroup(sheetName, rawName || rawId, /^\d{6,9}$/.test(rawId) ? rawId : '', rawId, 'Reporte biométrico', {
        altName: sheetHint.name,
      });
      for (const { colIdx, day } of dayColList) {
        const dateStr = validateCalendarDate(periodYear, periodMonth, day);
        if (!dateStr) continue;
        const marks: string[] = [];
        let tok: ReturnType<typeof parseAttendanceCellToken> = null;
        for (const tr of scanRows) {
          const m = extractTimeMarks(tr[colIdx]);
          if (m.length > 0) marks.push(...m);
          else if (!tok) tok = parseAttendanceCellToken(tr[colIdx], defaultExpected);
        }
        if (marks.length === 0 && !tok) continue;
        addDay(
          grp,
          dateStr,
          marks,
          marks.length > 0 ? 'Marcado' : tok!.status,
          marks.length > 0 ? null : tok!.manual,
          tok?.note || `Bloque biométrico (${sheetName})`
        );
      }
    }
    if (zktecoBlocks > 0) {
      scheduleSheets.push(sheetName);
      continue;
    }

    // 2) Header-based matrix or tabular schedule
    const header = findSheetHeaderMatch(rows, true);
    if (header) {
      const { headerRowIdx, colMap, markCols, dayCols } = header;
      const hasExplicitWorkerCols =
        colMap.dni !== undefined || colMap.name !== undefined || colMap.link !== undefined || colMap.lastName !== undefined;

      // Avoid matching the main payroll sheet unless it actually has >=5 day columns
      const isLikelyMainPayrollOnly =
        dayCols.length < 5 && colMap.date === undefined && colMap.datetime === undefined;

      if (!isLikelyMainPayrollOnly) {
        if (dayCols.length >= 5) {
          if (!hasExplicitWorkerCols) {
            const grp = ensureGroup(
              sheetName,
              sheetHint.name || sheetName,
              sheetHint.dni,
              '',
              'Matriz por trabajador'
            );
            for (const dc of dayCols) {
              const dateStr = dc.dateStr || validateCalendarDate(periodYear, periodMonth, dc.day);
              if (!dateStr) continue;
              const [yS, mS] = dateStr.split('-').map(Number);
              if (yS !== periodYear || mS !== periodMonth) {
                grp.outOfPeriodCount++;
                outOfPeriodDates.add(dateStr);
                continue;
              }
              const dayMarks: string[] = [];
              let firstToken: ReturnType<typeof parseAttendanceCellToken> = null;
              for (let r = headerRowIdx + 1; r < Math.min(rows.length, headerRowIdx + 12); r++) {
                const cellVal = rows[r]?.[dc.colIdx];
                const m = extractTimeMarks(cellVal);
                if (m.length > 0) dayMarks.push(...m);
                else if (!firstToken) firstToken = parseAttendanceCellToken(cellVal, defaultExpected);
              }
              if (dayMarks.length === 0 && !firstToken) continue;
              foundInSheet = true;
              addDay(
                grp,
                dateStr,
                dayMarks,
                dayMarks.length > 0 ? 'Marcado' : firstToken!.status,
                dayMarks.length > 0 ? null : firstToken!.manual,
                firstToken?.note || `Hoja "${sheetName}"`
              );
            }
          } else {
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
              const grp = ensureGroup(
                sheetName,
                nameVal || dniVal || linkVal,
                dniVal,
                linkVal,
                'Matriz mensual'
              );
              for (const dc of dayCols) {
                const dateStr = dc.dateStr || validateCalendarDate(periodYear, periodMonth, dc.day);
                if (!dateStr) continue;
                const [yS, mS] = dateStr.split('-').map(Number);
                if (yS !== periodYear || mS !== periodMonth) {
                  grp.outOfPeriodCount++;
                  outOfPeriodDates.add(dateStr);
                  continue;
                }
                const parsedCell = parseAttendanceCellToken(row[dc.colIdx], defaultExpected);
                if (!parsedCell) continue;
                foundInSheet = true;
                addDay(
                  grp,
                  dateStr,
                  parsedCell.marks,
                  parsedCell.status,
                  parsedCell.manual,
                  parsedCell.note || `Hoja "${sheetName}"`
                );
              }
            }
          }
        } else {
          // Tabular day rows
          for (let r = headerRowIdx + 1; r < rows.length; r++) {
            const row = rows[r] || [];
            if (!row.some((c) => cellText(c) !== '')) continue;
            const linkVal = colMap.link !== undefined ? cellText(row[colMap.link]) : '';
            const dniVal = (colMap.dni !== undefined ? cellText(row[colMap.dni]) : '') || sheetHint.dni;
            const nameVal =
              (colMap.name !== undefined
                ? cellText(row[colMap.name])
                : [
                    colMap.lastName !== undefined ? cellText(row[colMap.lastName]) : '',
                    colMap.firstName !== undefined ? cellText(row[colMap.firstName]) : '',
                  ]
                    .filter(Boolean)
                    .join(' ')) || sheetHint.name || sheetName;
            const dateRaw = colMap.datetime !== undefined ? row[colMap.datetime] : row[colMap.date];
            const { date: dateStr, embeddedTimes } = normalizeAttendanceDate(dateRaw, periodYear, periodMonth);
            if (!dateStr) continue;
            const [yS, mS] = dateStr.split('-').map(Number);
            if (yS !== periodYear || mS !== periodMonth) {
              outOfPeriodDates.add(dateStr);
              const grp = ensureGroup(sheetName, nameVal, dniVal, linkVal, 'Tabla diaria');
              grp.outOfPeriodCount++;
              continue;
            }
            const rawMarks = [...embeddedTimes];
            if (colMap.marks !== undefined) rawMarks.push(...extractTimeMarks(row[colMap.marks]));
            for (const mc of markCols) rawMarks.push(...extractTimeMarks(row[mc]));
            const rawStatusCell = colMap.status !== undefined ? row[colMap.status] : '';
            const rawMarksCell = colMap.marks !== undefined ? row[colMap.marks] : '';
            const rawStatus = cellText(rawStatusCell);
            const inferredToken =
              parseAttendanceCellToken(rawStatusCell, defaultExpected) ||
              (rawMarks.length === 0
                ? parseAttendanceCellToken(rawMarksCell, defaultExpected) ||
                  markCols.map((mc) => parseAttendanceCellToken(row[mc], defaultExpected)).find(Boolean) ||
                  null
                : null);
            const validStatuses: AttendanceStatus[] = [
              'Marcado', 'Inasistencia', 'Descanso', 'Permiso', 'Campo', 'Viaje', 'Pendiente',
            ];
            const matchedStatus: AttendanceStatus =
              validStatuses.find((st) => norm(st) === norm(rawStatus)) ||
              inferredToken?.status ||
              'Marcado';
            if (rawMarks.length === 0 && !inferredToken && matchedStatus === 'Marcado') continue;
            foundInSheet = true;
            const grp = ensureGroup(sheetName, nameVal, dniVal, linkVal, 'Tabla de horarios');
            const manStr = colMap.manual !== undefined ? cellText(row[colMap.manual]) : '';
            const manNum =
              manStr !== '' && Number.isFinite(Number(manStr))
                ? Number(manStr)
                : rawMarks.length === 0
                  ? (inferredToken?.manual ?? null)
                  : null;
            const nightStr = colMap.overnight !== undefined ? cellText(row[colMap.overnight]) : '';
            const overnight = norm(nightStr) === 'si' || norm(nightStr) === '1' || norm(nightStr) === 'true';
            const noteVal = (colMap.note !== undefined ? cellText(row[colMap.note]) : '') || inferredToken?.note || '';
            addDay(
              grp,
              dateStr,
              matchedStatus === 'Inasistencia' ? [] : rawMarks,
              matchedStatus,
              manNum,
              noteVal || `Hoja "${sheetName}"`,
              overnight
            );
          }
        }
      }
      if (foundInSheet) {
        scheduleSheets.push(sheetName);
        continue;
      }
    }

    // 3) Loose schedule fallback for worker-named tabs like "Marcos" or "Jorge"
    const looseRows = parseLooseScheduleRows(rows, periodYear, periodMonth, sheetName, sheetHint, defaultExpected);
    if (looseRows.length >= 2) {
      foundInSheet = true;
      scheduleSheets.push(sheetName);
      const grp = ensureGroup(
        sheetName,
        sheetHint.name || sheetName,
        sheetHint.dni,
        '',
        'Hoja individual de horario'
      );
      for (const lr of looseRows) {
        addDay(grp, lr.date, lr.marks, lr.status, lr.manual, lr.note);
      }
      continue;
    }

    // 4) Embedded image OCR fallback (e.g. ZKTeco / biometric PNG screenshots pasted into worker tabs)
    if (enableImageOcr && !foundInSheet && imgs.length > 0 && sheetName !== mainPayrollSheetName) {
      let sheetHadOcrSchedule = false;
      for (let imgIdx = 0; imgIdx < imgs.length; imgIdx++) {
        const img = imgs[imgIdx];
        ocrImagesScanned++;
        onProgress?.({
          index: idx + 1,
          total: totalSheets,
          sheetName,
          stage: `Leyendo imagen en hoja "${sheetName}" (${imgIdx + 1}/${imgs.length}) con OCR...`,
        });
        try {
          const ocrRes = await ocrFn({
            dataUrl: img.dataUrl,
            mimeType: img.mimeType,
            sheetName,
            monthLabel: options.targetMonth,
            year: periodYear,
          });
          if (ocrRes && ocrRes.es_horario === false) continue;

          const dayEntries = ocrRes ? Object.entries(ocrRes.dias || {}) : [];
          const absentDaysList =
            ocrRes && Array.isArray(ocrRes.faltas_explicitas) ? ocrRes.faltas_explicitas : [];
          const tabHint = sheetHint.name || sheetName;
          const isNamedWorkerTab =
            !GENERIC_SHEET_WORDS.has(norm(tabHint)) || isLikelyAttendanceSheetName(sheetName);
          if (dayEntries.length === 0 && absentDaysList.length === 0 && !isNamedWorkerTab) {
            continue;
          }

          sheetHadOcrSchedule = true;
          const ocrName = (ocrRes?.nombre_reloj || '').trim();
          const displayLabel =
            ocrName && normLoose(ocrName) !== normLoose(tabHint)
              ? `${ocrName} (Hoja "${sheetName}")`
              : ocrName || tabHint;
          const clockId =
            ocrRes?.no_reloj !== null && ocrRes?.no_reloj !== undefined ? String(ocrRes.no_reloj) : '';

          const dudas = Array.isArray(ocrRes?.dudas) ? [...ocrRes.dudas] : [];
          if (dayEntries.length === 0 && absentDaysList.length === 0) {
            dudas.push({
              dia: 1,
              motivo:
                'Captura detectada en la hoja. Revisa la imagen y agrega los días o faltas manualmente si el reloj tiene fuente borrosa.',
            });
          }

          const grp = ensureGroup(
            sheetName,
            displayLabel,
            sheetHint.dni,
            clockId,
            dayEntries.length > 0 || absentDaysList.length > 0
              ? 'Captura biométrica OCR en Excel'
              : 'Captura en Excel (revisión manual)',
            {
              altName: tabHint,
              sourceKind: 'image_ocr',
              previewImageUrl: img.dataUrl,
              ocrDudas: dudas,
            }
          );

          for (const [dayKey, rawMarks] of dayEntries) {
            const dNum = Number(dayKey);
            const dateStr = validateCalendarDate(periodYear, periodMonth, dNum);
            if (!dateStr) continue;
            const marks = Array.from(
              new Set(rawMarks.map((m) => normalizeTimeStr(m)).filter(Boolean) as string[])
            );
            if (marks.length === 0) continue;
            addDay(grp, dateStr, marks, 'Marcado', null, `OCR desde "${sheetName}"`);
          }

          for (const absDay of absentDaysList) {
            const dateStr = validateCalendarDate(periodYear, periodMonth, absDay);
            if (!dateStr) continue;
            if (!grp.entryMap.has(dateStr)) {
              addDay(grp, dateStr, [], 'Inasistencia', 0, `Falta detectada por OCR en "${sheetName}"`);
            }
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          ocrErrors.push(`Hoja "${sheetName}": ${msg}`);
        }
      }
      if (sheetHadOcrSchedule) {
        scheduleSheets.push(sheetName);
      }
    }
  }

  onProgress?.({
    index: totalSheets,
    total: totalSheets,
    sheetName: '',
    stage: 'Buscando coincidencias y calculando jornadas...',
  });

  const groups: DetectedScheduleGroup[] = [];
  for (const grp of rawGroups.values()) {
    if (grp.entryMap.size === 0 && !(grp.sourceKind === 'image_ocr' && grp.previewImageUrl)) continue;
    const matchRes = rankRosterMatches(
      { link: grp.rawLink, dni: grp.rawDni, name: grp.rawLabel, altName: grp.altName },
      roster
    );
    const baseGroup: DetectedScheduleGroup = {
      groupKey: grp.groupKey,
      sheetName: grp.sheetName,
      rawLabel: grp.rawLabel,
      rawDni: grp.rawDni,
      formatLabel: grp.formatLabel,
      sourceKind: grp.sourceKind,
      previewImageUrl: grp.previewImageUrl,
      ocrDudas: grp.ocrDudas,
      matchConfidence: matchRes.confidence,
      assignedPayId: matchRes.bestPayId || '',
      suggestions: matchRes.suggestions,
      entries: Array.from(grp.entryMap.values()).map((e) => ({
        ...e,
        brutasMin: 0,
        netasMin: 0,
        calcStatus: 'OTRO',
        calcNote: '',
      })),
      outOfPeriodCount: grp.outOfPeriodCount,
      ignored: false,
      summary: {
        totalDays: 0,
        okDays: 0,
        reviewDays: 0,
        absentDays: 0,
        restDays: 0,
        overnightDays: 0,
        netasMin: 0,
        netasLabel: '0 h 00 min',
      },
    };
    groups.push(
      recomputeScheduleGroupHours(baseGroup, {
        refrigerioMin: options.refrigerioMin,
        umbralJornadaMin: options.umbralJornadaMin,
        corteMadrugadaMin: options.corteMadrugadaMin,
        autoApproveComplete: options.autoApproveComplete,
      })
    );
  }

  return {
    roster,
    groups: groups.sort((a, b) => {
      const order = { none: 0, ambiguous: 1, suggested: 2, exact: 3 };
      return order[a.matchConfidence] - order[b.matchConfidence] || a.rawLabel.localeCompare(b.rawLabel);
    }),
    scannedSheets,
    scheduleSheets,
    outOfPeriodDates: Array.from(outOfPeriodDates).slice(0, 8),
    ocrImagesScanned,
    ocrErrors,
  };
}

export function resolveCandidateToRealPayId(
  db: AppDatabase,
  pid: number,
  assignedId: string,
  roster: RosterCandidate[]
): string | null {
  if (!assignedId) return null;
  if (db.pays.some((p) => p.id === assignedId && p.periodo === pid && !p.eliminado)) {
    return assignedId;
  }
  const cand = roster.find((r) => r.id === assignedId);
  if (!cand) return null;

  const periodPays = db.pays.filter((p) => p.periodo === pid && !p.eliminado);
  if (cand.vinculo) {
    const byVinculo = periodPays.find((p) => p.vinculo && norm(p.vinculo) === norm(cand.vinculo));
    if (byVinculo) return byVinculo.id;
  }
  if (cand.dni) {
    const cleanDni = normalizeDni8(cand.dni).dni;
    const byDniAndEmp = periodPays.find((p) => {
      const per = db.people.find((x) => x.id === p.persona);
      return (
        per &&
        normalizeDni8(per.dni).dni === cleanDni &&
        (!cand.empresa || norm(p.empresa) === norm(cand.empresa))
      );
    });
    if (byDniAndEmp) return byDniAndEmp.id;
    const byDni = periodPays.find((p) => {
      const per = db.people.find((x) => x.id === p.persona);
      return per && normalizeDni8(per.dni).dni === cleanDni;
    });
    if (byDni) return byDni.id;
  }
  const targetFull = normLoose(cand.fullName);
  const byNameAndEmp = periodPays.find((p) => {
    const per = db.people.find((x) => x.id === p.persona);
    if (!per) return false;
    const pFull = normLoose(`${per.apellidos} ${per.nombres}`);
    return pFull === targetFull && (!cand.empresa || norm(p.empresa) === norm(cand.empresa));
  });
  if (byNameAndEmp) return byNameAndEmp.id;
  const byName = periodPays.find((p) => {
    const per = db.people.find((x) => x.id === p.persona);
    return per && normLoose(`${per.apellidos} ${per.nombres}`) === targetFull;
  });
  return byName ? byName.id : null;
}

export function commitScannedSchedules(
  db: AppDatabase,
  pid: number,
  groups: DetectedScheduleGroup[],
  roster: RosterCandidate[]
): {
  saved: number;
  confirmedDays: number;
  pendingDays: number;
  absentDays: number;
  skippedUnassignedGroups: number;
  errors: string[];
} {
  let confirmedDays = 0;
  let pendingDays = 0;
  let absentDays = 0;
  let skippedUnassignedGroups = 0;
  const entriesToSave: ParsedAttendanceEntry[] = [];

  for (const grp of groups) {
    if (grp.ignored) continue;
    const realPayId = resolveCandidateToRealPayId(db, pid, grp.assignedPayId, roster);
    if (!realPayId) {
      skippedUnassignedGroups++;
      continue;
    }
    const payRow = db.pays.find((p) => p.id === realPayId);
    const perRow = payRow ? db.people.find((x) => x.id === payRow.persona) : undefined;
    const workerLabel = perRow ? `${perRow.apellidos} ${perRow.nombres}` : grp.rawLabel;

    for (const e of grp.entries) {
      if (e.status === 'Inasistencia') absentDays++;
      if (e.approved) confirmedDays++;
      else pendingDays++;

      entriesToSave.push({
        payId: realPayId,
        workerLabel,
        date: e.date,
        marks: e.marks,
        breakMin: e.breakMin,
        expected: e.expected,
        status: e.status,
        overnight: e.overnight,
        approved: e.approved,
        manual: e.manual,
        note: e.note,
      });
    }
  }

  const { saved, errors } = applyParsedAttendance(db, entriesToSave);
  return {
    saved,
    confirmedDays,
    pendingDays,
    absentDays,
    skippedUnassignedGroups,
    errors,
  };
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
  if (!options.skipAutoAttendance) {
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

export type FlatSheetName = 'Leeme' | 'Personal' | 'Asistencia_Marcas' | 'Asistencia_Resumen';

export interface FlatExportOptions {
  company: string; // 'Todas' | 'GPI' | 'ERCON'
  sheets: FlatSheetName[];
  refrigerioMin?: number;
  umbralJornadaMin?: number;
  corteMadrugadaMin?: number;
}

export function buildFlatWorkbook(
  db: AppDatabase,
  pid: number,
  options: FlatExportOptions
): { workbook: XLSX.WorkBook; sheetsData: { name: FlatSheetName; headers: string[]; rows: (string | number)[][] }[] } {
  const period = db.periods.find((p) => p.id === pid && !p.eliminado);
  if (!period) throw new Error('Selecciona un periodo válido para exportar.');

  const selectedSheets = options.sheets.length
    ? options.sheets
    : (['Leeme', 'Personal', 'Asistencia_Marcas', 'Asistencia_Resumen'] as FlatSheetName[]);

  const pays = db.pays
    .filter(
      (p) =>
        p.periodo === pid &&
        !p.eliminado &&
        (options.company === 'Todas' || norm(p.empresa) === norm(options.company))
    )
    .sort((a, b) => {
      const pa = db.people.find((x) => x.id === a.persona);
      const pb = db.people.find((x) => x.id === b.persona);
      return `${pa?.apellidos || ''} ${pa?.nombres || ''}`.localeCompare(
        `${pb?.apellidos || ''} ${pb?.nombres || ''}`
      );
    });

  const sheetsData: { name: FlatSheetName; headers: string[]; rows: (string | number)[][] }[] = [];

  if (selectedSheets.includes('Leeme')) {
    sheetsData.push({
      name: 'Leeme',
      headers: ['Clave', 'Valor'],
      rows: [
        ['Sistema', 'GPI & ERCON Gestión Administrativa'],
        ['Formato', 'Plano para importación/exportación sin celdas combinadas'],
        ['Anio', String(period.anio)],
        ['Mes', period.mes],
        ['Empresa', options.company === 'Todas' ? 'GPI y ERCON' : options.company],
        ['Registros_Personal', String(pays.length)],
        ['Exportado_En', new Date().toISOString().slice(0, 19).replace('T', ' ')],
        ['Notas', 'DNI conservado como texto de 8 dígitos; fechas AAAA-MM-DD; montos con punto decimal.'],
      ],
    });
  }

  if (selectedSheets.includes('Personal')) {
    const personalRows: (string | number)[][] = [];
    for (const r of pays) {
      const person = db.people.find((p) => p.id === r.persona);
      const prof = db.profiles.find((p) => p.persona === r.persona);
      let raw: Record<string, unknown> = {};
      try {
        raw = JSON.parse(r.datos || '{}');
      } catch {
        raw = {};
      }
      const bancoObj = (raw.banco || {}) as BankDetails;
      const orig = Array.isArray(raw.original) ? (raw.original as (string | number | null)[]) : [];
      const bankSplit = splitBankCellData(
        String(bancoObj.BCP ?? orig[14] ?? ''),
        String(bancoObj.Interbank ?? orig[15] ?? ''),
        String(bancoObj.BBVA ?? orig[16] ?? ''),
        String(bancoObj.CCI ?? ''),
        String(bancoObj.Moneda ?? orig[17] ?? 'PEN')
      );
      const fIng = normalizeMixedDateStr(bancoObj['Fecha de ingreso'] ?? orig[8] ?? '', 'DMY').iso;
      const dni8 = normalizeDni8(person?.dni || '').dni;
      const toNumOrEmpty = (s: string) => {
        if (s === '' || s === null || s === undefined) return '';
        try {
          return Number(dec(s).toFixed(2));
        } catch {
          return flatText(s);
        }
      };

      personalRows.push([
        flatText(r.empresa),
        flatText(person?.apellidos || ''),
        flatText(person?.nombres || ''),
        dni8,
        flatText(r.regimen),
        flatText(r.cargo),
        flatText(r.proyecto),
        fIng,
        toNumOrEmpty(r.sueldo),
        toNumOrEmpty(r.descuento),
        toNumOrEmpty(r.extra),
        toNumOrEmpty(r.monto),
        flatText(r.estado || 'Pendiente'),
        bankSplit.banco,
        bankSplit.cuenta,
        bankSplit.cci,
        bankSplit.moneda,
        flatText(r.estado_laboral || 'Activo'),
        flatText(prof?.observaciones || ''),
      ]);
    }
    sheetsData.push({
      name: 'Personal',
      headers: [
        'Empresa',
        'Apellidos',
        'Nombres',
        'DNI',
        'Regimen_Laboral',
        'Cargo',
        'Proyecto',
        'Fecha_Ingreso',
        'Sueldo',
        'Descuento',
        'Horas_Extras',
        'Monto_Pagar',
        'Estado_Pago',
        'Banco',
        'Cuenta',
        'CCI',
        'Moneda',
        'Estado_Laboral',
        'Observacion',
      ],
      rows: personalRows,
    });
  }

  const buildAttMaps = (r: PayLink) => {
    const records: AttendanceRecord[] = db.attendance
      .filter((a) => a.pago === r.id && !a.eliminado)
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
    const diasDict: Record<string, string[]> = {};
    const nocturnoDays = new Set<number>();
    for (const a of records) {
      let marks: string[] = [];
      try {
        marks = JSON.parse(a.marcas || '[]') as string[];
      } catch {
        marks = [];
      }
      const dayInt = Number(a.fecha.split('-')[2]);
      if (Number.isInteger(dayInt) && marks.length > 0) {
        diasDict[String(dayInt)] = marks;
        if (a.nocturno) nocturnoDays.add(dayInt);
      }
    }
    const summary = calcularHorasMensuales(diasDict, {
      refrigerioMin: options.refrigerioMin ?? 60,
      umbralJornadaMin: options.umbralJornadaMin ?? 360,
      corteMadrugadaMin: options.corteMadrugadaMin ?? 360,
      nocturnoDays,
    });
    return { records, summary };
  };

  if (selectedSheets.includes('Asistencia_Marcas')) {
    const marcasRows: (string | number)[][] = [];
    for (const r of pays) {
      const person = db.people.find((p) => p.id === r.persona);
      const dni8 = normalizeDni8(person?.dni || '').dni;
      const worker = flatText(`${person?.apellidos || ''} ${person?.nombres || ''}`);
      const { records, summary } = buildAttMaps(r);
      const dayBreakdownMap = new Map(summary.dias.map((d) => [d.dia, d]));

      for (const a of records) {
        let marks: string[] = [];
        try {
          marks = JSON.parse(a.marcas || '[]') as string[];
        } catch {
          marks = [];
        }
        const dayInt = Number(a.fecha.split('-')[2]);
        const calcDay = dayBreakdownMap.get(dayInt);
        const brutasMin = calcDay ? calcDay.brutasMin : a.minutos ?? 0;
        const netasMin = calcDay ? calcDay.netasMin : a.minutos ?? 0;
        marcasRows.push([
          flatText(r.empresa),
          dni8,
          worker,
          a.fecha,
          marks[0] || '',
          marks[1] || '',
          marks[2] || '',
          marks[3] || '',
          a.refrigerio,
          brutasMin,
          netasMin,
          flatText(calcDay?.estado === 'REVISAR' ? 'REVISAR' : a.estado),
          a.documento ? 'OCR' : /import/i.test(a.nota) ? 'Excel' : 'manual',
          a.aprobado ? 'SI' : 'NO',
          a.nocturno || calcDay?.nocturno ? 'SI' : 'NO',
          flatText(a.nota),
        ]);
      }
    }
    sheetsData.push({
      name: 'Asistencia_Marcas',
      headers: [
        'Empresa',
        'DNI',
        'Trabajador',
        'Fecha',
        'M1',
        'M2',
        'M3',
        'M4',
        'Refrigerio_Min',
        'Horas_Brutas_Min',
        'Horas_Netas_Min',
        'Estado',
        'Origen',
        'Confirmado',
        'Nocturno',
        'Nota',
      ],
      rows: marcasRows,
    });
  }

  if (selectedSheets.includes('Asistencia_Resumen')) {
    const resumenRows: (string | number)[][] = [];
    for (const r of pays) {
      const person = db.people.find((p) => p.id === r.persona);
      const dni8 = normalizeDni8(person?.dni || '').dni;
      const worker = flatText(`${person?.apellidos || ''} ${person?.nombres || ''}`);
      const { records, summary } = buildAttMaps(r);
      resumenRows.push([
        flatText(r.empresa),
        dni8,
        worker,
        `${period.mes} ${period.anio}`,
        records.length,
        summary.diasPorRevisar,
        summary.turnosNocturnos,
        summary.totalBrutasMin > 0 ? summary.totalBrutasLabel : durationLabel(0),
        summary.totalBrutasMin > 0 ? decimalHours(summary.totalBrutasMin) : 0,
        summary.totalNetasMin > 0 ? summary.totalNetasLabel : durationLabel(0),
        summary.totalNetasMin > 0 ? decimalHours(summary.totalNetasMin) : 0,
      ]);
    }
    sheetsData.push({
      name: 'Asistencia_Resumen',
      headers: [
        'Empresa',
        'DNI',
        'Trabajador',
        'Periodo',
        'Dias_Registrados',
        'Dias_Por_Revisar',
        'Turnos_Nocturnos',
        'Horas_Brutas',
        'Horas_Brutas_Decimal',
        'Horas_Netas',
        'Horas_Netas_Decimal',
      ],
      rows: resumenRows,
    });
  }

  const wb = XLSX.utils.book_new();
  for (const s of sheetsData) {
    const aoa: (string | number)[][] = [s.headers, ...s.rows];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const dniColIdx = s.headers.indexOf('DNI');
    const cuentaColIdx = s.headers.indexOf('Cuenta');
    const cciColIdx = s.headers.indexOf('CCI');
    const textCols = [dniColIdx, cuentaColIdx, cciColIdx].filter((c) => c >= 0);

    for (let rIdx = 1; rIdx <= s.rows.length; rIdx++) {
      for (const cIdx of textCols) {
        const addr = XLSX.utils.encode_cell({ r: rIdx, c: cIdx });
        const cell = ws[addr];
        if (cell) {
          cell.t = 's';
          cell.v = String(cell.v ?? '');
          cell.z = '@';
        }
      }
    }

    const lastCol = Math.max(0, s.headers.length - 1);
    const lastRow = Math.max(0, s.rows.length);
    ws['!autofilter'] = {
      ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: lastRow, c: lastCol } }),
    };
    (ws as unknown as Record<string, unknown>)['!views'] = [{ state: 'frozen', ySplit: 1 }];
    ws['!cols'] = s.headers.map((h) => ({ wch: Math.max(12, Math.min(34, h.length + 6)) }));
    XLSX.utils.book_append_sheet(wb, ws, s.name);
  }

  return { workbook: wb, sheetsData };
}

export function exportFlatWorkbook(
  db: AppDatabase,
  pid: number,
  options: FlatExportOptions & { format: 'xlsx' | 'csv' }
): number {
  const period = db.periods.find((p) => p.id === pid && !p.eliminado);
  if (!period) throw new Error('Selecciona un periodo válido para exportar.');

  const { workbook, sheetsData } = buildFlatWorkbook(db, pid, options);
  const compSlug = options.company === 'Todas' ? 'GPI_ERCON' : options.company;
  const baseName = `GPI_ERCON_${compSlug}_${period.mes}_${period.anio}`;

  if (options.format === 'xlsx') {
    XLSX.writeFile(workbook, `${baseName}.xlsx`);
    return sheetsData.length;
  }

  // Export CSV UTF-8 with BOM per sheet
  for (const s of sheetsData) {
    exportTableCsv(`${baseName}_${s.name}.csv`, s.headers, s.rows);
  }
  return sheetsData.length;
}

export function exportDriveQrAttendanceTemplate(db: AppDatabase, pid: number) {
  const period = db.periods.find((p) => p.id === pid && !p.eliminado);
  const periodLabel = period ? `${period.mes} ${period.anio}` : 'Sin periodo';
  const monthIdx = period ? MONTHS.indexOf(period.mes as (typeof MONTHS)[number]) + 1 : 1;
  const sampleDate = period
    ? `02/${String(Math.max(1, monthIdx)).padStart(2, '0')}/${period.anio}`
    : '02/11/2026';

  const wb = XLSX.utils.book_new();

  // Sheet 1: Marcaciones_QR (Canónica para Google Sheets, Drive Excel y App QR)
  const pays = period
    ? db.pays.filter((p) => p.periodo === pid && !p.eliminado)
    : [];
  const samplePay = pays[0];
  const samplePerson = samplePay
    ? db.people.find((per) => per.id === samplePay.persona)
    : db.people[0];

  const qrHeaders = [
    'DNI',
    'Trabajador',
    'Empresa',
    'Regimen',
    'Fecha (DD/MM/AAAA)',
    'Hora Entrada',
    'Inicio Almuerzo',
    'Fin Almuerzo',
    'Hora Salida',
    'Estado',
    'Origen_QR',
    'Observacion',
  ];
  const qrRows: unknown[][] = [qrHeaders];
  if (samplePerson) {
    qrRows.push([
      samplePerson.dni || '00000000',
      `${samplePerson.apellidos} ${samplePerson.nombres}`.trim(),
      samplePay?.empresa || 'GPI',
      samplePay?.regimen || 'Planilla',
      sampleDate,
      '08:00',
      '13:00',
      '14:00',
      '17:00',
      'Marcado',
      'QR_OFICINA',
      'Fila de ejemplo (puedes reemplazarla o seguir debajo)',
    ]);
  }
  const wsQr = XLSX.utils.aoa_to_sheet(qrRows);
  wsQr['!cols'] = qrHeaders.map((h) => ({ wch: Math.max(14, h.length + 5) }));
  XLSX.utils.book_append_sheet(wb, wsQr, 'Marcaciones_QR');

  // Sheet 2: Catalogo_Personal (Referencia para BUSCARV en Google Sheets o validación QR)
  const catHeaders = ['DNI', 'Trabajador', 'Empresa', 'Regimen', 'Estado_Laboral'];
  const catRows: unknown[][] = [catHeaders];
  const seenKeys = new Set<string>();
  for (const r of pays) {
    const per = db.people.find((x) => x.id === r.persona);
    if (!per) continue;
    const key = `${per.dni}::${r.empresa}::${r.regimen}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    catRows.push([
      per.dni || '',
      `${per.apellidos} ${per.nombres}`.trim(),
      r.empresa,
      r.regimen,
      r.estado_laboral || 'Activo',
    ]);
  }
  const wsCat = XLSX.utils.aoa_to_sheet(catRows);
  wsCat['!cols'] = catHeaders.map((h) => ({ wch: Math.max(16, h.length + 6) }));
  XLSX.utils.book_append_sheet(wb, wsCat, 'Catalogo_Personal');

  // Sheet 3: Guia_QR_Dueno
  const guiaRows = [
    ['PLANTILLA CANÓNICA DRIVE / SHEETS / QR DE OFICINA', periodLabel],
    ['1. Sube este Excel a Google Drive o ábrelo como Hoja de cálculo de Google (Google Sheets).'],
    ['2. La app QR de oficina solo debe agregar filas en la pestaña "Marcaciones_QR" con formato de fecha DD/MM/AAAA y horas HH:MM (24h).'],
    ['3. Valores válidos en Estado: Marcado, Inasistencia, Descanso, Permiso, Campo, Viaje.'],
    ['4. La app administrativa entiende directamente la pestaña "Marcaciones_QR" al importar este archivo o al conectar su URL CSV / Apps Script en código (sin servidor).'],
    ['5. Mantén siempre la fila 1 de encabezados sin celdas combinadas para evitar errores al sincronizar con la app del dueño.'],
  ];
  const wsGuia = XLSX.utils.aoa_to_sheet(guiaRows);
  wsGuia['!cols'] = [{ wch: 95 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsGuia, 'Guia_QR_Dueno');

  XLSX.writeFile(wb, `Plantilla_Asistencia_Drive_QR.xlsx`);
}


