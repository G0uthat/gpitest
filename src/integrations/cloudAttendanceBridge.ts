import * as XLSX from 'xlsx';
import type { AppDatabase, AttendanceStatus } from '../types';
import { MONTHS } from '../types';
import { extractTimeMarks, normalizeTimeStr } from '../motor';
import { addAudit, getActivePeriod, saveAttendance } from '../services';

/**
 * ============================================================================
 * HILOS SUELTOS (SIN SERVIDOR) PARA GOOGLE DRIVE / GOOGLE SHEETS / APP QR / DUEÑO
 * ============================================================================
 * Deja los enlaces o claves aquí cuando tengas lista:
 *  1) La hoja de Google Sheets compartida ("Cualquier persona con el enlace puede ver")
 *     o publicada como CSV desde Google Drive.
 *  2) El Web App URL de Google Apps Script (sin servidor propio) para recibir
 *     marcaciones de la app de QR de oficina y publicar resumen al dueño.
 *
 * IMPORTANTE: Mientras estén en `null`, la app sigue funcionando 100% local y solo
 * muestra un indicador discreto de que la conexión con Drive es opcional.
 */
export const CLOUD_ATTENDANCE_CONFIG = {
  /** URL CSV pública de Google Sheets (ej. https://docs.google.com/spreadsheets/d/<ID>/export?format=csv&gid=0) */
  googleSheetCsvUrl: null as string | null,
  /** ID de archivo en Google Drive (plantilla Excel/Sheets compartida o usada vía API/Apps Script) */
  googleDriveFileId: null as string | null,
  /** API Key opcional de Google Sheets (solo lectura de hojas compartidas, si decides usarla en cliente) */
  googleSheetsApiKey: null as string | null,
  /** Nombre exacto de la pestaña dentro del Google Sheet */
  googleSheetTabName: 'Marcaciones_QR',
  /** Web App URL de Google Apps Script para leer marcaciones QR en JSON sin backend */
  appsScriptAttendanceUrl: null as string | null,
  /** Webhook/URL sin servidor que usará la app de escaneo QR en oficina para registrar marcaciones */
  qrCheckinWebhookUrl: null as string | null,
  /** Webhook/URL sin servidor para enviar el resumen consolidado a la app del dueño */
  ownerDashboardSyncUrl: null as string | null,
} as const;

export interface CloudAttendanceConnectionState {
  connected: boolean;
  mode: 'none' | 'sheets_csv' | 'apps_script' | 'drive_xlsx';
  label: string;
  detail: string;
  canSyncFeed: boolean;
  canSyncOwner: boolean;
}

export function getCloudAttendanceConnectionState(): CloudAttendanceConnectionState {
  const {
    appsScriptAttendanceUrl,
    googleSheetCsvUrl,
    googleDriveFileId,
    ownerDashboardSyncUrl,
  } = CLOUD_ATTENDANCE_CONFIG;

  if (appsScriptAttendanceUrl) {
    return {
      connected: true,
      mode: 'apps_script',
      label: 'Google Drive / QR: Conectado (Apps Script)',
      detail: 'Feed JSON sin servidor listo para sincronizar marcaciones.',
      canSyncFeed: true,
      canSyncOwner: Boolean(ownerDashboardSyncUrl),
    };
  }

  if (googleSheetCsvUrl) {
    return {
      connected: true,
      mode: 'sheets_csv',
      label: 'Google Drive / Sheets: Conectado (CSV)',
      detail: 'Hoja de cálculo de Drive lista para sincronizar asistencias.',
      canSyncFeed: true,
      canSyncOwner: Boolean(ownerDashboardSyncUrl),
    };
  }

  if (googleDriveFileId) {
    return {
      connected: true,
      mode: 'drive_xlsx',
      label: 'Google Drive / Plantilla: Configurado',
      detail: `Archivo Drive vinculado (${googleDriveFileId.slice(0, 12)}...).`,
      canSyncFeed: true,
      canSyncOwner: Boolean(ownerDashboardSyncUrl),
    };
  }

  return {
    connected: false,
    mode: 'none',
    label: 'Google Drive / QR: No conectado (opcional)',
    detail:
      'Sin conexión externa configurada. Puedes usar la plantilla canónica o conectar tu Google Sheet / QR más adelante sin servidor.',
    canSyncFeed: false,
    canSyncOwner: Boolean(ownerDashboardSyncUrl),
  };
}

export interface CloudQrAttendanceRow {
  dni: string;
  trabajador: string;
  empresa: string;
  regimen: string;
  fecha: string; // YYYY-MM-DD
  marcas: string[];
  estado: AttendanceStatus;
  origenQr: string;
  observacion: string;
}

