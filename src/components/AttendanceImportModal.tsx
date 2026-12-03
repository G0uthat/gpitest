import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Upload } from 'lucide-react';
import { useApp } from '../store';
import {
  applyParsedAttendance,
  parseAttendanceWorkbook,
  type AttendanceParseResult,
} from '../excel';
import { durationLabel } from '../motor';
import { Button, Modal } from './UI';

export function AttendanceImportModal({
  open,
  onClose,
  defaultPayId,
}: {
  open: boolean;
  onClose: () => void;
  defaultPayId?: string;
}) {
  const { db, mutate, pid, company, toast, alertError } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);

  const [fileName, setFileName] = useState('');
  const [buffer, setBuffer] = useState<ArrayBuffer | null>(null);
  const [fallbackPayId, setFallbackPayId] = useState('');
  const [defaultBreakMin, setDefaultBreakMin] = useState('0');
  const [defaultExpected, setDefaultExpected] = useState('480');
  const [autoApproveComplete, setAutoApproveComplete] = useState(false);
  const [manualWorkerMap, setManualWorkerMap] = useState<Record<string, string>>({});

  const period = db.periods.find((p) => p.id === pid && !p.eliminado) || null;

  const links = useMemo(() => {
    return db.pays
      .filter(
        (p) =>
          p.periodo === pid &&
          !p.eliminado &&
          (company === 'Todas' || p.empresa === company)
      )
      .map((p) => ({
        pay: p,
        person: db.people.find((t) => t.id === p.persona),
      }))
      .sort((a, b) =>
        `${a.person?.apellidos || ''} ${a.person?.nombres || ''}`.localeCompare(
          `${b.person?.apellidos || ''} ${b.person?.nombres || ''}`
        )
      );
  }, [db, pid, company]);

  useEffect(() => {
    if (!open) {
      setFileName('');
      setBuffer(null);
      setManualWorkerMap({});
      setAutoApproveComplete(false);
      setDefaultBreakMin('0');
      setDefaultExpected('480');
      setFallbackPayId('');
    }
  }, [open]);

  const parsed: AttendanceParseResult | null = useMemo(() => {
    if (!buffer || !pid) return null;
    try {
      return parseAttendanceWorkbook(db, buffer, pid, {
        fallbackPayId: fallbackPayId || undefined,
        defaultBreakMin: Number(defaultBreakMin || 0),
        defaultExpected: defaultExpected === '' ? 480 : Number(defaultExpected),
        autoApproveComplete,
        manualWorkerMap,
      });
    } catch {
      return null;
    }
  }, [
    buffer,
    db,
    pid,
    fallbackPayId,
    defaultBreakMin,
    defaultExpected,
    autoApproveComplete,
    manualWorkerMap,
  ]);

  const handleFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      setFileName(file.name);
      setBuffer(buf);
      setManualWorkerMap({});
    } catch (err) {
      alertError('Lectura de archivo', err);
    }
  };

  const handleConfirm = () => {
    if (!parsed || parsed.entries.length === 0) return;
    try {
      let savedCount = 0;
      let errList: string[] = [];
      mutate((d) => {
        const res = applyParsedAttendance(d, parsed.entries);
        savedCount = res.saved;
        errList = res.errors;
      });
      if (savedCount > 0) {
        toast(
          `${savedCount} jornada(s) importadas a Asistencia${
            errList.length > 0 ? ` (${errList.length} con error)` : ''
          }`
        );
      } else if (errList.length > 0) {
        throw new Error(errList[0]);
      }
      onClose();
    } catch (err) {
      alertError('Importar asistencias', err);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Importar asistencias (Excel / CSV / Biométrico)"
      subtitle={
        period
          ? `Periodo destino: ${period.mes} ${period.anio}. Soporta tablas diarias, matrices de días (1–31) y registros de reloj.`
          : 'Selecciona un periodo abierto.'
      }
      maxWidth="max-w-2xl"
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button
            kind="primary"
            disabled={!parsed || parsed.entries.length === 0}
            onClick={handleConfirm}
          >
            Importar {parsed?.entries.length ? `(${parsed.entries.length})` : ''}
          </Button>
        </>
      }
    >
      <div className="space-y-3.5 text-[13px]">
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv,.txt,.dat"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) handleFile(f);
          }}
        />

        <div
          onClick={() => fileRef.current?.click()}
          className="border-2 border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--hover)] hover:border-[var(--primary)] rounded-[8px] p-5 text-center cursor-pointer transition-colors"
        >
          <div className="w-9 h-9 rounded-[8px] bg-[var(--primary-soft)] text-[var(--primary)] mx-auto mb-2 flex items-center justify-center">
            <Upload className="w-4 h-4" />
          </div>
          <div className="font-semibold text-[13.5px]">
            {fileName || 'Seleccionar archivo de asistencias (.xlsx, .xls, .csv, .txt)'}
          </div>
          <p className="text-[12px] text-[var(--muted)] mt-1">
            Soporta reloj (HH:MM) y tareos con asistencias o faltas (X, ✓, A, F, 1, 0, Sí, No), incluso sin horario exacto.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[8px] p-3">
          <div className="sm:col-span-3">
            <label className="block text-[11.5px] text-[var(--muted)] mb-1">
              Si el archivo no trae columna de trabajador, asignar a:
            </label>
            <select
              value={fallbackPayId}
              onChange={(e) => setFallbackPayId(e.target.value)}
              className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
            >
              <option value="">Detectar automáticamente por DNI / nombre</option>
              {defaultPayId && (
                <option value={defaultPayId}>
                  Trabajador activo actual (calendario)
                </option>
              )}
              {links.map(({ pay, person }) => (
                <option key={pay.id} value={pay.id}>
                  {person?.apellidos} {person?.nombres} · DNI {person?.dni || '—'} · {pay.empresa} ({pay.regimen})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11.5px] text-[var(--muted)] mb-1">
              Refrigerio base (min)
            </label>
            <input
              type="number"
              min={0}
              value={defaultBreakMin}
              onChange={(e) => setDefaultBreakMin(e.target.value)}
              className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-[6px] px-2.5 py-1 font-mono"
            />
          </div>
          <div>
            <label className="block text-[11.5px] text-[var(--muted)] mb-1">
              Minutos esperados (8h = 480)
            </label>
            <input
              type="number"
              min={0}
              max={1440}
              value={defaultExpected}
              onChange={(e) => setDefaultExpected(e.target.value)}
              className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-[6px] px-2.5 py-1 font-mono"
            />
          </div>
          <div className="flex items-end pb-1">
            <label className="flex items-center gap-2 cursor-pointer text-[12px]">
              <input
                type="checkbox"
                checked={autoApproveComplete}
                onChange={(e) => setAutoApproveComplete(e.target.checked)}
                className="accent-[var(--primary)]"
              />
              <span>Aprobar completas automáticamente</span>
            </label>
          </div>
        </div>

        {parsed && (
          <div className="space-y-2.5">
            <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[8px] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0" />
                <div>
                  <div className="font-semibold">
                    {parsed.entries.length} jornada(s) listas para importar
                  </div>
                  <div className="text-[11.5px] text-[var(--muted)]">
                    {parsed.formatLabel}
                    {parsed.sheetNames.length > 0 ? ` · Hojas: ${parsed.sheetNames.join(', ')}` : ''}
                  </div>
                </div>
              </div>
              {parsed.skippedRows > 0 && (
                <span className="text-[11.5px] text-[var(--muted)]">
                  {parsed.skippedRows} fila(s) vacías o fuera de periodo
                </span>
              )}
            </div>

            {parsed.outOfPeriodDates.length > 0 && (
              <div className="p-2.5 bg-[var(--warning-bg)] border border-[var(--border)] rounded-[6px] flex items-start gap-2 text-[12px] text-[var(--warning)]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Se omitieron fechas de otro mes ({parsed.outOfPeriodDates.join(', ')}). Asegúrate de estar en la carpeta mensual correcta.
                </span>
              </div>
            )}

            {parsed.unmatchedWorkers.length > 0 && (
              <div className="border border-[var(--border)] rounded-[8px] overflow-hidden">
                <div className="bg-[var(--warning-bg)] px-3 py-2 text-[12px] font-medium text-[var(--warning)] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    {parsed.unmatchedWorkers.length} trabajador(es) del archivo no coinciden exactamente. Asígnalos manualmente aquí:
                  </span>
                </div>
                <div className="max-h-40 overflow-auto divide-y divide-[var(--border)] bg-[var(--surface)]">
                  {parsed.unmatchedWorkers.map((u) => (
                    <div key={u.rawKey} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium truncate">{u.label}</div>
                        <div className="text-[11.5px] text-[var(--muted)]">
                          {u.daysCount} día(s) ({u.sampleDates.join(', ')})
                        </div>
                      </div>
                      <select
                        value={manualWorkerMap[u.rawKey] || ''}
                        onChange={(e) =>
                          setManualWorkerMap((prev) => ({
                            ...prev,
                            [u.rawKey]: e.target.value,
                          }))
                        }
                        className="bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2 py-1 text-[12px] max-w-[260px]"
                      >
                        <option value="">Omitir</option>
                        {links.map(({ pay, person }) => (
                          <option key={pay.id} value={pay.id}>
                            {person?.apellidos} {person?.nombres} · {pay.empresa} ({pay.regimen})
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {parsed.entries.length > 0 && (
              <div className="border border-[var(--border)] rounded-[6px] overflow-auto max-h-40 bg-[var(--surface)]">
                <table className="w-full text-left border-collapse text-[12px]">
                  <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)]">
                    <tr>
                      <th className="px-2.5 py-1.5 text-[var(--muted)]">Trabajador</th>
                      <th className="px-2.5 py-1.5 text-[var(--muted)]">Fecha</th>
                      <th className="px-2.5 py-1.5 text-[var(--muted)]">Marcaciones</th>
                      <th className="px-2.5 py-1.5 text-[var(--muted)]">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.entries.slice(0, 30).map((e) => (
                      <tr key={`${e.payId}-${e.date}`} className="border-b border-[var(--border)]">
                        <td className="px-2.5 py-1 font-medium">{e.workerLabel}</td>
                        <td className="px-2.5 py-1 font-mono">{e.date}</td>
                        <td className="px-2.5 py-1 font-mono">
                          {e.marks.join(' ') ||
                            (e.status === 'Marcado' && e.manual !== null && e.manual > 0
                              ? `Asistió (${durationLabel(e.manual)})`
                              : '—')}
                        </td>
                        <td className="px-2.5 py-1 text-[var(--muted)]">
                          {e.status === 'Inasistencia' ? 'No asistió' : e.status}{' '}
                          {e.approved ? '· Aprobado' : '· Por revisar'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
