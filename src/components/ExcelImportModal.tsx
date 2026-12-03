import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ShieldCheck, Upload } from 'lucide-react';
import { MONTHS } from '../types';
import { useApp } from '../store';
import { addAudit, createPreImportBackup } from '../services';
import {
  importWorkbook,
  inspectWorkbook,
  type WorkbookInspection,
} from '../excel';
import { Button, Modal } from './UI';

type ImportTargetMode = 'current' | 'new_month' | 'template_period';

export function ExcelImportModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { db, mutate, pid, year, selectPeriod, toast, alertError, notify } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string>('');
  const [buffer, setBuffer] = useState<ArrayBuffer | null>(null);
  const [inspection, setInspection] = useState<WorkbookInspection | null>(null);
  const [targetMode, setTargetMode] = useState<ImportTargetMode>('current');
  const [replaceExisting, setReplaceExisting] = useState<boolean>(true);
  const [targetYear, setTargetYear] = useState<string>(String(year));
  const [targetMonth, setTargetMonth] = useState<string>('Diciembre');

  const activePeriods = useMemo(
    () => db.periods.filter((p) => !p.eliminado),
    [db.periods]
  );
  const period = activePeriods.find((p) => p.id === pid) || null;
  const periodOpen = Boolean(period && !period.cerrado);
  const existingPaysCount = pid
    ? db.pays.filter((p) => p.periodo === pid && !p.eliminado).length
    : 0;

  const suggestEmptyMonth = useMemo(() => {
    const baseYear = period?.anio ?? year;
    const baseIdx = period ? MONTHS.indexOf(period.mes as (typeof MONTHS)[number]) : -1;
    for (let offset = 1; offset <= 12; offset++) {
      const idx = (baseIdx + offset) % 12;
      const y = baseYear + Math.floor((baseIdx + offset) / 12);
      const m = MONTHS[idx];
      if (!activePeriods.some((p) => p.anio === y && p.mes === m)) {
        return { y: String(y), m };
      }
    }
    return { y: String(baseYear + 1), m: 'Enero' };
  }, [activePeriods, period, year]);

  useEffect(() => {
    if (!open) {
      setFileName('');
      setBuffer(null);
      setInspection(null);
      setTargetMode(periodOpen ? 'current' : 'new_month');
      setReplaceExisting(true);
    } else {
      setTargetYear(suggestEmptyMonth.y);
      setTargetMonth(suggestEmptyMonth.m);
      setTargetMode(periodOpen ? 'current' : 'new_month');
      setReplaceExisting(true);
    }
  }, [open, periodOpen, suggestEmptyMonth.y, suggestEmptyMonth.m]);

  const handleFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const info = inspectWorkbook(buf);
      setFileName(file.name);
      setBuffer(buf);
      setInspection(info);

      if (periodOpen) {
        setTargetMode('current');
        setReplaceExisting(true);
      } else {
        setTargetMode(info.kind === 'template' ? 'template_period' : 'new_month');
        setTargetYear(suggestEmptyMonth.y);
        setTargetMonth(suggestEmptyMonth.m);
        setReplaceExisting(true);
      }
    } catch (err) {
      alertError('Lectura de Excel', err);
      setBuffer(null);
      setInspection(null);
      setFileName('');
    }
  };

  const templateMismatch =
    inspection?.kind === 'template' &&
    Boolean(period) &&
    (String(period?.anio) !== inspection.year || period?.mes !== inspection.month);

  const resolvedTarget = useMemo(() => {
    if (!inspection) return { existingCount: 0, label: '', closed: false };

    if (targetMode === 'current' && period) {
      return {
        existingCount: db.pays.filter((p) => p.periodo === period.id && !p.eliminado).length,
        label: `${period.mes} ${period.anio}`,
        closed: Boolean(period.cerrado),
      };
    }

    if (targetMode === 'template_period' && inspection.kind === 'template') {
      const y = Number(inspection.year);
      const m = inspection.month.trim();
      const match = activePeriods.find((p) => p.anio === y && p.mes === m);
      return {
        existingCount: match
          ? db.pays.filter((p) => p.periodo === match.id && !p.eliminado).length
          : 0,
        label: `${m} ${y}`,
        closed: Boolean(match?.cerrado),
      };
    }

    const y = Number(targetYear);
    const m = targetMonth.trim();
    const match = activePeriods.find((p) => p.anio === y && p.mes === m);
    return {
      existingCount: match
        ? db.pays.filter((p) => p.periodo === match.id && !p.eliminado).length
        : 0,
      label: `${m} ${y}`,
      closed: Boolean(match?.cerrado),
    };
  }, [inspection, targetMode, period, activePeriods, db.pays, targetYear, targetMonth]);

  const handleConfirm = () => {
    if (!buffer || !inspection) return;
    try {
      let chosenYear = period?.anio ?? year;
      let chosenMonth = period?.mes ?? targetMonth.trim();
      let targetPid = period?.id ?? 0;

      if (targetMode === 'current') {
        if (!period || period.cerrado) {
          throw new Error('Selecciona un periodo abierto o crea un mes destino.');
        }
        chosenYear = period.anio;
        chosenMonth = period.mes;
        targetPid = period.id;
      } else if (targetMode === 'template_period' && inspection.kind === 'template') {
        chosenYear = Number(inspection.year);
        chosenMonth = inspection.month.trim();
        if (
          !Number.isInteger(chosenYear) ||
          chosenYear < 1 ||
          chosenYear > 9999 ||
          !MONTHS.includes(chosenMonth as (typeof MONTHS)[number])
        ) {
          throw new Error('El periodo indicado en la plantilla no es válido.');
        }
        const match = activePeriods.find((p) => p.anio === chosenYear && p.mes === chosenMonth);
        if (match?.cerrado) {
          throw new Error(`El periodo ${chosenMonth} ${chosenYear} está cerrado.`);
        }
        targetPid = match?.id ?? 0;
      } else {
        chosenYear = Number(targetYear);
        chosenMonth = targetMonth.trim();
        if (
          !Number.isInteger(chosenYear) ||
          chosenYear < 1 ||
          chosenYear > 9999 ||
          !MONTHS.includes(chosenMonth as (typeof MONTHS)[number])
        ) {
          throw new Error('Introduce un año y mes válido para la carpeta destino.');
        }
        const match = activePeriods.find((p) => p.anio === chosenYear && p.mes === chosenMonth);
        if (match?.cerrado) {
          throw new Error(`El periodo ${chosenMonth} ${chosenYear} está cerrado.`);
        }
        targetPid = match?.id ?? 0;
      }

      const existingCountInTarget = targetPid
        ? db.pays.filter((p) => p.periodo === targetPid && !p.eliminado).length
        : 0;

      if (existingCountInTarget > 0 && !replaceExisting && inspection.kind === 'original') {
        throw new Error(
          `El periodo ${chosenMonth} ${chosenYear} tiene registros. Activa el reemplazo con respaldo o crea otro mes.`
        );
      }

      let backupSaved = false;
      if (existingCountInTarget > 0 && replaceExisting && inspection.kind !== 'attendance') {
        createPreImportBackup(db, `${chosenMonth}_${chosenYear}`);
        backupSaved = true;
      }

      let summary = '';
      mutate((d) => {
        if (!targetPid) {
          targetPid = d.periods.reduce((max, p) => Math.max(max, p.id), 0) + 1;
          d.periods.push({
            id: targetPid,
            anio: chosenYear,
            mes: chosenMonth,
            cerrado: 0,
            eliminado: 0,
          });
          if (!d.years.includes(chosenYear)) d.years.push(chosenYear);
          addAudit(d, 'Crear periodo', `${chosenMonth} ${chosenYear} (#${targetPid})`);
        }
        summary = importWorkbook(d, buffer, targetPid, {
          replaceExisting: existingCountInTarget > 0 && replaceExisting && inspection.kind !== 'attendance',
          ignorePeriodMismatch: targetMode !== 'template_period',
        });
      });

      selectPeriod(chosenYear, targetPid);
      notify(summary);
      toast(
        backupSaved
          ? `Importado en ${chosenMonth} ${chosenYear} (respaldo interno guardado)`
          : `Importado en ${chosenMonth} ${chosenYear}`
      );
      onClose();
    } catch (err) {
      alertError('Error de importación', err);
    }
  };

  const canConfirm = Boolean(buffer && inspection) && !resolvedTarget.closed;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Importar Excel"
      subtitle={
        period
          ? `Periodo actual: ${period.mes} ${period.anio} (${period.cerrado ? 'Cerrado' : 'Abierto'})`
          : 'Selecciona o crea un mes destino al importar.'
      }
      maxWidth="max-w-lg"
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button kind="primary" disabled={!canConfirm} onClick={handleConfirm}>
            Confirmar importación
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-[13px]">
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) handleFile(f);
          }}
        />
        <div
          onClick={() => fileRef.current?.click()}
          className="border-2 border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--hover)] hover:border-[var(--primary)] rounded-[8px] p-7 text-center cursor-pointer transition-colors"
        >
          <div className="w-10 h-10 rounded-[8px] bg-[var(--primary-soft)] text-[var(--primary)] mx-auto mb-2.5 flex items-center justify-center">
            <Upload className="w-5 h-5" />
          </div>
          <div className="font-semibold text-[13.5px]">
            {fileName || 'Haz clic para seleccionar un archivo Excel (.xlsx / .csv)'}
          </div>
          <p className="text-[12px] text-[var(--muted)] mt-1">
            Compatible con libro original, Plantilla V3 y archivos de Asistencia.
          </p>
        </div>

        {inspection && (
          <div className="space-y-2.5">
            <div className="p-3.5 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[8px] space-y-1.5">
              {inspection.kind === 'original' ? (
                <>
                  <div>
                    <span className="text-[var(--muted)]">Formato:</span>{' '}
                    <strong className="font-semibold">Libro Excel original</strong>
                  </div>
                  <div>
                    <span className="text-[var(--muted)]">Hoja detectada:</span>{' '}
                    <span className="font-medium">{inspection.sheetName}</span>
                  </div>
                  <div>
                    <span className="text-[var(--muted)]">Vínculos encontrados:</span>{' '}
                    <span className="font-mono tabular-nums font-semibold">
                      {inspection.rows.length}
                    </span>
                  </div>
                  {inspection.attendanceSheets.length > 0 && (
                    <div>
                      <span className="text-[var(--muted)]">Asistencias detectadas en:</span>{' '}
                      <span className="font-medium">{inspection.attendanceSheets.join(', ')}</span>
                    </div>
                  )}
                </>
              ) : inspection.kind === 'attendance' ? (
                <>
                  <div>
                    <span className="text-[var(--muted)]">Formato:</span>{' '}
                    <strong className="font-semibold">{inspection.formatLabel}</strong>
                  </div>
                  <div>
                    <span className="text-[var(--muted)]">Hojas detectadas:</span>{' '}
                    <span className="font-medium">{inspection.sheetNames.join(', ')}</span>
                  </div>
                  <div>
                    <span className="text-[var(--muted)]">Filas con datos:</span>{' '}
                    <span className="font-mono tabular-nums font-semibold">
                      {inspection.estimatedRows}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <span className="text-[var(--muted)]">Formato:</span>{' '}
                    <strong className="font-semibold">Plantilla GPI &amp; ERCON V3</strong>
                  </div>
                  <div>
                    <span className="text-[var(--muted)]">Periodo en la plantilla:</span>{' '}
                    <span className="font-medium">
                      {inspection.month} {inspection.year}
                    </span>
                  </div>
                  <div className="text-[12px] text-[var(--muted)] font-mono tabular-nums">
                    {Object.entries(inspection.counts)
                      .map(([k, v]) => `${k}: ${v}`)
                      .join(' · ')}
                  </div>
                </>
              )}
            </div>

            {/* Destination Options */}
            <div className="p-3.5 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[8px] space-y-2.5">
              <div className="text-[12px] font-semibold text-[var(--muted)]">
                Carpeta destino de importación
              </div>

              {periodOpen && period && (
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="importTargetMode"
                    checked={targetMode === 'current'}
                    onChange={() => setTargetMode('current')}
                    className="mt-0.5 accent-[var(--primary)]"
                  />
                  <div>
                    <div className="font-medium">
                      Importar en el mes seleccionado ({period.mes} {period.anio})
                    </div>
                    {existingPaysCount > 0 && (
                      <div className="text-[12px] text-[var(--muted)]">
                        Actualmente tiene {existingPaysCount} registro(s). Se reemplazará con los datos del Excel.
                      </div>
                    )}
                  </div>
                </label>
              )}

              {inspection.kind === 'template' && templateMismatch && (
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="importTargetMode"
                    checked={targetMode === 'template_period'}
                    onChange={() => setTargetMode('template_period')}
                    className="mt-0.5 accent-[var(--primary)]"
                  />
                  <div>
                    <div className="font-medium">
                      Usar el mes de la plantilla ({inspection.month} {inspection.year})
                    </div>
                  </div>
                </label>
              )}

              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="importTargetMode"
                  checked={targetMode === 'new_month'}
                  onChange={() => setTargetMode('new_month')}
                  className="mt-0.5 accent-[var(--primary)]"
                />
                <div className="flex-1">
                  <div className="font-medium">Elegir o crear otro mes</div>
                </div>
              </label>

              {targetMode === 'new_month' && (
                <div className="grid grid-cols-2 gap-2.5 pl-5 pt-1">
                  <div>
                    <label className="block text-[11.5px] text-[var(--muted)] mb-1">Año</label>
                    <input
                      type="number"
                      value={targetYear}
                      onChange={(e) => setTargetYear(e.target.value)}
                      min={1900}
                      max={9999}
                      className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] text-[var(--muted)] mb-1">Mes</label>
                    <select
                      value={targetMonth}
                      onChange={(e) => setTargetMonth(e.target.value)}
                      className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
                    >
                      {MONTHS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>

            {resolvedTarget.closed && (
              <div className="p-3 bg-[var(--danger-bg)] border border-[var(--border)] rounded-[8px] flex items-start gap-2 text-[var(--danger)] text-[12.5px]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  El periodo {resolvedTarget.label} está cerrado. Elige otro mes o reábrelo en Configuración.
                </span>
              </div>
            )}

            {!resolvedTarget.closed &&
              resolvedTarget.existingCount > 0 &&
              inspection.kind !== 'attendance' && (
              <div className="p-3 bg-[var(--warning-bg)] border border-[var(--border)] rounded-[8px] space-y-2 text-[12.5px]">
                <div className="flex items-start gap-2 text-[var(--warning)] font-medium">
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {resolvedTarget.label} ya tiene {resolvedTarget.existingCount} registro(s). Se guardará un punto de restauración interno antes de reemplazarlos (recuperable desde Configuración).
                  </span>
                </div>
                {inspection.kind === 'template' && (
                  <label className="flex items-center gap-2 cursor-pointer text-[var(--text)]">
                    <input
                      type="checkbox"
                      checked={replaceExisting}
                      onChange={(e) => setReplaceExisting(e.target.checked)}
                      className="accent-[var(--primary)]"
                    />
                    <span>Reemplazar registros previos del mes (desmarcar para combinar)</span>
                  </label>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