function normTxt(v: unknown): string {
  return String(v ?? '')
    .toLowerCase()
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function normalizeIsoDateStrictDmy(raw: unknown): string | null {
  const txt = String(raw ?? '').trim();
  if (!txt) return null;
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(txt);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/.exec(txt);
  if (dmy) {
    let y = Number(dmy[3]);
    if (y < 100) y += 2000;
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  return null;
}

function mapCloudStatus(raw: unknown, marksCount: number): AttendanceStatus {
  const n = normTxt(raw);
  if (!n) return marksCount > 0 ? 'Marcado' : 'Pendiente';
  if (/inasistencia|falta|ausente|nsp/.test(n)) return 'Inasistencia';
  if (/descanso|feriado|libre/.test(n)) return 'Descanso';
  if (/permiso|vacacion|licencia|medico/.test(n)) return 'Permiso';
  if (/campo|obra/.test(n)) return 'Campo';
  if (/viaje|comision/.test(n)) return 'Viaje';
  if (/pendiente/.test(n)) return 'Pendiente';
  return 'Marcado';
}

export function parseCloudAttendanceCsvOrJson(payload: string | unknown[]): CloudQrAttendanceRow[] {
  const out: CloudQrAttendanceRow[] = [];

  if (Array.isArray(payload)) {
    for (const item of payload) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const fecha = normalizeIsoDateStrictDmy(
        obj.fecha ?? obj.date ?? obj['Fecha (DD/MM/AAAA)'] ?? obj.Fecha
      );
      if (!fecha) continue;
      const rawMarks = [
        obj.horaEntrada ?? obj.entrada ?? obj['Hora Entrada'],
        obj.inicioAlmuerzo ?? obj['Inicio Almuerzo'] ?? obj['Hora Salida Almuerzo'],
        obj.finAlmuerzo ?? obj['Fin Almuerzo'] ?? obj['Hora Retorno Almuerzo'],
        obj.horaSalida ?? obj.salida ?? obj['Hora Salida'],
        obj.marcas ?? obj.Marcaciones,
      ]
        .flatMap((v) => extractTimeMarks(v))
        .map((m) => normalizeTimeStr(m) || m)
        .filter(Boolean);
      const marcas = Array.from(new Set(rawMarks)).sort();
      const estado = mapCloudStatus(obj.estado ?? obj.Estado, marcas.length);
      out.push({
        dni: String(obj.dni ?? obj.DNI ?? '').replace(/\D+/g, ''),
        trabajador: String(obj.trabajador ?? obj.Trabajador ?? obj.nombre ?? '').trim(),
        empresa: String(obj.empresa ?? obj.Empresa ?? '').trim(),
        regimen: String(obj.regimen ?? obj.Regimen ?? '').trim(),
        fecha,
        marcas,
        estado,
        origenQr: String(obj.origenQr ?? obj.origen_qr ?? obj.Origen_QR ?? 'QR_DRIVE').trim(),
        observacion: String(obj.observacion ?? obj.Observacion ?? obj.nota ?? '').trim(),
      });
    }
    return out;
  }

  const text = String(payload || '').trim();
  if (!text) return out;
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (Array.isArray(parsed)) return parseCloudAttendanceCsvOrJson(parsed);
      if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { rows?: unknown[] }).rows)) {
        return parseCloudAttendanceCsvOrJson((parsed as { rows: unknown[] }).rows);
      }
    } catch {
      return out;
    }
  }

  const wb = XLSX.read(text, { type: 'string' });
  const firstSheet = wb.Sheets[wb.SheetNames[0]];
  if (!firstSheet) return out;
  const rows = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, { header: 1 });
  if (rows.length < 2) return out;

  const headers = (rows[0] || []).map(normTxt);
  const idx = (rx: RegExp) => headers.findIndex((h) => rx.test(h));
  const cDni = idx(/^(dni|documento|doc)$/);
  const cName = idx(/^(trabajador|colaborador|nombre|apellidos y nombres)$/);
  const cEmp = idx(/^(empresa)$/);
  const cReg = idx(/^(regimen)$/);
  const cFecha = idx(/^fecha/);
  const cM1 = idx(/entrada/);
  const cM2 = idx(/inicio almuerzo|salida almuerzo/);
  const cM3 = idx(/fin almuerzo|retorno almuerzo/);
  const cM4 = idx(/hora salida|^salida$/);
  const cMarks = idx(/^marcas|marcaciones/);
  const cEstado = idx(/^estado/);
  const cOrigen = idx(/origen/);
  const cObs = idx(/observacion|nota/);

  if (cFecha < 0) return out;

  for (const r of rows.slice(1)) {
    const fecha = normalizeIsoDateStrictDmy(r[cFecha]);
    if (!fecha) continue;
    const rawMarks = [
      cM1 >= 0 ? r[cM1] : null,
      cM2 >= 0 ? r[cM2] : null,
      cM3 >= 0 ? r[cM3] : null,
      cM4 >= 0 ? r[cM4] : null,
      cMarks >= 0 ? r[cMarks] : null,
    ]
      .flatMap((v) => extractTimeMarks(v))
      .map((m) => normalizeTimeStr(m) || m)
      .filter(Boolean);
    const marcas = Array.from(new Set(rawMarks)).sort();
    const estado = mapCloudStatus(cEstado >= 0 ? r[cEstado] : '', marcas.length);
    const dni = cDni >= 0 ? String(r[cDni] ?? '').replace(/\D+/g, '') : '';
    const trabajador = cName >= 0 ? String(r[cName] ?? '').trim() : '';
    if (!dni && !trabajador) continue;
    out.push({
      dni,
      trabajador,
      empresa: cEmp >= 0 ? String(r[cEmp] ?? '').trim() : '',
      regimen: cReg >= 0 ? String(r[cReg] ?? '').trim() : '',
      fecha,
      marcas,
      estado,
      origenQr: cOrigen >= 0 ? String(r[cOrigen] ?? 'QR_DRIVE').trim() : 'QR_DRIVE',
      observacion: cObs >= 0 ? String(r[cObs] ?? '').trim() : '',
    });
  }

  return out;
}

