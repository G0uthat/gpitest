import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileSpreadsheet,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { WorkerLogCategory } from '../types';
import { useApp } from '../store';
import { computeMonthOverview } from '../services';
import { formatMoney } from '../motor';
import {
  exportTableCsv,
  exportTablePdf,
  exportTableXlsx,
  exportTemplateV3,
} from '../excel';
import {
  formatTxtAuditLine,
  readProtectedTxtEntries,
  verifyLogChain,
} from '../vault';
import { Button, Modal, StatusBadge } from '../components/UI';

type CategoryFilter = 'Todas' | WorkerLogCategory;

interface UnifiedReportEntry {
  id: string;
  fechaOnly: string;
  horaOnly: string;
  fullTimestamp: string;
  categoria: WorkerLogCategory;
  accion: string;
  trabajador: string;
  empresa: string;
  motivo: string;
  detalle: string;
  source: 'TXT protegido' | 'Sistema';
  isWrongPassword: boolean;
}

function splitDateAndTime(raw: string): { fechaOnly: string; horaOnly: string } {
  const clean = String(raw || '').trim();
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(clean);
  if (m) return { fechaOnly: m[1], horaOnly: m[2] };
  return { fechaOnly: clean.slice(0, 10) || '—', horaOnly: clean.slice(11, 19) || '—' };
}

function categoryLabel(cat: WorkerLogCategory): string {
  switch (cat) {
    case 'seguridad':
      return 'Seguridad / Clave';
    case 'sueldo':
      return 'Planilla / RH / Sueldos';
    case 'personal':
      return 'Personal / Ficha';
    case 'asistencia':
      return 'Asistencia';
    case 'documento':
      return 'Documentos';
    default:
      return 'Sistema';
  }
}

