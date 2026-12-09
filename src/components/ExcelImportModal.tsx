import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, ShieldCheck, Upload } from 'lucide-react';
import { MONTHS } from '../types';
import { refreshWorkerRoster } from '../workerDirectory';
import { useApp } from '../store';
import { addAudit, createPreImportBackup } from '../services';
import {
  commitScannedSchedules,
  defaultBrowserOcrImageFn,
  type SheetOcrImageResult,
  importWorkbook,
  inspectWorkbook,
  scanWorkbookSchedulesAsync,
  type DetectedScheduleGroup,
  type WorkbookInspection,
  type WorkbookScheduleScanResult,
} from '../excel';
import {
  SchedulePreviewStep,
  ScheduleScanProgressBar,
  type ScheduleCalcSettings,
  type ScheduleScanProgress,
} from './SchedulePreviewStep';
import { Button, Modal } from './UI';

type ImportTargetMode = 'current' | 'new_month' | 'template_period';

export function ExcelImportModal({
  open,
  hidden = false,
  sessionPid,
  sessionYear,
  onSuspend,
  onClose,
}: {
  open: boolean;
  hidden?: boolean;
  sessionPid: number | null;
  sessionYear: number;
  onSuspend: () => void;
  onClose: () => void;
}) {
  const { db, mutate, company, setCompany, selectPeriod, toast, alertError, notify } = useApp();
  const pid = sessionPid;
  const year = sessionYear;
  const fileRef = useRef<HTMLInputElement>(null);
  const scanSeqRef = useRef(0);
  // The baseline is captured once per import; a new worker must never be silently removed by a replacement.
  const baselinePayIds = useRef(new Set(db.pays.map(p => p.id)));
  useEffect(() => () => { scanSeqRef.current++; }, []);

  const [step, setStep] = useState<1 | 2>(1);
  const [fileName, setFileName] = useState<string>('');
  const [buffer, setBuffer] = useState<ArrayBuffer | null>(null);
  const [inspection, setInspection] = useState<WorkbookInspection | null>(null);
  const [targetMode, setTargetMode] = useState<ImportTargetMode>('current');
  const [replaceExisting, setReplaceExisting] = useState<boolean>(true);
  const [targetYear, setTargetYear] = useState<string>(String(year));
  const [targetMonth, setTargetMonth] = useState<string>('Diciembre');
  const [fixSwappedNames, setFixSwappedNames] = useState<boolean>(true);

  const [scanning, setScanning] = useState<boolean>(false);
  const [scanProgress, setScanProgress] = useState<ScheduleScanProgress | null>(null);
  const [scanResult, setScanResult] = useState<WorkbookScheduleScanResult | null>(null);
  const [groups, setGroups] = useState<DetectedScheduleGroup[]>([]);
  const [calcSettings, setCalcSettings] = useState<ScheduleCalcSettings>({
    refrigerioMin: 60,
    defaultExpected: 480,
    autoApproveComplete: true,
  });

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
      scanSeqRef.current++;
      setStep(1);
      setFileName('');
      setBuffer(null);
      setInspection(null);
      setTargetMode(periodOpen ? 'current' : 'new_month');
      setReplaceExisting(true);
      setFixSwappedNames(true);
      setScanning(false);
      setScanProgress(null);
      setScanResult(null);
      setGroups([]);
    } else {
      setTargetYear(suggestEmptyMonth.y);
      setTargetMonth(suggestEmptyMonth.m);
      setTargetMode(periodOpen ? 'current' : 'new_month');
      setReplaceExisting(true);
    }
  // Initialize once; navigation and database changes must not reset an in-progress import.
  }, [open]);

  const resolvedTarget = useMemo(() => {
    if (!inspection) {
      return {
        chosenYear: period?.anio ?? Number(targetYear || year),
        chosenMonth: period?.mes ?? targetMonth.trim(),
        targetPid: period?.id ?? null,
        existingCount: 0,
        label: '',
        closed: false,
      };
    }

    if (targetMode === 'current' && period) {
      return {
        chosenYear: period.anio,
        chosenMonth: period.mes,
        targetPid: period.id,
        existingCount: db.pays.filter((p) => p.periodo === period.id && !p.eliminado).length,
        label: `${period.mes} ${period.anio}`,
        closed: Boolean(period.cerrado),
      };
    }

    if (
      targetMode === 'template_period' &&
      (inspection.kind === 'template' || inspection.kind === 'flat') &&
      inspection.year &&
      inspection.month
    ) {
      const y = Number(inspection.year);
      const m = inspection.month.trim();
      const match = activePeriods.find((p) => p.anio === y && p.mes === m);
      return {
        chosenYear: y,
        chosenMonth: m,
        targetPid: match?.id ?? null,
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
      chosenYear: Number.isInteger(y) ? y : year,
      chosenMonth: MONTHS.includes(m as (typeof MONTHS)[number]) ? m : 'Enero',
      targetPid: match?.id ?? null,
      existingCount: match
        ? db.pays.filter((p) => p.periodo === match.id && !p.eliminado).length
        : 0,
      label: `${m} ${y}`,
      closed: Boolean(match?.cerrado),
    };
  }, [inspection, targetMode, period, activePeriods, db.pays, targetYear, targetMonth, year]);

  const newlyAddedPays = db.pays.filter(p => !p.eliminado && p.periodo === resolvedTarget.targetPid && !baselinePayIds.current.has(p.id));
  const liveScanResult = useMemo(() => {
    if (!scanResult) return null;
    const replacing = replaceExisting && inspection?.kind !== 'attendance';
    const previews = scanResult.roster.filter(r=>r.id.startsWith('__preview_'));
    const represented = (id:string) => {
      const p=db.pays.find(x=>x.id===id); const person=p&&db.people.find(x=>x.id===p.persona);
      if(!p||!person)return false;
      const norm=(v:string)=>v.trim().toLowerCase();
      const regime=(v:string)=>/planilla/i.test(v)?'planilla':/rh|honorario/i.test(v)?'rh':norm(v);
      return previews.some(r=>((person.dni&&r.dni===person.dni)||(!person.dni&&norm(r.fullName)===norm(`${person.apellidos} ${person.nombres}`)))&&norm(r.empresa)===norm(p.empresa)&&regime(r.regimen)===regime(p.regimen));
    };
    return {...scanResult,roster:refreshWorkerRoster(db,resolvedTarget.targetPid,scanResult.roster,id=>!replacing||!baselinePayIds.current.has(id)||!represented(id))};
  }, [scanResult, db.pays, db.people, resolvedTarget.targetPid, replaceExisting, inspection?.kind]);

  const runScheduleScan = useCallback(
    async (
      buf: ArrayBuffer,
      info: WorkbookInspection,
      scanTarget: { chosenYear: number; chosenMonth: string; targetPid: number | null; existingCount: number },
      opts: {
        fixNames: boolean;
        replace: boolean;
        calc: ScheduleCalcSettings;
        jumpToStep2OnAttendance?: boolean;
      }
    ) => {
      const seq = ++scanSeqRef.current;
      setScanning(true);
      setScanProgress({
        index: 0,
        total: 1,
        sheetName: '',
        stage: 'Analizando hojas del archivo Excel...',
      });
      try {
        const engine=db.settings.ocrEngine || 'local';
        const sendExternal=engine !== 'local' && !!window.electronWindow?.ocrAttendance && window.confirm(`¿Autoriza enviar las imágenes de asistencia de este Excel a ${engine==='gemini'?'Google Gemini':'OpenAI'}? Pueden contener datos personales. Si cancela, se usará OCR local.`);
        const res = await scanWorkbookSchedulesAsync(
          db,
          buf,
          scanTarget.targetPid,
          {
            targetYear: scanTarget.chosenYear,
            targetMonth: scanTarget.chosenMonth,
            fixSwappedNames: opts.fixNames,
            replaceExisting: opts.replace && info.kind !== 'attendance',
            refrigerioMin: opts.calc.refrigerioMin,
            defaultExpected: opts.calc.defaultExpected,
            autoApproveComplete: opts.calc.autoApproveComplete,
            ocrImageFn: sendExternal ? async (params)=> {
              const response=await window.electronWindow!.ocrAttendance!({dataUrl:params.dataUrl,monthLabel:params.monthLabel,year:params.year,provider:engine,authorized:true});
              return response as SheetOcrImageResult;
            } : defaultBrowserOcrImageFn,
          },
          (prog) => {
            if (seq === scanSeqRef.current) {
              setScanProgress(prog);
            }
          }
        );
        if (seq !== scanSeqRef.current) return;
        setScanResult(res);
        setGroups(res.groups);
        if (opts.jumpToStep2OnAttendance && info.kind === 'attendance' && res.groups.length > 0) {
          setStep(2);
        }
      } catch (err) {
        if (seq === scanSeqRef.current) {
          setScanResult(null);
          setGroups([]);
          alertError('Análisis de horarios', err);
        }
      } finally {
        if (seq === scanSeqRef.current) {
          setScanning(false);
        }
      }
    },
    [db, alertError]
  );

  // Re-run scan automatically if user changes target period / normalization options on Step 1
  useEffect(() => {
    if (!open || !buffer || !inspection || step !== 1) return;
    runScheduleScan(
      buffer,
      inspection,
      {
        chosenYear: resolvedTarget.chosenYear,
        chosenMonth: resolvedTarget.chosenMonth,
        targetPid: resolvedTarget.targetPid,
        existingCount: resolvedTarget.existingCount,
      },
      {
        fixNames: fixSwappedNames,
        replace: replaceExisting,
        calc: calcSettings,
        jumpToStep2OnAttendance: false,
      }
    );
    // Intentionally scoped to Step 1 target/option edits; calcSettings edits on Step 2 recompute locally without re-scanning
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    targetMode,
    targetYear,
    targetMonth,
    fixSwappedNames,
    replaceExisting,
  ]);

  const handleFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const info = inspectWorkbook(buf);
      setStep(1);
      setFileName(file.name);
      setBuffer(buf);
      setInspection(info);
      setScanResult(null);
      setGroups([]);

      let nextMode: ImportTargetMode = targetMode;
      const nextFixNames = info.kind === 'original' && info.swappedNameRows.length > 0 ? true : fixSwappedNames;

      if (periodOpen && period) {
        nextMode = 'current';
        setTargetMode('current');
        setReplaceExisting(true);
      } else {
        nextMode =
          info.kind === 'template' || (info.kind === 'flat' && info.year && info.month)
            ? 'template_period'
            : 'new_month';
        setTargetMode(nextMode);
        setReplaceExisting(true);
      }
      if (info.kind === 'original' && info.swappedNameRows.length > 0) {
        setFixSwappedNames(true);
      }

      // Compute immediate target so the first scan launches right away
      let initYear = period?.anio ?? Number(targetYear || year);
      let initMonth = period?.mes ?? targetMonth.trim();
      let initPid: number | null = period?.id ?? null;
      if (nextMode === 'template_period' && (info.kind === 'template' || info.kind === 'flat') && info.year && info.month) {
        initYear = Number(info.year);
        initMonth = info.month.trim();
        initPid = activePeriods.find((p) => p.anio === initYear && p.mes === initMonth)?.id ?? null;
      } else if (nextMode === 'new_month') {
        initYear = Number(targetYear) || year;
        initMonth = targetMonth.trim();
        initPid = activePeriods.find((p) => p.anio === initYear && p.mes === initMonth)?.id ?? null;
      }

      void runScheduleScan(
        buf,
        info,
        {
          chosenYear: initYear,
          chosenMonth: initMonth,
          targetPid: initPid,
          existingCount: initPid ? db.pays.filter((p) => p.periodo === initPid && !p.eliminado).length : 0,
        },
        {
          fixNames: nextFixNames,
          replace: true,
          calc: calcSettings,
          jumpToStep2OnAttendance: true,
        }
      );
    } catch (err) {
      alertError('Lectura de Excel', err);
      setBuffer(null);
      setInspection(null);
      setFileName('');
      setScanResult(null);
      setGroups([]);
    }
  };

  const templateMismatch =
    (inspection?.kind === 'template' || inspection?.kind === 'flat') &&
    Boolean(inspection.year && inspection.month) &&
    Boolean(period) &&
    (String(period?.anio) !== inspection.year || period?.mes !== inspection.month);

  const inspectionIssues = useMemo(() => {
    if (!inspection) return [];
    if (inspection.kind === 'flat' || inspection.kind === 'original') {
      return inspection.issues;
    }
    return [];
  }, [inspection]);

  const blockingErrors = useMemo(
    () => inspectionIssues.filter((i) => i.severity === 'error'),
    [inspectionIssues]
  );

  const handleConfirm = () => {
    if (!buffer || !inspection) return;
    try {
      let chosenYear = resolvedTarget.chosenYear;
      let chosenMonth = resolvedTarget.chosenMonth;
      let targetPid = resolvedTarget.targetPid ?? 0;

      if (targetMode === 'current') {
        if (!period || period.cerrado) {
          throw new Error('Selecciona un periodo abierto o crea un mes destino.');
        }
        chosenYear = period.anio;
        chosenMonth = period.mes;
        targetPid = period.id;
      } else {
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

      const hasSchedulePreview = groups.length > 0 && Boolean(scanResult);
      let summary = '';
      let shouldResetCompanyFilter = false;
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

        const preserving = existingCountInTarget > 0 && replaceExisting && inspection.kind !== 'attendance'
          ? d.pays.filter(p => p.periodo === targetPid && !p.eliminado && (!baselinePayIds.current.has(p.id) || groups.some(g=>!g.ignored&&g.assignedPayId===p.id))) : [];
        const preserveIds = new Set(preserving.map(p => p.id));
        if (d.attendance.some(a => preserveIds.has(a.pago)) || d.adjustments.some(a => preserveIds.has(a.pago)) || d.justifications.some(a => preserveIds.has(a.pago)) || d.calculations.some(a => preserveIds.has(a.pago)) || d.documents.some(a => a.pago && preserveIds.has(a.pago)) || d.relations.some(a => preserveIds.has(a.origen) || preserveIds.has(a.destino))) {
          throw new Error('Hay registros nuevos vinculados a trabajadores añadidos durante esta importación. Para no perderlos, importa solo asistencia o selecciona otro periodo.');
        }
        if (inspection.kind !== 'attendance') {
          summary = importWorkbook(d, buffer, targetPid, {
            replaceExisting: existingCountInTarget > 0 && replaceExisting,
            ignorePeriodMismatch: targetMode !== 'template_period',
            dateFormatPreference: 'DMY',
            fixSwappedNames,
            skipAutoAttendance: hasSchedulePreview,
          });
        }

        for (const p of preserving) {
          if (d.pays.some(x => !x.eliminado && x.periodo === targetPid && x.persona === p.persona && x.empresa.toLowerCase() === p.empresa.toLowerCase() && (x.regimen.toLowerCase() === p.regimen.toLowerCase() || (/rh|honorario/i.test(x.regimen) && /rh|honorario/i.test(p.regimen))))) {
            throw new Error('El Excel también contiene un trabajador añadido durante esta importación. Para evitar duplicar o reemplazar su vínculo manual, revisa el archivo o utiliza otro periodo.');
          }
          d.pays.push(p);
        }
        if (preserving.length) summary += ` · ${preserving.length} vínculo(s) nuevo(s) conservado(s)`;
        if (hasSchedulePreview && liveScanResult) {
          const attRes = commitScannedSchedules(d, targetPid, groups, liveScanResult.roster);
          const attSummary = `${attRes.saved} día(s) calculados (${attRes.confirmedDays} confirmados, ${attRes.pendingDays} por revisar${
            attRes.absentDays > 0 ? `, ${attRes.absentDays} inasistencia(s)` : ''
          })${attRes.skippedUnassignedGroups > 0 ? ` · ${attRes.skippedUnassignedGroups} sin asignar` : ''}`;
          summary = summary ? `${summary} · ${attSummary}` : attSummary;
        }

        if (company !== 'Todas') {
          const anyInPeriod = d.pays.some((p) => p.periodo === targetPid && !p.eliminado);
          const matchingCompany = d.pays.some(
            (p) => p.periodo === targetPid && !p.eliminado && p.empresa === company
          );
          if (anyInPeriod && !matchingCompany) {
            shouldResetCompanyFilter = true;
          }
        }
      });

      if (shouldResetCompanyFilter) {
        setCompany('Todas');
      }
      selectPeriod(chosenYear, targetPid);
      notify(summary || `Importado en ${chosenMonth} ${chosenYear}`);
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

  const canConfirm = Boolean(buffer && inspection) && !resolvedTarget.closed && !scanning;
  const hasSchedules = groups.length > 0;
  const activeGroupsCount = groups.filter((g) => !g.ignored && Boolean(g.assignedPayId)).length;

  return (
    <Modal
      open={open}
      hidden={hidden}
      onSuspend={onSuspend}
      dismissOnBackdrop={false}
      onClose={onClose}
      title={step === 2 ? 'Revisar horarios y asignaciones del Excel' : 'Importar Excel'}
      subtitle={
        step === 2
          ? `Destino: ${resolvedTarget.label} · Busca y confirma trabajador, días trabajados y marcaciones por revisar antes de guardar.`
          : period
            ? `Periodo actual: ${period.mes} ${period.anio} (${period.cerrado ? 'Cerrado' : 'Abierto'})`
            : 'Selecciona o crea un mes destino al importar.'
      }
      maxWidth={step === 2 ? 'max-w-5xl' : 'max-w-xl'}
      footer={
        step === 2 ? (
          <>
            <Button onClick={() => setStep(1)}>← Volver a opciones</Button>
            <div className="flex items-center gap-2">
              <Button onClick={onClose}>Cancelar</Button>
              <Button kind="primary" disabled={!canConfirm} onClick={handleConfirm}>
                OK · Guardar y calcular días ({activeGroupsCount})
              </Button>
            </div>
          </>
        ) : (
          <>
            <Button onClick={onClose}>Cancelar</Button>
            {hasSchedules ? (
              <Button
                kind="primary"
                disabled={!canConfirm}
                onClick={() => setStep(2)}
              >
                <span>Siguiente: Revisar horarios ({groups.length})</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            ) : (
              <Button kind="primary" disabled={!canConfirm} onClick={handleConfirm}>
                {scanning
                  ? 'Analizando Excel...'
                  : blockingErrors.length > 0
                    ? 'Importar filas válidas'
                    : 'Confirmar importación'}
              </Button>
            )}
          </>
        )
      }
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--muted)]">
        <span>La importación se conserva al cambiar de pantalla. Destino: {resolvedTarget.label || (period ? `${period.mes} ${period.anio}` : 'por seleccionar')}.</span>
        <Button size="sm" onClick={onSuspend}>Ir a otra pantalla</Button>
        {newlyAddedPays.length > 0 && <span className="w-full">{newlyAddedPays.length} vínculo(s) nuevo(s) disponible(s); se conservarán si no hay conflicto.</span>}
      </div>
      {step === 2 ? (
        <SchedulePreviewStep
          scanning={scanning}
          scanProgress={scanProgress}
          scanResult={liveScanResult}
          targetPeriodId={resolvedTarget.targetPid}
          groups={groups}
          onChangeGroups={setGroups}
          calcSettings={calcSettings}
          onChangeCalcSettings={setCalcSettings}
        />
      ) : (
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
            className="border-2 border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--hover)] hover:border-[var(--primary)] rounded-[8px] p-6 text-center cursor-pointer transition-colors"
          >
            <div className="w-10 h-10 rounded-[8px] bg-[var(--primary-soft)] text-[var(--primary)] mx-auto mb-2 flex items-center justify-center">
              <Upload className="w-5 h-5" />
            </div>
            <div className="font-semibold text-[13.5px]">
              {fileName || 'Haz clic para seleccionar un archivo Excel (.xlsx / .csv)'}
            </div>
            <p className="text-[12px] text-[var(--muted)] mt-1">
              Detecta automáticamente planilla, hojas por trabajador (ej. Marcos, Jorge) y marcaciones de asistencia.
            </p>
          </div>

          {scanning && <ScheduleScanProgressBar progress={scanProgress} />}

          {!scanning && scanResult && scanResult.ocrErrors && scanResult.ocrErrors.length > 0 && (
            <div className="p-3 bg-[var(--danger-bg)] border border-[var(--border)] rounded-[8px] flex items-start gap-2 text-[var(--danger)] text-[12px]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Error al analizar capturas incrustadas en el Excel: {scanResult.ocrErrors[0]}
              </span>
            </div>
          )}

          {!scanning && scanResult && groups.length > 0 && (
            <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[8px] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0 mt-0.5" />
                <div className="text-[12.5px]">
                  <div className="font-semibold text-[var(--text)]">
                    Horarios detectados en {groups.length} trabajador(es) / bloque(s)
                  </div>
                  <div className="text-[var(--muted)] text-[12px]">
                    Hojas: {scanResult.scheduleSheets.join(', ')} · Pulsa "Siguiente" para buscar, confirmar o revisar antes de guardar.
                  </div>
                </div>
              </div>
              <Button size="sm" onClick={() => setStep(2)}>
                <span>Abrir buscador y vista previa</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}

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
                      {inspection.workerNotesCount > 0 && (
                        <span className="ml-2 text-[12px] text-[var(--muted)]">
                          · {inspection.workerNotesCount} observación(es) en pestañas
                        </span>
                      )}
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
                ) : inspection.kind === 'flat' ? (
                  <>
                    <div>
                      <span className="text-[var(--muted)]">Formato:</span>{' '}
                      <strong className="font-semibold">Exportación plana (Personal / Asistencia)</strong>
                    </div>
                    {inspection.year && inspection.month && (
                      <div>
                        <span className="text-[var(--muted)]">Periodo indicado:</span>{' '}
                        <span className="font-medium">
                          {inspection.month} {inspection.year}
                        </span>
                      </div>
                    )}
                    <div className="text-[12px] text-[var(--muted)] font-mono tabular-nums">
                      {Object.entries(inspection.counts)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(' · ')}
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

              {inspection.kind === 'original' && inspection.swappedNameRows.length > 0 && (
                <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[8px] text-[12.5px]">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fixSwappedNames}
                      onChange={(e) => setFixSwappedNames(e.target.checked)}
                      className="accent-[var(--primary)]"
                    />
                    <span>
                      Corregir automáticamente {inspection.swappedNameRows.length} fila(s) con Apellidos/Nombres invertidos
                    </span>
                  </label>
                </div>
              )}

              {inspectionIssues.length > 0 && (
                <div className="border border-[var(--border)] rounded-[8px] overflow-hidden">
                  <div className="px-3 py-1.5 bg-[var(--surface-subtle)] border-b border-[var(--border)] text-[12px] font-semibold flex items-center justify-between">
                    <span>
                      Observaciones de validación ({inspectionIssues.length})
                    </span>
                    {blockingErrors.length > 0 && (
                      <span className="text-[var(--danger)]">
                        {blockingErrors.length} fila(s) con error se omitirán
                      </span>
                    )}
                  </div>
                  <div className="max-h-36 overflow-auto divide-y divide-[var(--border)] text-[12px]">
                    {inspectionIssues.slice(0, 40).map((iss, idx) => (
                      <div
                        key={idx}
                        className={`px-3 py-1.5 flex items-start gap-2 ${
                          iss.severity === 'error'
                            ? 'bg-[var(--danger-bg)] text-[var(--danger)]'
                            : 'bg-[var(--warning-bg)] text-[var(--warning)]'
                        }`}
                      >
                        <span className="font-mono shrink-0">
                          {iss.sheet} #{iss.rowNum}
                        </span>
                        <span className="text-[var(--text)]">{iss.message}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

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

                {(inspection.kind === 'template' || inspection.kind === 'flat') &&
                  inspection.year &&
                  inspection.month &&
                  templateMismatch && (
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
                          Usar el mes del archivo ({inspection.month} {inspection.year})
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
                    {(inspection.kind === 'template' || inspection.kind === 'flat') && (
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
      )}
    </Modal>
  );
}