export async function fetchCloudAttendanceFeed(): Promise<{
  connected: boolean;
  rows: CloudQrAttendanceRow[];
  sourceLabel: string;
}> {
  const conn = getCloudAttendanceConnectionState();
  if (!conn.connected) {
    return { connected: false, rows: [], sourceLabel: conn.label };
  }

  const targetUrl =
    CLOUD_ATTENDANCE_CONFIG.appsScriptAttendanceUrl ||
    CLOUD_ATTENDANCE_CONFIG.googleSheetCsvUrl ||
    (CLOUD_ATTENDANCE_CONFIG.googleDriveFileId
      ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
          CLOUD_ATTENDANCE_CONFIG.googleDriveFileId
        )}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(
          CLOUD_ATTENDANCE_CONFIG.googleSheetTabName || 'Marcaciones_QR'
        )}`
      : null);

  if (!targetUrl) {
    return { connected: false, rows: [], sourceLabel: conn.label };
  }

  const res = await fetch(targetUrl, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`No se pudo leer el enlace de Google Drive / Sheets (${res.status}).`);
  }
  const body = await res.text();
  return {
    connected: true,
    rows: parseCloudAttendanceCsvOrJson(body),
    sourceLabel: conn.label,
  };
}

export function applyCloudRowsToDatabase(
  db: AppDatabase,
  pid: number,
  rows: CloudQrAttendanceRow[]
): { saved: number; unmatched: number; outOfPeriod: number } {
  const period = getActivePeriod(db, pid);
  const periodMonth = MONTHS.indexOf(period.mes as (typeof MONTHS)[number]) + 1;
  const ymPrefix = `${period.anio}-${String(periodMonth).padStart(2, '0')}-`;
  const activePays = db.pays.filter((p) => p.periodo === pid && !p.eliminado);

  let saved = 0;
  let unmatched = 0;
  let outOfPeriod = 0;

  for (const row of rows) {
    if (!row.fecha.startsWith(ymPrefix)) {
      outOfPeriod++;
      continue;
    }

    const cleanDni = row.dni.replace(/^0+/, '');
    const cleanName = normTxt(row.trabajador);
    const matchingPay = activePays.find((p) => {
      if ((p.estado || '').toUpperCase() === 'PAGADO') return false;
      const person = db.people.find((per) => per.id === p.persona);
      if (!person) return false;
      const personDni = (person.dni || '').replace(/\D+/g, '').replace(/^0+/, '');
      const dniOk = cleanDni && personDni && cleanDni === personDni;
      const name1 = normTxt(`${person.apellidos} ${person.nombres}`);
      const name2 = normTxt(`${person.nombres} ${person.apellidos}`);
      const nameOk = cleanName && (name1 === cleanName || name2 === cleanName);
      const empOk = !row.empresa || normTxt(p.empresa) === normTxt(row.empresa);
      return (dniOk || nameOk) && empOk;
    });

    if (!matchingPay) {
      unmatched++;
      continue;
    }

    const noteParts = [
      row.origenQr ? `[${row.origenQr}]` : '[Drive / QR]',
      row.observacion,
    ]
      .filter(Boolean)
      .join(' ');

    saveAttendance(db, {
      payId: matchingPay.id,
      date: row.fecha,
      marks: row.estado === 'Inasistencia' ? [] : row.marcas,
      breakMin: row.marcas.length >= 4 ? 0 : 60,
      expected: 480,
      status: row.estado,
      approved: false,
      overnight: false,
      manual: row.estado === 'Inasistencia' ? 0 : row.marcas.length === 0 ? 480 : null,
      note: noteParts,
      replace: true,
    });
    saved++;
  }

  if (saved > 0) {
    addAudit(db, 'Sincronizar Google Drive / QR', `${saved} jornada(s) recibidas`);
  }
  return { saved, unmatched, outOfPeriod };
}

/**
 * Hilo suelto para enviar resumen sin servidor a la app del dueño (cuando definas ownerDashboardSyncUrl).
 */
export async function pushOwnerSummaryHook(payload: {
  periodo: string;
  empresa: string;
  totalSoles: string;
  pendientes: number;
  trabajadores: number;
}): Promise<boolean> {
  const url = CLOUD_ATTENDANCE_CONFIG.ownerDashboardSyncUrl;
  if (!url) return false;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.ok;
}
