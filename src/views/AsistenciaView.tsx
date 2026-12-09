import { MonthlyWorkerSelect } from '../components/WorkerLinkSelect';
import React, { useEffect, useMemo, useState } from 'react';
import { Check, CheckCheck, Cloud, CloudOff, Copy, Download, FileScan, FileSpreadsheet, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import type { AttendanceRecord, AttendanceStatus } from '../types';
import { MONTHS } from '../types';
import { useApp } from '../store';
import {
  approveAttendanceBatch,
  deleteOrRestoreItem,
  saveAttendance,
} from '../services';
import {
  calcularHorasMensuales,
  durationLabel,
  extractTimeMarks,
  jornadaMin,
} from '../motor';
import { exportDriveQrAttendanceTemplate, exportTablePdf, exportTableXlsx } from '../excel';
import {
  applyCloudRowsToDatabase,
  fetchCloudAttendanceFeed,
  getCloudAttendanceConnectionState,
} from '../integrations/cloudAttendanceBridge';
import { Button, Modal, PageHelpButton, StatusBadge } from '../components/UI';
import { AttendanceImportModal } from '../components/AttendanceImportModal';

function monthCalendarMatrix(year: number, monthIndex1Based: number): (number | null)[][] {
  const firstDay = new Date(year, monthIndex1Based - 1, 1);
  const startOffset = (firstDay.getDay() + 6) % 7; // Monday = 0
  const daysInMonth = new Date(year, monthIndex1Based, 0).getDate();
  const weeks: (number | null)[][] = [];
  let current: (number | null)[] = Array(startOffset).fill(null);
  for (let d = 1; d <= daysInMonth; d++) {
    current.push(d);
    if (current.length === 7) {
      weeks.push(current);
      current = [];
    }
  }
  if (current.length > 0) {
    while (current.length < 7) current.push(null);
    weeks.push(current);
  }
  return weeks;
}

export function AsistenciaView({
  externalEditTarget,
  onClearExternalEdit,
  onOpenOcr,
  onOpenExport,
}: {
  externalEditTarget?: { payId: string; attId?: string } | null;
  onClearExternalEdit?: () => void;
  onOpenOcr?: () => void;
  onOpenExport?: () => void;
}) {
  const {
    db,
    mutate,
    pid,
    company,
    setCompany,
    selectedAttendancePayId,
    setSelectedAttendancePayId,
    confirm,
    toast,
    alertError,
    notify,
    recordWorkerLog,
  } = useApp();

  const [subTab, setSubTab] = useState<'calendar' | 'list'>('calendar');
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);

  // Form Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingAtt, setEditingAtt] = useState<AttendanceRecord | null>(null);
  const [formPayId, setFormPayId] = useState<string>('');
  const [formDate, setFormDate] = useState('');
  const [formMarks, setFormMarks] = useState('');
  const [formBreak, setFormBreak] = useState('0');
  const [formExpected, setFormExpected] = useState('480');
  const [formStatus, setFormStatus] = useState<AttendanceStatus>('Marcado');
  const [formManual, setFormManual] = useState('');
  const [formOvernight, setFormOvernight] = useState(false);
  const [formApproved, setFormApproved] = useState(false);
  const [formNote, setFormNote] = useState('');
  const [holidayRest,setHolidayRest]=useState<'unknown'|'yes'|'no'>('unknown');

  // Batch Approve Modal & Import Modal
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchScope, setBatchScope] = useState<'worker' | 'all'>('worker');
  const [batchSelected, setBatchSelected] = useState<string[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  const [driveSyncing, setDriveSyncing] = useState(false);

  const cloudState = useMemo(() => getCloudAttendanceConnectionState(), []);

  const period = db.periods.find((p) => p.id === pid && !p.eliminado) || null;
  const opened = Boolean(period && !period.cerrado);

  const links = useMemo(() => {
    return db.pays
      .filter(
        (p) =>
          p.periodo === pid &&
          !p.eliminado &&
          (company === 'Todas' || p.empresa === company)
      )
      .map((p) => {
        const person = db.people.find((t) => t.id === p.persona);
        return { pay: p, person };
      })
      .sort((a, b) =>
        `${a.person?.apellidos || ''} ${a.person?.nombres || ''}`.localeCompare(
          `${b.person?.apellidos || ''} ${b.person?.nombres || ''}`
        )
      );
  }, [db, pid, company]);

  const totalLinksInPeriod = useMemo(
    () => db.pays.filter((p) => p.periodo === pid && !p.eliminado).length,
    [db.pays, pid]
  );

  const activePayId =
    selectedAttendancePayId && links.some((l) => l.pay.id === selectedAttendancePayId)
      ? selectedAttendancePayId
      : links[0]?.pay.id || '';

  const attendanceList = useMemo(() => {
    const allowed = new Set(links.map((l) => l.pay.id));
    return db.attendance
      .filter((a) => !a.eliminado && allowed.has(a.pago))
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
  }, [db.attendance, links]);

  const recordsByDate = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const a of db.attendance) {
      if (!a.eliminado && a.pago === activePayId) {
        map.set(a.fecha, a);
      }
    }
    return map;
  }, [db.attendance, activePayId]);

  const activeWorkerHoursSummary = useMemo(() => {
    const diasDict: Record<string, string[]> = {};
    const nocturnoDays = new Set<number>();
    for (const a of recordsByDate.values()) {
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
    return calcularHorasMensuales(diasDict, { nocturnoDays });
  }, [recordsByDate]);

  const openAttendanceForm = (payId: string, record: AttendanceRecord | null, date?: string) => {
    if (!period || period.cerrado) {
      alertError('Asistencia', 'Periodo no disponible o cerrado');
      return;
    }
    const pay = db.pays.find((p) => p.id === payId);
    if (pay && (pay.estado || '').toUpperCase() === 'PAGADO') {
      alertError('Asistencia', 'Pago confirmado: reabrir el pago antes de editar');
      return;
    }
    const monthNum = MONTHS.indexOf(period.mes as (typeof MONTHS)[number]) + 1;
    const defaultDate = `${period.anio}-${String(monthNum).padStart(2, '0')}-01`;
    const safeMarks = (raw?: string): string[] => {
      try {
        return raw ? (JSON.parse(raw) as string[]) : [];
      } catch {
        return [];
      }
    };
    setEditingAtt(record);
    setFormPayId(payId);
    setFormDate(record ? record.fecha : date || defaultDate);
    setFormMarks(record ? safeMarks(record.marcas).join(' ') : '');
    setFormBreak(record ? String(record.refrigerio) : '0');
    setFormExpected(record && record.esperados !== null ? String(record.esperados) : '480');
    setFormStatus(record ? record.estado : 'Marcado');
    setFormManual(
      record &&
        (record.estado !== 'Marcado' || safeMarks(record.marcas).length === 0) &&
        record.minutos !== null
        ? String(record.minutos)
        : ''
    );
    setFormOvernight(Boolean(record?.nocturno));
    setFormApproved(Boolean(record?.aprobado));
    setFormNote(record?.nota || '');
    setHolidayRest(record?.descansoSustitutorio === undefined ? 'unknown' : record.descansoSustitutorio ? 'yes' : 'no');
    setFormOpen(true);
  };

  useEffect(() => {
    if (externalEditTarget) {
      const rec = externalEditTarget.attId
        ? db.attendance.find((a) => a.id === externalEditTarget.attId) || null
        : null;
      openAttendanceForm(externalEditTarget.payId, rec);
      onClearExternalEdit?.();
    }
  }, [externalEditTarget]);

  // Live preview of effective minutes inside modal
  const liveMinutesPreview = useMemo(() => {
    if (formStatus === 'Inasistencia') return { valid: true, min: 0, msg: '0 min (Inasistencia)' };
    if (formStatus !== 'Marcado') {
      if (formManual === '') return { valid: false, min: null, msg: 'Indica minutos efectivos' };
      const m = Number(formManual);
      return Number.isInteger(m) && m >= 0 && m <= 1440
        ? { valid: true, min: m, msg: `${m} min (${durationLabel(m)})` }
        : { valid: false, min: null, msg: 'Valor inválido' };
    }
    const parts = extractTimeMarks(formMarks);
    if (parts.length === 0) {
      if (formManual !== '') {
        const m = Number(formManual);
        return Number.isInteger(m) && m >= 0 && m <= 1440
          ? { valid: true, min: m, msg: `${m} min (${durationLabel(m)}) · Sin reloj` }
          : { valid: false, min: null, msg: 'Valor de minutos inválido' };
      }
      return { valid: false, min: null, msg: 'Ingresa 2 o 4 marcaciones o minutos manuales' };
    }
    try {
      const m = jornadaMin(parts, Number(formBreak || 0), formOvernight);
      return { valid: true, min: m, msg: `${m} min (${durationLabel(m)})` };
    } catch (err) {
      return {
        valid: false,
        min: null,
        msg: err instanceof Error ? err.message : 'Marcas incompletas',
      };
    }
  }, [formStatus, formMarks, formBreak, formOvernight, formManual]);

  const saveFormWithApprove = (forceApprove?: boolean) => {
    try {
      if (editingAtt && formDate !== editingAtt.fecha) {
        throw new Error('Para cambiar fecha, retira y crea un registro nuevo');
      }
      const nextApproved = forceApprove !== undefined ? forceApprove : formApproved;
      const parsedMarks = extractTimeMarks(formMarks);
      const manualVal =
        formStatus === 'Marcado' && parsedMarks.length > 0
          ? null
          : formManual === ''
            ? null
            : Number(formManual);
      mutate((d) => {
        saveAttendance(d, {
          payId: formPayId,
          date: formDate,
          marks: parsedMarks.length > 0 ? parsedMarks : formMarks.split(/\s+/).filter(Boolean),
          breakMin: Number(formBreak || 0),
          expected: formExpected === '' ? null : Number(formExpected),
          status: formStatus,
          approved: nextApproved,
          overnight: formOvernight,
          manual: manualVal,
          note: formNote,
          descansoSustitutorio: holidayRest === 'unknown' ? undefined : holidayRest === 'yes',
          documentId: editingAtt?.documento ?? null,
          replace: Boolean(editingAtt),
        });
      });
      const payRow = db.pays.find((p) => p.id === formPayId);
      const person = payRow ? db.people.find((t) => t.id === payRow.persona) : undefined;
      const workerName = person ? `${person.apellidos} ${person.nombres}` : formPayId;
      void recordWorkerLog({
        accion: nextApproved ? 'Jornada guardada y aprobada' : 'Jornada editada',
        trabajador: workerName,
        categoria: 'asistencia',
        empresa: payRow?.empresa || '',
        detalle: `Fecha ${formDate} · Estado: ${formStatus} · Marcas: ${parsedMarks.join(' ') || (manualVal !== null ? `${manualVal} min` : 'sin marcas')}`,
      });
      setFormOpen(false);
      toast(nextApproved ? 'Jornada aprobada y guardada' : 'Jornada guardada');
    } catch (err) {
      alertError('Asistencia', err);
    }
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    saveFormWithApprove();
  };

  const handleQuickApprove = (att: AttendanceRecord, workerName: string) => {
    if (!opened) {
      alertError('Aprobar jornada', 'El periodo seleccionado está cerrado.');
      return;
    }
    const payRow = db.pays.find((p) => p.id === att.pago);
    if (payRow && (payRow.estado || '').toUpperCase() === 'PAGADO') {
      alertError('Aprobar jornada', 'Pago confirmado: reabrir el pago antes de aprobar jornadas.');
      return;
    }
    if (att.esperados === null || att.minutos === null || att.estado === 'Pendiente') {
      toast('Completa o revisa las marcaciones antes de aprobar esta jornada.');
      openAttendanceForm(att.pago, att);
      return;
    }
    try {
      mutate((d) => {
        approveAttendanceBatch(d, [att.id]);
      });
      void recordWorkerLog({
        accion: 'Jornada aprobada en lista',
        trabajador: workerName || att.pago,
        categoria: 'asistencia',
        empresa: payRow?.empresa || '',
        detalle: `Fecha ${att.fecha} · Efectivos: ${durationLabel(att.minutos)} · Esperados: ${durationLabel(att.esperados)}`,
      });
      toast(`Jornada del ${att.fecha} aprobada.`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Revisa la jornada antes de aprobar.');
      openAttendanceForm(att.pago, att);
    }
  };

  const handleSyncDriveQr = async () => {
    if (!opened || !period) {
      alertError('Google Drive / QR', 'Selecciona un periodo abierto.');
      return;
    }
    if (!cloudState.connected) {
      notify(
        'Google Drive / QR (opcional): aún no hay enlace conectado en el código; descarga la "Plantilla Drive / QR" si deseas usarla.'
      );
      toast('Google Drive / QR opcional sin configurar aún', 'warning');
      return;
    }
    setDriveSyncing(true);
    try {
      const feed = await fetchCloudAttendanceFeed();
      if (!feed.connected) {
        toast('Sin enlace de Drive configurado.');
        return;
      }
      let summary = { saved: 0, unmatched: 0, outOfPeriod: 0 };
      mutate((d) => {
        summary = applyCloudRowsToDatabase(d, period.id, feed.rows);
      });
      void recordWorkerLog({
        accion: 'Sincronización Drive / QR',
        trabajador: `${summary.saved} jornada(s)`,
        categoria: 'asistencia',
        detalle: `${feed.sourceLabel} · Guardadas: ${summary.saved}, sin coincidencia: ${summary.unmatched}, fuera de periodo: ${summary.outOfPeriod}`,
      });
      toast(
        `Drive / QR: ${summary.saved} jornada(s) importada(s)${
          summary.unmatched > 0 ? ` · ${summary.unmatched} sin vínculo` : ''
        }`
      );
    } catch (err) {
      alertError('Sincronizar Google Drive / QR', err);
    } finally {
      setDriveSyncing(false);
    }
  };

  const handleTrashAtt = () => {
    if (!selectedRowId) return;
    confirm({
      title: 'Papelera',
      message: '¿Retirar la jornada seleccionada? Podrás recuperarla desde Papelera.',
      danger: true,
      onConfirm: () => {
        try {
          mutate((d) => {
            deleteOrRestoreItem(d, 'asistencia', selectedRowId, false);
          });
          setSelectedRowId(null);
          toast('Enviado a Papelera');
        } catch (err) {
          alertError('Papelera', err);
        }
      },
    });
  };

  const pendingForWorker = Array.from(recordsByDate.values())
    .filter((r) => !r.aprobado)
    .sort((a, b) => a.fecha.localeCompare(b.fecha));

  const readyToApproveIds = pendingForWorker
    .filter((r) => r.esperados !== null && r.minutos !== null && r.estado !== 'Pendiente')
    .map((r) => r.id);

  const pendingAll = useMemo(
    () => attendanceList.filter((r) => !r.aprobado),
    [attendanceList]
  );

  const readyAllIds = useMemo(
    () =>
      pendingAll
        .filter((r) => r.esperados !== null && r.minutos !== null && r.estado !== 'Pendiente')
        .map((r) => r.id),
    [pendingAll]
  );

  const batchRows = batchScope === 'all' ? pendingAll : pendingForWorker;

  const exportList = (kind: 'xlsx' | 'pdf') => {
    const headers = [
      'Persona',
      'Fecha',
      'Marcaciones',
      'Refrigerio min',
      'Efectivos min',
      'Esperados min',
      'Estado',
      'Aprobación',
      'Nota',
    ];
    const rows = attendanceList.map((a) => {
      const link = links.find((l) => l.pay.id === a.pago);
      const name = link?.person ? `${link.person.apellidos} ${link.person.nombres}` : '';
      return [
        name,
        a.fecha,
        (JSON.parse(a.marcas || '[]') as string[]).join(' '),
        a.refrigerio,
        a.minutos ?? '',
        a.esperados ?? '',
        a.estado,
        a.aprobado ? 'Aprobado' : 'Pendiente',
        a.nota,
      ];
    });
    if (kind === 'xlsx') exportTableXlsx('Asistencia', headers, rows);
    else exportTablePdf('Asistencia', `${period?.mes || ''} ${period?.anio || ''}`, headers, rows, 'Asistencia');
    toast('Exportación generada');
  };

  const monthIdx = period ? MONTHS.indexOf(period.mes as (typeof MONTHS)[number]) + 1 : 0;
  const weeks = period && monthIdx > 0 ? monthCalendarMatrix(period.anio, monthIdx) : [];

  return (
    <div className="flex flex-col h-full min-h-0 gap-3">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[20px] font-semibold tracking-tight">Asistencia</h1>
            <PageHelpButton moduleName="Asistencia" />
          </div>
          <p className="text-[12.5px] text-[var(--muted)]">
            Haz clic en cualquier día del calendario para registrar o aprobar marcaciones.
          </p>
        </div>

        <div data-tour="asistencia-header" className="flex flex-wrap items-center gap-2">
          {onOpenOcr && (
            <Button
              disabled={!opened || links.length === 0}
              onClick={onOpenOcr}
            >
              <FileScan className="w-3.5 h-3.5" />
              <span>Leer asistencia (OCR)</span>
            </Button>
          )}
          <Button
            disabled={!opened}
            onClick={() => setImportOpen(true)}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Importar Excel / CSV</span>
          </Button>
          <Button
            kind="primary"
            disabled={!opened || !activePayId}
            onClick={() => activePayId && openAttendanceForm(activePayId, null)}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Registrar jornada</span>
          </Button>
          {(pendingForWorker.length > 0 || pendingAll.length > 0) && opened && (
            <Button
              onClick={() => {
                const useAll = subTab === 'list' || pendingForWorker.length === 0;
                setBatchScope(useAll ? 'all' : 'worker');
                const targetReady = useAll ? readyAllIds : readyToApproveIds;
                const targetPending = useAll ? pendingAll : pendingForWorker;
                setBatchSelected(
                  targetReady.length > 0 ? targetReady : targetPending.map((r) => r.id)
                );
                setBatchOpen(true);
              }}
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>
                {subTab === 'list' || pendingForWorker.length === 0
                  ? `Aprobar pendientes (${pendingAll.length})`
                  : `Aprobar pendientes (${pendingForWorker.length})`}
              </span>
            </Button>
          )}
          {onOpenExport && (
            <Button disabled={!period} onClick={onOpenExport}>
              <Download className="w-3.5 h-3.5" />
              <span>Exportar</span>
            </Button>
          )}
          <Button onClick={() => exportList('xlsx')}>XLSX</Button>
          <Button onClick={() => exportList('pdf')}>PDF</Button>
        </div>
      </div>

      {/* View Switch + Worker Selector */}
      <div
        data-tour="asistencia-view-switch"
        className="flex flex-wrap items-center justify-between gap-3 bg-[var(--surface)] border border-[var(--border)] rounded-[8px] px-3 py-2"
      >
        <div className="flex items-center gap-1 bg-[var(--surface-subtle)] p-1 rounded-[6px]">
          <button
            type="button"
            onClick={() => setSubTab('calendar')}
            className={`px-3 py-1 text-[12px] font-medium rounded-[5px] cursor-pointer ${
              subTab === 'calendar'
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs font-semibold'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            Calendario mensual
          </button>
          <button
            type="button"
            onClick={() => setSubTab('list')}
            className={`px-3 py-1 text-[12px] font-medium rounded-[5px] cursor-pointer ${
              subTab === 'list'
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs font-semibold'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            Lista completa ({attendanceList.length})
          </button>
        </div>

        {subTab === 'calendar' && period && (
          <div className="flex items-center gap-2 min-w-[260px] flex-1 max-w-md">
            <label className="text-[12px] text-[var(--muted)] whitespace-nowrap">Trabajador:</label>
            <MonthlyWorkerSelect
              value={activePayId}
              onValue={(id) => setSelectedAttendancePayId(id)}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1 text-[13px] font-medium"
            >
                <option value="">Seleccionar trabajador...</option>
                {links.map(({ pay, person }) => (
                <option key={pay.id} value={pay.id}>
                  {person?.apellidos} {person?.nombres} · {pay.empresa} ({pay.regimen})
                </option>
              ))}
            </MonthlyWorkerSelect>
          </div>
        )}

        {subTab === 'list' && (
          <div className="flex items-center gap-2">
            {pendingAll.length > 0 && opened && (
              <Button
                size="sm"
                onClick={() => {
                  setBatchScope('all');
                  setBatchSelected(
                    readyAllIds.length > 0 ? readyAllIds : pendingAll.map((r) => r.id)
                  );
                  setBatchOpen(true);
                }}
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Aprobar pendientes ({pendingAll.length})</span>
              </Button>
            )}
            <Button
              size="sm"
              disabled={!selectedRowId}
              onClick={() => {
                const rec = db.attendance.find((a) => a.id === selectedRowId);
                if (rec) openAttendanceForm(rec.pago, rec);
              }}
            >
              Editar / aprobar
            </Button>
            <Button size="sm" kind="danger" disabled={!selectedRowId || !opened} onClick={handleTrashAtt}>
              <Trash2 className="w-3.5 h-3.5" />
              <span>Papelera</span>
            </Button>
          </div>
        )}
      </div>

      {/* Optional Google Drive / Sheets / QR feed indicator + canonical template */}
      <div
        data-tour="asistencia-drive"
        className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[8px] px-3 py-1.5 text-[12px]"
      >
        <div className="flex items-center gap-2 min-w-0">
          {cloudState.connected ? (
            <Cloud className="w-3.5 h-3.5 text-[var(--success)] shrink-0" />
          ) : (
            <CloudOff className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
          )}
          <span className={cloudState.connected ? 'font-medium text-[var(--success)]' : 'font-medium text-[var(--text)]'}>
            {cloudState.label}
          </span>
          <span className="hidden md:inline text-[var(--muted)] truncate">
            · {cloudState.detail}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            size="sm"
            disabled={!period}
            onClick={() => {
              if (!period) return;
              try {
                exportDriveQrAttendanceTemplate(db, period.id);
                toast('Plantilla Drive / QR descargada (hoja "Marcaciones_QR")');
              } catch (err) {
                alertError('Plantilla Drive / QR', err);
              }
            }}
            title="Descarga la plantilla estándar de asistencias para Google Drive / Google Sheets / QR"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Plantilla Drive / QR</span>
          </Button>
          <Button
            size="sm"
            disabled={!opened || driveSyncing}
            onClick={() => void handleSyncDriveQr()}
            title="Lee marcaciones desde la hoja conectada en Drive / Apps Script"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${driveSyncing ? 'animate-spin' : ''}`} />
            <span>{cloudState.connected ? 'Sincronizar Drive' : 'Probar Drive'}</span>
          </Button>
        </div>
      </div>

      {subTab === 'calendar' ? (
        <div
          data-tour="asistencia-grid"
          className="flex-1 min-h-0 flex flex-col gap-2.5 bg-[var(--surface)] border border-[var(--border)] rounded-[8px] p-3.5 overflow-auto"
        >
          {!period || links.length === 0 || monthIdx <= 0 ? (
            <div className="py-10 text-center space-y-3">
              {period && totalLinksInPeriod > 0 && company !== 'Todas' ? (
                <>
                  <p className="text-[var(--muted)]">
                    No hay vínculos de <strong className="text-[var(--text)]">{company}</strong> en {period.mes} {period.anio}, pero hay{' '}
                    <strong className="font-mono text-[var(--text)]">{totalLinksInPeriod}</strong> vínculo(s) en otras empresas.
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <Button kind="primary" onClick={() => setCompany('Todas')}>
                      Mostrar todas las empresas
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-[var(--muted)]">
                    Aún no hay vínculos en este mes. Importa Excel o crea un vínculo en Sueldos.
                  </p>
                  {opened && (
                    <div className="flex items-center justify-center gap-2">
                      <Button kind="primary" onClick={() => setImportOpen(true)}>
                        <Upload className="w-3.5 h-3.5" />
                        <span>Importar Excel / CSV</span>
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-7 gap-2 flex-1 min-h-[360px]">
                {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((d) => (
                  <div key={d} className="text-center text-[11.5px] font-semibold text-[var(--muted)] py-1">
                    {d}
                  </div>
                ))}
                {weeks.flatMap((week, wIdx) =>
                  week.map((day, dIdx) => {
                    if (!day) {
                      return <div key={`empty-${wIdx}-${dIdx}`} />;
                    }
                    const date = `${period.anio}-${String(monthIdx).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                    const rec = recordsByDate.get(date);
                    let cardStyle = 'bg-[var(--bg)] border-[var(--border)] text-[var(--text)]';
                    let statusText = 'Sin registro';
                    let detailText = '';
                    if (rec) {
                      let marks: string[] = [];
                      try {
                        marks = JSON.parse(rec.marcas || '[]') as string[];
                      } catch {
                        marks = [];
                      }
                      detailText =
                        marks.length >= 2
                          ? `${marks[0]}–${marks[marks.length - 1]}`
                          : marks[0] ||
                            (rec.estado === 'Marcado' && rec.minutos !== null && rec.minutos > 0
                              ? 'Asistió'
                              : rec.estado);
                      if (!rec.aprobado || rec.esperados === null || rec.minutos === null) {
                        cardStyle = 'bg-[var(--warning-bg)] border-[var(--border)] text-[var(--warning)]';
                        statusText = 'Por revisar';
                      } else if (rec.estado === 'Inasistencia' || rec.minutos < rec.esperados) {
                        cardStyle = 'bg-[var(--danger-bg)] border-[var(--border)] text-[var(--danger)]';
                        statusText = rec.estado === 'Inasistencia' ? 'Inasistencia' : `Faltante (${durationLabel(rec.minutos)})`;
                      } else {
                        cardStyle = 'bg-[var(--success-bg)] border-[var(--border)] text-[var(--success)]';
                        statusText = `Aprobado · ${durationLabel(rec.minutos)}`;
                      }
                    }
                    return (
                      <button
                        key={date}
                        type="button"
                        onClick={() => openAttendanceForm(activePayId, rec || null, date)}
                        className={`${cardStyle} border rounded-[6px] p-2 text-left flex flex-col justify-between hover:border-[var(--primary)] cursor-pointer min-h-[68px] transition-colors`}
                      >
                        <div className="flex items-center justify-between w-full">
                          <span className="font-semibold font-mono tabular-nums text-[12.5px]">
                            {day}
                          </span>
                          {detailText && (
                            <span className="font-mono text-[10.5px] opacity-85 truncate ml-1">
                              {detailText}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-medium truncate">{statusText}</span>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="pt-2 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
                <span className="text-[12px] text-[var(--muted)]">
                  Los días vacíos no se descuentan. Pulsa un día para editar o aprobar.
                </span>
                {activeWorkerHoursSummary.diasConRegistro > 0 && (
                  <div className="flex flex-wrap items-center gap-3 text-[12px]">
                    <span>
                      Brutas:{' '}
                      <strong className="font-mono">
                        {activeWorkerHoursSummary.totalBrutasLabel} ({activeWorkerHoursSummary.brutasDecimal} h)
                      </strong>
                    </span>
                    <span>
                      Netas:{' '}
                      <strong className="font-mono text-[var(--primary)]">
                        {activeWorkerHoursSummary.totalNetasLabel} ({activeWorkerHoursSummary.netasDecimal} h)
                      </strong>
                    </span>
                    {activeWorkerHoursSummary.diasPorRevisar > 0 && (
                      <span className="text-[var(--danger)] font-medium">
                        {activeWorkerHoursSummary.diasPorRevisar} por revisar
                      </span>
                    )}
                    <Button
                      size="sm"
                      onClick={async () => {
                        const txt = `Brutas: ${activeWorkerHoursSummary.totalBrutasLabel} (${activeWorkerHoursSummary.brutasDecimal} h) · Netas: ${activeWorkerHoursSummary.totalNetasLabel} (${activeWorkerHoursSummary.netasDecimal} h)`;
                        try {
                          await navigator.clipboard.writeText(txt);
                          toast('Resumen copiado');
                        } catch {
                          toast(txt);
                        }
                      }}
                    >
                      <Copy className="w-3 h-3" />
                      <span>Copiar total</span>
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 bg-[var(--surface)] border border-[var(--border)] rounded-[8px] overflow-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)]">
              <tr>
                {[
                  'Persona',
                  'Fecha',
                  'Marcaciones',
                  'Refrig.',
                  'Efectivos',
                  'Esperados',
                  'Estado',
                  'Revisión',
                  'Nota',
                ].map((h) => (
                  <th key={h} className="px-3 py-2 font-semibold text-[12px] text-[var(--muted)] whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {attendanceList.map((a, idx) => {
                const link = links.find((l) => l.pay.id === a.pago);
                const name = link?.person ? `${link.person.apellidos} ${link.person.nombres}` : '';
                let marks = '';
                try {
                  marks = (JSON.parse(a.marcas || '[]') as string[]).join(' ');
                } catch {
                  marks = '';
                }
                return (
                  <tr
                    key={a.id}
                    onClick={() => setSelectedRowId(a.id)}
                    onDoubleClick={() => openAttendanceForm(a.pago, a)}
                    className={`border-b border-[var(--border)] cursor-pointer ${
                      selectedRowId === a.id
                        ? 'bg-[var(--selected)]'
                        : idx % 2
                          ? 'bg-[var(--row-alt)] hover:bg-[var(--hover)]'
                          : 'hover:bg-[var(--hover)]'
                    }`}
                  >
                    <td className="px-3 py-2 font-medium">{name}</td>
                    <td className="px-3 py-2 font-mono text-[12px]">{a.fecha}</td>
                    <td className="px-3 py-2 font-mono text-[12px]">
                      {marks ||
                        (a.estado === 'Marcado' && a.minutos !== null && a.minutos > 0
                          ? 'Asistió (sin reloj)'
                          : '—')}
                    </td>
                    <td className="px-3 py-2 font-mono tabular-nums">{a.refrigerio}m</td>
                    <td className="px-3 py-2 font-mono tabular-nums">{durationLabel(a.minutos)}</td>
                    <td className="px-3 py-2 font-mono tabular-nums">{durationLabel(a.esperados)}</td>
                    <td className="px-3 py-2">{a.estado}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <StatusBadge
                          text={a.aprobado ? 'Aprobado' : 'Pendiente'}
                          tone={a.aprobado ? 'success' : 'warning'}
                        />
                        {!a.aprobado && opened && (
                          <Button
                            size="sm"
                            kind="primary"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              handleQuickApprove(a, name);
                            }}
                            title="Aprobar esta jornada inmediatamente"
                          >
                            <Check className="w-3 h-3" />
                            <span>Aprobar</span>
                          </Button>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-[var(--muted)]">{a.nota}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Easy Jornada Form Modal with Quick Presets & Live Calculation */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title="Jornada laboral"
        subtitle="Usa una plantilla rápida o ajusta las marcaciones manualmente."
        maxWidth="max-w-lg"
        footer={
          <>
            <div className="flex items-center gap-2">
              <Button onClick={() => setFormOpen(false)}>Cancelar</Button>
              {editingAtt && opened && (
                <Button
                  kind="danger"
                  onClick={() => {
                    const targetId = editingAtt.id;
                    confirm({
                      title: 'Eliminar jornada',
                      message: `¿Retirar la jornada del ${editingAtt.fecha}? Podrás recuperarla desde Papelera.`,
                      confirmLabel: 'Eliminar',
                      danger: true,
                      onConfirm: () => {
                        try {
                          mutate((d) => {
                            deleteOrRestoreItem(d, 'asistencia', targetId, false);
                          });
                          setFormOpen(false);
                          toast('Jornada enviada a Papelera');
                        } catch (err) {
                          alertError('Eliminar jornada', err);
                        }
                      },
                    });
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Eliminar</span>
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button onClick={() => saveFormWithApprove()}>Guardar</Button>
              {opened && (!editingAtt || !editingAtt.aprobado) && (
                <Button kind="primary" onClick={() => saveFormWithApprove(true)}>
                  <Check className="w-3.5 h-3.5" />
                  <span>Aprobar y guardar</span>
                </Button>
              )}
            </div>
          </>
        }
      >
        <form onSubmit={handleSaveForm} className="space-y-3.5 text-[13px]">
          {/* Quick Time Presets */}
          <div>
            <div className="text-[11.5px] font-medium text-[var(--muted)] mb-1.5">
              Plantillas rápidas
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                {
                  label: 'Asistió (8h sin reloj)',
                  fn: () => {
                    setFormStatus('Marcado');
                    setFormMarks('');
                    setFormBreak('0');
                    setFormExpected('480');
                    setFormManual('480');
                    setFormOvernight(false);
                  },
                },
                {
                  label: '8h normal (4 marcas)',
                  fn: () => {
                    setFormStatus('Marcado');
                    setFormMarks('08:00 13:00 14:00 17:00');
                    setFormBreak('0');
                    setFormExpected('480');
                    setFormManual('');
                    setFormOvernight(false);
                  },
                },
                {
                  label: '8h corrido (08–16)',
                  fn: () => {
                    setFormStatus('Marcado');
                    setFormMarks('08:00 16:00');
                    setFormBreak('0');
                    setFormExpected('480');
                    setFormManual('');
                    setFormOvernight(false);
                  },
                },
                {
                  label: '8h + 1h ref. (08–17)',
                  fn: () => {
                    setFormStatus('Marcado');
                    setFormMarks('08:00 17:00');
                    setFormBreak('60');
                    setFormExpected('480');
                    setFormManual('');
                    setFormOvernight(false);
                  },
                },
                {
                  label: 'Medio día (4h)',
                  fn: () => {
                    setFormStatus('Marcado');
                    setFormMarks('08:00 12:00');
                    setFormBreak('0');
                    setFormExpected('240');
                    setFormManual('');
                    setFormOvernight(false);
                  },
                },
                {
                  label: 'Inasistencia',
                  fn: () => {
                    setFormStatus('Inasistencia');
                    setFormMarks('');
                    setFormBreak('0');
                    setFormExpected('480');
                    setFormManual('0');
                    setFormOvernight(false);
                  },
                },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={p.fn}
                  className="px-2.5 py-1 text-[11.5px] font-medium bg-[var(--surface-subtle)] hover:bg-[var(--hover)] border border-[var(--border)] rounded-[5px] cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">Fecha</label>
              <input
                type="date"
                disabled={Boolean(editingAtt)}
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">Estado</label>
              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as AttendanceStatus)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
              >
                {['Marcado', 'Inasistencia', 'Descanso', 'Permiso', 'Campo', 'Viaje', 'Pendiente'].map(
                  (st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  )
                )}
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-[12px] text-[var(--muted)] mb-1">
                Marcaciones HH:MM separadas por espacio (2 o 4 marcas)
              </label>
              <input
                type="text"
                placeholder="Ej: 08:00 13:00 14:00 17:00"
                value={formMarks}
                onChange={(e) => setFormMarks(e.target.value)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
              />
            </div>
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">Refrigerio (min)</label>
              <input
                type="number"
                value={formBreak}
                onChange={(e) => setFormBreak(e.target.value)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
              />
            </div>
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">
                Minutos esperados (8h = 480)
              </label>
              <input
                type="number"
                placeholder="Ej: 480"
                value={formExpected}
                onChange={(e) => setFormExpected(e.target.value)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
              />
            </div>
            {formStatus !== 'Inasistencia' &&
              (formStatus !== 'Marcado' || extractTimeMarks(formMarks).length === 0) && (
                <div className="col-span-2">
                  <label className="block text-[12px] text-[var(--muted)] mb-1">
                    Minutos efectivos ({formStatus === 'Marcado' ? 'sin hora de reloj' : formStatus})
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    placeholder="Ej: 480 (8h)"
                    value={formManual}
                    onChange={(e) => setFormManual(e.target.value)}
                    className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
                  />
                </div>
              )}
          </div>

          {formStatus==='Marcado' && db.settings.holidays?.some(h=>h.fecha===formDate && !/no laborable/i.test(h.tipo)) && <label className="block text-[13px]">Descanso sustitutorio por feriado trabajado
            <select value={holidayRest} onChange={e=>setHolidayRest(e.target.value as typeof holidayRest)} className="block w-full mt-1 bg-[var(--bg)] border border-[var(--border)] rounded p-2"><option value="unknown">Pendiente de verificar</option><option value="yes">Sí, otorgado y documentado</option><option value="no">No, corresponde pago adicional</option></select>
          </label>}
          {/* Live Calculation Preview */}
          <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[6px] px-3 py-2 flex items-center justify-between text-[12.5px]">
            <span className="text-[var(--muted)]">Cálculo en vivo:</span>
            <span className={`font-mono font-semibold ${liveMinutesPreview.valid ? 'text-[var(--text)]' : 'text-[var(--warning)]'}`}>
              {liveMinutesPreview.msg}
              {liveMinutesPreview.min !== null && formExpected !== '' && (
                <span className="ml-2 text-[var(--muted)] font-normal">
                  (Dif: {liveMinutesPreview.min - Number(formExpected) >= 0 ? '+' : ''}
                  {liveMinutesPreview.min - Number(formExpected)} min)
                </span>
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formOvernight}
                onChange={(e) => setFormOvernight(e.target.checked)}
              />
              <span>Cruza medianoche</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer font-semibold">
              <input
                type="checkbox"
                checked={formApproved}
                onChange={(e) => setFormApproved(e.target.checked)}
              />
              <span>Aprobar jornada ahora</span>
            </label>
          </div>

          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">Nota</label>
            <input
              type="text"
              value={formNote}
              onChange={(e) => setFormNote(e.target.value)}
              placeholder="Observación opcional..."
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
            />
          </div>
        </form>
      </Modal>

      {/* Batch Approve Modal */}
      <Modal
        open={batchOpen}
        onClose={() => setBatchOpen(false)}
        title="Aprobar jornadas seleccionadas"
        subtitle="Selecciona únicamente los días ya verificados."
        maxWidth="max-w-lg"
        footer={
          <>
            <Button onClick={() => setBatchOpen(false)}>Cancelar</Button>
            <Button
              kind="primary"
              disabled={batchSelected.length === 0}
              onClick={() => {
                try {
                  mutate((d) => {
                    approveAttendanceBatch(d, batchSelected);
                  });
                  setBatchOpen(false);
                  toast('Jornadas aprobadas. El importe requiere validación.');
                } catch (err) {
                  alertError('Aprobación en lote', err);
                }
              }}
            >
              Aprobar selección ({batchSelected.length})
            </Button>
          </>
        }
      >
        <div className="border border-[var(--border)] rounded-[6px] overflow-auto max-h-72">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="bg-[var(--surface-subtle)] text-[12px] font-semibold text-[var(--muted)]">
                <th className="px-2.5 py-2 w-8"></th>
                {batchScope === 'all' && <th className="px-2.5 py-2">Persona</th>}
                <th className="px-2.5 py-2">Fecha</th>
                <th className="px-2.5 py-2">Estado</th>
                <th className="px-2.5 py-2">Efectivos</th>
                <th className="px-2.5 py-2">Esperados</th>
              </tr>
            </thead>
            <tbody>
              {batchRows.map((r) => {
                const link = batchScope === 'all' ? links.find((l) => l.pay.id === r.pago) : null;
                const workerName = link?.person
                  ? `${link.person.apellidos} ${link.person.nombres}`
                  : '';
                return (
                  <tr key={r.id} className="border-t border-[var(--border)]">
                    <td className="px-2.5 py-1.5">
                      <input
                        type="checkbox"
                        checked={batchSelected.includes(r.id)}
                        onChange={(e) => {
                          setBatchSelected((prev) =>
                            e.target.checked
                              ? [...prev, r.id]
                              : prev.filter((id) => id !== r.id)
                          );
                        }}
                      />
                    </td>
                    {batchScope === 'all' && (
                      <td className="px-2.5 py-1.5 font-medium truncate max-w-[160px]">
                        {workerName}
                      </td>
                    )}
                    <td className="px-2.5 py-1.5 font-mono text-[12px]">{r.fecha}</td>
                    <td className="px-2.5 py-1.5">
                      {r.estado === 'Marcado' &&
                      (!r.marcas || r.marcas === '[]') &&
                      r.minutos !== null &&
                      r.minutos > 0
                        ? 'Asistió'
                        : r.estado}
                    </td>
                    <td className="px-2.5 py-1.5 font-mono tabular-nums">{r.minutos ?? 'Sin dato'}</td>
                    <td className="px-2.5 py-1.5 font-mono tabular-nums">{r.esperados ?? 'Sin dato'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Modal>
      <AttendanceImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        defaultPayId={activePayId}
      />
    </div>
  );
}
