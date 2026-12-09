import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { useApp } from '../store';
import { refreshWorkerRoster } from '../workerDirectory';
import {
  commitScannedSchedules,
  scanWorkbookSchedulesAsync,
  type DetectedScheduleGroup,
  type WorkbookScheduleScanResult,
} from '../excel';
import {
  SchedulePreviewStep,
  ScheduleScanProgressBar,
  type ScheduleCalcSettings,
  type ScheduleScanProgress,
} from './SchedulePreviewStep';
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
  const { db, mutate, pid, toast, alertError, notify } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const scanSeqRef = useRef(0);

  const [fileName, setFileName] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScheduleScanProgress | null>(null);
  const [scanResult, setScanResult] = useState<WorkbookScheduleScanResult | null>(null);
  const [groups, setGroups] = useState<DetectedScheduleGroup[]>([]);
  const [calcSettings, setCalcSettings] = useState<ScheduleCalcSettings>({
    refrigerioMin: 60,
    defaultExpected: 480,
    autoApproveComplete: true,
  });

  const period = db.periods.find((p) => p.id === pid && !p.eliminado) || null;

  const liveScanResult=useMemo(()=>scanResult?{...scanResult,roster:refreshWorkerRoster(db,period?.id??null,scanResult.roster)}:null,[scanResult,db,period?.id]);

  useEffect(() => {
    if (!open) {
      scanSeqRef.current++;
      setFileName('');
      setScanning(false);
      setScanProgress(null);
      setScanResult(null);
      setGroups([]);
      setCalcSettings({
        refrigerioMin: 60,
        defaultExpected: 480,
        autoApproveComplete: true,
      });
    }
  }, [open]);

  const runScan = useCallback(
    async (buf: ArrayBuffer) => {
      if (!period) return;
      const seq = ++scanSeqRef.current;
      setScanning(true);
      setScanProgress({
        index: 0,
        total: 1,
        sheetName: '',
        stage: 'Detectando hojas y analizando horarios...',
      });
      try {
        const res = await scanWorkbookSchedulesAsync(
          db,
          buf,
          period.id,
          {
            targetYear: period.anio,
            targetMonth: period.mes,
            refrigerioMin: calcSettings.refrigerioMin,
            defaultExpected: calcSettings.defaultExpected,
            autoApproveComplete: calcSettings.autoApproveComplete,
          },
          (prog) => {
            if (seq === scanSeqRef.current) setScanProgress(prog);
          }
        );
        if (seq !== scanSeqRef.current) return;

        // If imported directly from a single worker's calendar and a single unassigned group was detected, pre-link defaultPayId
        const normalizedGroups =
          defaultPayId && res.groups.length === 1 && !res.groups[0].assignedPayId
            ? res.groups.map((g) => ({
                ...g,
                assignedPayId: defaultPayId,
                matchConfidence: 'suggested' as const,
              }))
            : res.groups;

        setScanResult(res);
        setGroups(normalizedGroups);
      } catch (err) {
        if (seq === scanSeqRef.current) {
          setScanResult(null);
          setGroups([]);
          alertError('Lectura de horarios', err);
        }
      } finally {
        if (seq === scanSeqRef.current) {
          setScanning(false);
        }
      }
    },
    [db, period, calcSettings, defaultPayId, alertError]
  );

  const handleFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      setFileName(file.name);
      setScanResult(null);
      setGroups([]);
      await runScan(buf);
    } catch (err) {
      alertError('Lectura de archivo', err);
    }
  };

  const handleConfirm = () => {
    if (!period || !scanResult || groups.length === 0) return;
    try {
      let summaryMsg = '';
      let savedCount = 0;
      mutate((d) => {
        const res = commitScannedSchedules(d, period.id, groups, liveScanResult?.roster || []);
        savedCount = res.saved;
        if (res.saved === 0 && res.errors.length > 0) {
          throw new Error(res.errors[0]);
        }
        summaryMsg = `${res.saved} jornada(s) guardadas (${res.confirmedDays} confirmadas, ${res.pendingDays} por revisar${
          res.absentDays > 0 ? `, ${res.absentDays} falta(s)` : ''
        })${res.skippedUnassignedGroups > 0 ? ` · ${res.skippedUnassignedGroups} sin asignar` : ''}`;
      });
      if (savedCount > 0) {
        notify(summaryMsg);
        toast(summaryMsg);
      } else {
        toast('No hubo jornadas asignadas para guardar', 'warning');
      }
      onClose();
    } catch (err) {
      alertError('Importar asistencias', err);
    }
  };

  const readyGroupsCount = groups.filter((g) => !g.ignored && Boolean(g.assignedPayId)).length;
  const readyDaysCount = groups
    .filter((g) => !g.ignored && Boolean(g.assignedPayId))
    .reduce((acc, g) => acc + g.entries.length, 0);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Importar y revisar horarios (Excel / CSV)"
      subtitle={
        period
          ? `Periodo destino: ${period.mes} ${period.anio}. Analiza todas las pestañas, busca trabajadores y revisa confirmados vs por revisar antes de guardar.`
          : 'Selecciona un periodo abierto.'
      }
      maxWidth={scanResult || scanning ? 'max-w-5xl' : 'max-w-2xl'}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button
            kind="primary"
            disabled={scanning || readyDaysCount === 0}
            onClick={handleConfirm}
          >
            {scanning
              ? 'Analizando...'
              : `OK · Guardar y calcular días (${readyGroupsCount} · ${readyDaysCount} d.)`}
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
          className="border-2 border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--hover)] hover:border-[var(--primary)] rounded-[8px] p-4 text-center cursor-pointer transition-colors"
        >
          <div className="w-9 h-9 rounded-[8px] bg-[var(--primary-soft)] text-[var(--primary)] mx-auto mb-1.5 flex items-center justify-center">
            <Upload className="w-4 h-4" />
          </div>
          <div className="font-semibold text-[13.5px]">
            {fileName || 'Seleccionar Excel o CSV de horarios / asistencias (.xlsx, .xls, .csv)'}
          </div>
          <p className="text-[12px] text-[var(--muted)] mt-0.5">
            Lee hojas individuales por nombre (ej. D alexan, Marcos, Jorge), capturas/imágenes pegadas dentro del Excel, matrices (1–31) y tablas diarias.
          </p>
        </div>

        {scanning && <ScheduleScanProgressBar progress={scanProgress} />}

        {!scanning && scanResult && groups.length === 0 && (
          <div className="p-4 border border-[var(--border)] rounded-[8px] bg-[var(--surface-subtle)] text-[var(--muted)] space-y-2">
            <div>
              No se detectaron horarios ni fechas del periodo {period?.mes} {period?.anio} en este archivo
              {scanResult.ocrImagesScanned ? ` (se revisaron ${scanResult.ocrImagesScanned} imagen(es) incrustadas)` : ''}.
            </div>
            {scanResult.outOfPeriodDates.length > 0 && (
              <div className="text-[var(--warning)]">
                Se encontraron fechas de otro mes: {scanResult.outOfPeriodDates.join(', ')}.
              </div>
            )}
            {scanResult.ocrErrors && scanResult.ocrErrors.length > 0 && (
              <div className="p-2.5 rounded-[6px] bg-[var(--danger-bg)] border border-[var(--border)] text-[var(--danger)] text-[12px]">
                Error al leer imágenes del Excel: {scanResult.ocrErrors[0]}
              </div>
            )}
          </div>
        )}

        {!scanning && scanResult && groups.length > 0 && (
          <SchedulePreviewStep
            scanning={scanning}
            scanProgress={scanProgress}
            scanResult={liveScanResult}
            targetPeriodId={period?.id??null}
            groups={groups}
            onChangeGroups={setGroups}
            calcSettings={calcSettings}
            onChangeCalcSettings={setCalcSettings}
          />
        )}
      </div>
    </Modal>
  );
}