export function ReportesView({
  onOpenExport,
  onClose,
}: {
  onOpenExport: () => void;
  onClose: () => void;
}) {
  const { db, pid, company, toast, alertError } = useApp();

  const [auditOpen, setAuditOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [filterCompany, setFilterCompany] = useState(company);
  const [filterCategory, setFilterCategory] = useState<CategoryFilter>('Todas');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [onlyWrongPassword, setOnlyWrongPassword] = useState(false);
  const [onlyWithReason, setOnlyWithReason] = useState(false);
  const [sortAsc, setSortAsc] = useState(false);

  const [txtLines, setTxtLines] = useState<string[]>([]);
  const [chainValid, setChainValid] = useState<boolean | null>(null);

  useEffect(() => {
    setFilterCompany(company);
  }, [company]);

  useEffect(() => {
    let active = true;
    const logs = db.workerSecurityLogs || [];
    readProtectedTxtEntries()
      .then((raw) => {
        if (active) {
          setTxtLines(
            raw
              .split('\n')
              .map((s) => s.trim())
              .filter((s) => Boolean(s) && !s.startsWith('#'))
          );
        }
      })
      .catch(() => {});
    verifyLogChain(logs)
      .then((ok) => {
        if (active) setChainValid(ok);
      })
      .catch(() => {
        if (active) setChainValid(false);
      });
    return () => {
      active = false;
    };
  }, [db.workerSecurityLogs]);

  const overview = useMemo(() => computeMonthOverview(db, pid, filterCompany), [db, pid, filterCompany]);

  const companyOptions = useMemo(
    () =>
      Array.from(
        new Set([
          'Todas',
          'GPI',
          'ERCON',
          'GPS',
          ...db.pays.filter((p) => !p.eliminado && p.empresa).map((p) => p.empresa),
        ])
      ),
    [db.pays]
  );

  const unifiedLogs = useMemo(() => {
    const entries: UnifiedReportEntry[] = [];
    const seenTxt = new Set<string>();

    for (const l of db.workerSecurityLogs || []) {
      seenTxt.add(formatTxtAuditLine(l));
      const { fechaOnly, horaOnly } = splitDateAndTime(l.fecha);
      const isWrongPw = /clave incorrecta|contrase[nñ]a incorrecta/i.test(`${l.accion} ${l.detalle}`);
      const inferredCat: WorkerLogCategory =
        l.categoria ||
        (isWrongPw
          ? 'seguridad'
          : /sueldo|planilla|\brh\b|pago|adelanto/i.test(`${l.accion} ${l.detalle}`)
            ? 'sueldo'
            : /documento|pdf/i.test(`${l.accion} ${l.detalle}`)
              ? 'documento'
              : /asistencia|jornada/i.test(`${l.accion} ${l.detalle}`)
                ? 'asistencia'
                : 'personal');
      entries.push({
        id: l.id,
        fechaOnly,
        horaOnly,
        fullTimestamp: l.fecha,
        categoria: inferredCat,
        accion: l.accion,
        trabajador: l.trabajador,
        empresa: l.empresa || '',
        motivo: l.motivo || '',
        detalle: l.detalle,
        source: txtLines.includes(formatTxtAuditLine(l)) ? 'TXT protegido' : 'Sistema',
        isWrongPassword: isWrongPw,
      });
    }

    txtLines.forEach((line, idx) => {
      if (seenTxt.has(line)) return;
      const m = /^\[([^\]]+)\]\s*\|\s*([^|]+)\|\s*([^|]+)\|\s*([^|]+)\|\s*POR_QUE:\s*([^|]+)\|\s*([^|]+)/.exec(line);
      if (!m) return;
      const ts = m[1].trim();
      const { fechaOnly, horaOnly } = splitDateAndTime(ts);
      const rawCat = m[2].trim().toLowerCase();
      const validCats: WorkerLogCategory[] = ['personal', 'sueldo', 'asistencia', 'documento', 'seguridad', 'sistema'];
      const cat: WorkerLogCategory = validCats.includes(rawCat as WorkerLogCategory)
        ? (rawCat as WorkerLogCategory)
        : 'sistema';
      const accion = m[3].trim();
      const workerAndEmp = m[4].trim();
      const empMatch = /^(.*?)\s*\(([^)]+)\)$/.exec(workerAndEmp);
      const motivoRaw = m[5].trim();
      const detalle = m[6].trim();
      const isWrongPw = /clave incorrecta|contrase[nñ]a incorrecta/i.test(`${accion} ${detalle}`);
      entries.push({
        id: `txt-${idx}`,
        fechaOnly,
        horaOnly,
        fullTimestamp: ts,
        categoria: cat,
        accion,
        trabajador: empMatch ? empMatch[1].trim() : workerAndEmp,
        empresa: empMatch ? empMatch[2].trim() : '',
        motivo: motivoRaw === '—' ? '' : motivoRaw,
        detalle,
        source: 'TXT protegido',
        isWrongPassword: isWrongPw,
      });
    });

    const q = search.trim().toLowerCase();
    const filtered = entries.filter((e) => {
      if (filterCompany !== 'Todas' && e.empresa && e.empresa !== filterCompany) return false;
      if (filterCategory !== 'Todas' && e.categoria !== filterCategory) return false;
      if (onlyWrongPassword && !e.isWrongPassword) return false;
      if (onlyWithReason && !e.motivo) return false;
      if (dateFrom && e.fechaOnly < dateFrom) return false;
      if (dateTo && e.fechaOnly > dateTo) return false;
      if (q) {
        const hay = `${e.fullTimestamp} ${e.accion} ${e.trabajador} ${e.empresa} ${e.motivo} ${e.detalle}`
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return filtered.sort((a, b) =>
      sortAsc
        ? a.fullTimestamp.localeCompare(b.fullTimestamp)
        : b.fullTimestamp.localeCompare(a.fullTimestamp)
    );
  }, [
    db.workerSecurityLogs,
    txtLines,
    filterCompany,
    filterCategory,
    onlyWrongPassword,
    onlyWithReason,
    dateFrom,
    dateTo,
    search,
    sortAsc,
  ]);

  const wrongPasswordCount = useMemo(
    () => unifiedLogs.filter((l) => l.isWrongPassword).length,
    [unifiedLogs]
  );

  const exportLogs = (kind: 'xlsx' | 'csv' | 'pdf') => {
    const headers = [
      'Fecha',
      'Hora',
      'Categoría',
      'Acción',
      'Trabajador / Recurso',
      'Empresa',
      '¿Por qué? (Motivo)',
      'Detalle específico',
      'Origen',
    ];
    const rows = unifiedLogs.map((l) => [
      l.fechaOnly,
      l.horaOnly,
      categoryLabel(l.categoria),
      l.accion,
      l.trabajador,
      l.empresa || '—',
      l.motivo || '—',
      l.detalle,
      l.source,
    ]);
    if (kind === 'xlsx') exportTableXlsx('Reporte_Bitacora_Incidencias', headers, rows);
    else if (kind === 'csv') exportTableCsv('Reporte_Bitacora_Incidencias', headers, rows);
    else exportTablePdf('Reporte de Incidencias y Cambios', `Empresa: ${filterCompany}`, headers, rows, 'Reporte_Bitacora_Incidencias');
    toast('Reporte generado');
  };

  return (
    <div className="flex flex-col h-full min-h-0 gap-3">
      {/* Header & Executive Export Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[20px] font-semibold tracking-tight flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-[var(--primary)]" />
              <span>Reportes y bitácora protegida (.gpitxt)</span>
            </h1>
            <Button size="sm" onClick={onClose}>Cerrar bitácora</Button>
          </div>
          <p className="text-[12.5px] text-[var(--muted)]">
            Fecha, hora, intentos de contraseña incorrecta y cambios específicos leídos desde la bitácora protegida de la aplicación.
          </p>
        </div>

        <div data-tour="reportes-header" className="flex flex-wrap items-center gap-2">
          <Button disabled={!overview.period} onClick={onOpenExport}>
            <Download className="w-3.5 h-3.5" />
            <span>Exportar plano</span>
          </Button>
          <Button
            disabled={!overview.period}
            onClick={() => {
              if (!pid) return;
              try {
                exportTemplateV3(db, pid);
              } catch (err) {
                alertError('Plantilla V3', err);
              }
            }}
          >
            Plantilla V3
          </Button>
          <Button onClick={() => setAuditOpen(true)}>Auditoría general</Button>
          <Button onClick={() => exportLogs('xlsx')}>Excel</Button>
          <Button onClick={() => exportLogs('csv')}>CSV</Button>
          <Button kind="primary" onClick={() => exportLogs('pdf')}>PDF</Button>
        </div>
      </div>

      {/* Period Summary + TXT Protection Status Cards */}
      <div data-tour="reportes-cards" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] px-3.5 py-2.5">
          <div className="text-[11.5px] text-[var(--muted)]">
            Total nómina ({overview.period ? `${overview.period.mes} ${overview.period.anio}` : 'Sin mes'})
          </div>
          <div className="text-[18px] font-semibold font-mono tabular-nums mt-0.5">
            {overview.links ? formatMoney(overview.total) : '—'}
          </div>
          <div className="text-[11px] text-[var(--muted)] mt-0.5">
            Pagado: {formatMoney(overview.paid)} · {overview.links} vínculos
          </div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] px-3.5 py-2.5">
          <div className="text-[11.5px] text-[var(--muted)] flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[var(--primary)]" />
            <span>Archivo protegido solo-app</span>
          </div>
          <div className="text-[16px] font-semibold font-mono mt-0.5">
            {txtLines.length} línea(s) cifradas
          </div>
          <div className="text-[11px] text-[var(--muted)] mt-0.5 truncate">
            bitacora_cambios_gpi.gpitxt
          </div>
        </div>

        <div
          className={`border rounded-[8px] px-3.5 py-2.5 ${
            wrongPasswordCount > 0
              ? 'bg-[var(--danger-bg)] border-[var(--danger)]'
              : 'bg-[var(--surface)] border-[var(--border)]'
          }`}
        >
          <div className="text-[11.5px] text-[var(--muted)] flex items-center gap-1.5">
            <ShieldAlert className={`w-3.5 h-3.5 ${wrongPasswordCount > 0 ? 'text-[var(--danger)]' : 'text-[var(--muted)]'}`} />
            <span>Intentos clave incorrecta</span>
          </div>
          <div className={`text-[18px] font-semibold font-mono tabular-nums mt-0.5 ${wrongPasswordCount > 0 ? 'text-[var(--danger)]' : ''}`}>
            {wrongPasswordCount}
          </div>
          <div className="text-[11px] text-[var(--muted)] mt-0.5">
            {wrongPasswordCount > 0 ? 'Registrados con fecha y hora exacta' : 'Sin intentos fallidos'}
          </div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] px-3.5 py-2.5">
          <div className="text-[11.5px] text-[var(--muted)] flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--success)]" />
            <span>Integridad de cadena</span>
          </div>
          <div className="text-[16px] font-semibold mt-0.5">
            {chainValid === null ? 'Verificando...' : chainValid ? 'Íntegra (SHA-256)' : 'Revisar cadena'}
          </div>
          <div className="text-[11px] text-[var(--muted)] mt-0.5">
            {unifiedLogs.length} evento(s) visibles
          </div>
        </div>
      </div>

      {/* Filters Toolbar (Existing + Augmented Filters) */}
      <div
        data-tour="reportes-filters"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] px-3 py-2.5 flex flex-wrap items-center gap-2 text-[12.5px]"
      >
        <div className="relative flex-1 min-w-[210px]">
          <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por trabajador, motivo, acción o detalle..."
            className="w-full pl-8 pr-2.5 py-1 bg-[var(--bg)] border border-[var(--border)] rounded-[6px]"
          />
        </div>

        <select
          value={filterCompany}
          onChange={(e) => setFilterCompany(e.target.value)}
          className="bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1"
        >
          {companyOptions.map((c) => (
            <option key={c} value={c}>
              {c === 'Todas' ? 'Todas las empresas' : c}
            </option>
          ))}
        </select>

        <select
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value as CategoryFilter)}
          className="bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1"
        >
          <option value="Todas">Todas las categorías</option>
          <option value="seguridad">Contraseña incorrecta / Seguridad</option>
          <option value="sueldo">Planilla / RH / Sueldos</option>
          <option value="personal">Personal y Ficha</option>
          <option value="asistencia">Asistencia</option>
          <option value="documento">Documentos</option>
        </select>

        <div className="flex items-center gap-1.5">
          <span className="text-[11.5px] text-[var(--muted)]">Desde:</span>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2 py-1 font-mono text-[12px]"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[11.5px] text-[var(--muted)]">Hasta:</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2 py-1 font-mono text-[12px]"
          />
        </div>

        <label className="inline-flex items-center gap-1.5 px-2 py-1 rounded-[5px] bg-[var(--surface-subtle)] border border-[var(--border)] cursor-pointer">
          <input
            type="checkbox"
            checked={onlyWrongPassword}
            onChange={(e) => setOnlyWrongPassword(e.target.checked)}
          />
          <span className={onlyWrongPassword ? 'text-[var(--danger)] font-semibold' : ''}>
            Solo clave incorrecta
          </span>
        </label>

        <label className="inline-flex items-center gap-1.5 px-2 py-1 rounded-[5px] bg-[var(--surface-subtle)] border border-[var(--border)] cursor-pointer">
          <input
            type="checkbox"
            checked={onlyWithReason}
            onChange={(e) => setOnlyWithReason(e.target.checked)}
          />
          <span>Solo con ¿Por qué?</span>
        </label>

        <Button size="sm" onClick={() => setSortAsc((v) => !v)}>
          {sortAsc ? 'Orden: Antiguos ↑' : 'Orden: Recientes ↓'}
        </Button>
      </div>

      {/* Main Chronological Ledger Table */}
      <div
        data-tour="reportes-table"
        className="flex-1 min-h-0 bg-[var(--surface)] border border-[var(--border)] rounded-[8px] overflow-auto"
      >
        <table className="w-full text-left border-collapse text-[12.5px]">
          <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)]">
            <tr className="text-[11.5px] font-semibold text-[var(--muted)]">
              <th className="px-3 py-2 whitespace-nowrap">Fecha</th>
              <th className="px-3 py-2 whitespace-nowrap">Hora</th>
              <th className="px-3 py-2 whitespace-nowrap">Categoría</th>
              <th className="px-3 py-2 whitespace-nowrap">Acción</th>
              <th className="px-3 py-2">Trabajador / Recurso</th>
              <th className="px-3 py-2">¿Por qué? (Motivo)</th>
              <th className="px-3 py-2">Detalle específico</th>
              <th className="px-3 py-2 whitespace-nowrap">Lectura</th>
            </tr>
          </thead>
          <tbody>
            {unifiedLogs.map((l, idx) => (
              <tr
                key={l.id}
                className={`border-b border-[var(--border)] ${
                  l.isWrongPassword
                    ? 'bg-[var(--danger-bg)]'
                    : idx % 2
                      ? 'bg-[var(--row-alt)]'
                      : ''
                }`}
              >
                <td className="px-3 py-2 font-mono whitespace-nowrap">{l.fechaOnly}</td>
                <td className="px-3 py-2 font-mono whitespace-nowrap">{l.horaOnly}</td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <StatusBadge
                    text={categoryLabel(l.categoria)}
                    tone={
                      l.isWrongPassword || l.categoria === 'seguridad'
                        ? 'danger'
                        : l.categoria === 'sueldo'
                          ? 'warning'
                          : 'neutral'
                    }
                  />
                </td>
                <td className={`px-3 py-2 font-semibold ${l.isWrongPassword ? 'text-[var(--danger)]' : ''}`}>
                  <span className="inline-flex items-center gap-1">
                    {l.isWrongPassword && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                    <span>{l.accion}</span>
                  </span>
                </td>
                <td className="px-3 py-2 font-medium">
                  {l.trabajador}
                  {l.empresa && <span className="text-[var(--muted)] font-normal"> · {l.empresa}</span>}
                </td>
                <td className="px-3 py-2">
                  {l.motivo ? (
                    <span className="font-medium text-[var(--warning)]">{l.motivo}</span>
                  ) : (
                    <span className="text-[var(--muted)]">—</span>
                  )}
                </td>
                <td className="px-3 py-2 text-[var(--muted)]">{l.detalle}</td>
                <td className="px-3 py-2 font-mono text-[11px] text-[var(--muted)] whitespace-nowrap">
                  {l.source}
                </td>
              </tr>
            ))}
            {unifiedLogs.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-[var(--muted)]">
                  No hay eventos en la bitácora protegida para estos filtros.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {/* Audit Log Modal */}
      <Modal
        open={auditOpen}
        onClose={() => setAuditOpen(false)}
        title="Auditoría"
        maxWidth="max-w-3xl"
        footer={
          <div className="ml-auto">
            <Button kind="primary" onClick={() => setAuditOpen(false)}>
              Cerrar
            </Button>
          </div>
        }
      >
        <div className="border border-[var(--border)] rounded-[6px] overflow-auto max-h-[60vh]">
          <table className="w-full text-left border-collapse text-[12.5px]">
            <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)]">
              <tr>
                <th className="px-3 py-1.5 font-semibold text-[var(--muted)]">Fecha</th>
                <th className="px-3 py-1.5 font-semibold text-[var(--muted)]">Acción</th>
                <th className="px-3 py-1.5 font-semibold text-[var(--muted)]">Detalle</th>
              </tr>
            </thead>
            <tbody>
              {db.audit.map((a) => (
                <tr key={a.id} className="border-t border-[var(--border)]">
                  <td className="px-3 py-1.5 font-mono whitespace-nowrap text-[var(--muted)]">
                    {a.fecha}
                  </td>
                  <td className="px-3 py-1.5 font-medium">{a.accion}</td>
                  <td className="px-3 py-1.5">{a.detalle}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Modal>

    </div>
  );
}
