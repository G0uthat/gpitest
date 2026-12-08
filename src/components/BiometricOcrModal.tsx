import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarX,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  FileScan,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MONTHS } from '../types';
import { useApp } from '../store';
import {
  addAudit,
  getWritablePay,
  saveAttendance,
  uid,
} from '../services';
import {
  calcularHorasMensuales,
  normalizeTimeStr,
} from '../motor';
import { scanDocumentImage } from '../ocr';
import { Button, Modal } from './UI';

type OcrDayKind = 'Marcado' | 'Inasistencia' | 'Descanso';

interface EditableOcrDay {
  dia: number;
  tipo: OcrDayKind;
  m1: string;
  m2: string;
  m3: string;
  m4: string;
}

interface OcrDudaItem {
  dia: number;
  motivo: string;
}

interface QueuedStripItem {
  id: string;
  fileName: string;
  dataUrl: string;
  status: 'pending' | 'scanning' | 'ready' | 'error';
  errorMsg: string;
  noReloj: number | null;
  nombreReloj: string;
  payId: string;
  rows: EditableOcrDay[];
  dudas: OcrDudaItem[];
  sourceEngine: 'gemini' | 'local' | 'manual';
  existingDocId?: string;
}

function normStr(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ');
}

function readFileAsDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer la imagen'));
    reader.readAsDataURL(file);
  });
}

function matchWorkerFuzzy(
  nombreReloj: string,
  noReloj: number | null,
  links: {
    pay: { id: string; empresa: string; regimen: string };
    person?: { dni: string; apellidos: string; nombres: string };
  }[]
): { payId: string; ambiguousCount: number } {
  if (!links.length) return { payId: '', ambiguousCount: 0 };
  const query = normStr(nombreReloj);
  const queryTokens = query.split(' ').filter((t) => t.length >= 2);
  const clockStr = noReloj !== null ? String(noReloj) : '';

  const scored = links.map(({ pay, person }) => {
    if (!person) return { payId: pay.id, score: 0 };
    const full = normStr(`${person.apellidos} ${person.nombres}`);
    const fullTokens = full.split(' ').filter(Boolean);
    let score = 0;

    if (clockStr && person.dni && person.dni.endsWith(clockStr)) {
      score += 40;
    }
    if (query && full.includes(query)) {
      score += 60;
    }
    for (const qt of queryTokens) {
      if (fullTokens.some((ft) => ft === qt)) score += 25;
      else if (fullTokens.some((ft) => ft.startsWith(qt) || qt.startsWith(ft))) score += 15;
      else if (full.includes(qt)) score += 8;
    }
    return { payId: pay.id, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  if (!top || top.score < 15) return { payId: '', ambiguousCount: 0 };
  const closeMatches = scored.filter((s) => s.score >= top.score - 5 && s.score >= 15).length;
  return { payId: top.payId, ambiguousCount: closeMatches };
}

function rowsToDiasRecord(rows: EditableOcrDay[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const r of rows) {
    if (r.tipo !== 'Marcado') continue;
    if (!Number.isInteger(r.dia) || r.dia < 1 || r.dia > 31) continue;
    const raw = [r.m1, r.m2, r.m3, r.m4]
      .map((x) => normalizeTimeStr(x) || '')
      .filter(Boolean);
    if (raw.length > 0) {
      const key = String(r.dia);
      out[key] = out[key] ? [...out[key], ...raw] : raw;
    }
  }
  return out;
}

function buildRowsFromOcr(
  dias: Record<string, string[]>,
  faltasExplicitas: number[] = []
): EditableOcrDay[] {
  const byDay = new Map<number, EditableOcrDay>();
  for (const [dayKey, marks] of Object.entries(dias)) {
    const dia = Number(dayKey);
    if (!Number.isInteger(dia) || dia < 1 || dia > 31) continue;
    byDay.set(dia, {
      dia,
      tipo: 'Marcado',
      m1: marks[0] || '',
      m2: marks[1] || '',
      m3: marks[2] || '',
      m4: marks[3] || '',
    });
  }
  for (const fDay of faltasExplicitas) {
    if (!Number.isInteger(fDay) || fDay < 1 || fDay > 31) continue;
    if (!byDay.has(fDay)) {
      byDay.set(fDay, {
        dia: fDay,
        tipo: 'Inasistencia',
        m1: '',
        m2: '',
        m3: '',
        m4: '',
      });
    }
  }
  return Array.from(byDay.values()).sort((a, b) => a.dia - b.dia);
}

export function BiometricOcrModal({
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

  const [items, setItems] = useState<QueuedStripItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [refrigerioMin, setRefrigerioMin] = useState<string>('60');
  const [umbralHoras, setUmbralHoras] = useState<string>('6');
  const [corteMadrugada, setCorteMadrugada] = useState<string>('06:00');
  const [autoApproveValid, setAutoApproveValid] = useState<boolean>(true);
  const [workWeekMode, setWorkWeekMode] = useState<'lun-sab' | 'lun-vie'>('lun-sab');
  const [absenceScope, setAbsenceScope] = useState<'month' | 'span'>('month');
  const [isSaving, setIsSaving] = useState<boolean>(false);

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

  const targetLink = useMemo(
    () => (defaultPayId ? links.find((l) => l.pay.id === defaultPayId) || null : null),
    [defaultPayId, links]
  );

  const workerExistingDocs = useMemo(() => {
    if (!defaultPayId || !period) return [];
    return db.documents.filter(
      (d) =>
        !d.eliminado &&
        d.pago === defaultPayId &&
        d.periodo === period.id &&
        d.contenidoDataUrl.startsWith('data:image/')
    );
  }, [db.documents, defaultPayId, period]);

  const parseCutoffMin = (hhmm: string): number => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
    if (!m) return 360;
    return Math.min(720, Math.max(0, Number(m[1]) * 60 + Number(m[2])));
  };

  const calcOptions = useMemo(
    () => ({
      refrigerioMin: Math.max(0, Number(refrigerioMin) || 0),
      umbralJornadaMin: Math.max(0, Math.round((Number(umbralHoras) || 6) * 60)),
      corteMadrugadaMin: parseCutoffMin(corteMadrugada),
    }),
    [refrigerioMin, umbralHoras, corteMadrugada]
  );

  useEffect(() => {
    if (!open) {
      setItems([]);
      setActiveId(null);
      setZoom(1);
      setIsSaving(false);
    }
  }, [open]);

  const scanItemWithGemini = useCallback(
    async (itemId: string, dataUrl: string) => {
      setItems((prev) =>
        prev.map((it) =>
          it.id === itemId ? { ...it, status: 'scanning', errorMsg: '' } : it
        )
      );
      try {
        const res = await fetch('/api/ocr/attendance', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dataUrl,
            monthLabel: period?.mes || '',
            year: period?.anio || undefined,
          }),
        });
        const payload = (await res.json()) as {
          error?: string;
          no_reloj?: number | null;
          nombre_reloj?: string;
          dias?: Record<string, string[]>;
          faltas_explicitas?: number[];
          dudas?: OcrDudaItem[];
        };
        if (!res.ok) {
          throw new Error(payload.error || `Error OCR (${res.status})`);
        }
        const rows = buildRowsFromOcr(payload.dias || {}, payload.faltas_explicitas || []);
        const matched = defaultPayId
          ? { payId: defaultPayId, ambiguousCount: 0 }
          : matchWorkerFuzzy(
              payload.nombre_reloj || '',
              payload.no_reloj ?? null,
              links
            );
        setItems((prev) =>
          prev.map((it) =>
            it.id === itemId
              ? {
                  ...it,
                  status: 'ready',
                  errorMsg: '',
                  noReloj: payload.no_reloj ?? null,
                  nombreReloj: payload.nombre_reloj || '',
                  payId: it.payId || matched.payId || '',
                  rows,
                  dudas: Array.isArray(payload.dudas) ? payload.dudas : [],
                  sourceEngine: 'gemini',
                }
              : it
          )
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setItems((prev) =>
          prev.map((it) =>
            it.id === itemId ? { ...it, status: 'error', errorMsg: msg } : it
          )
        );
      }
    },
    [defaultPayId, links, period?.anio, period?.mes]
  );

  const scanItemLocally = async (itemId: string, dataUrl: string) => {
    setItems((prev) =>
      prev.map((it) =>
        it.id === itemId ? { ...it, status: 'scanning', errorMsg: '' } : it
      )
    );
    try {
      const localRes = await scanDocumentImage(dataUrl);
      const dias: Record<string, string[]> = {};
      for (const r of localRes.rows) {
        const dayNum = Number(r.day);
        if (Number.isInteger(dayNum) && dayNum >= 1 && dayNum <= 31) {
          const times = r.marks
            .split(/\s+/)
            .map((t) => normalizeTimeStr(t))
            .filter((t): t is string => Boolean(t));
          if (times.length > 0) dias[String(dayNum)] = times;
        }
      }
      const rows = buildRowsFromOcr(dias);
      setItems((prev) =>
        prev.map((it) =>
          it.id === itemId
            ? {
                ...it,
                status: 'ready',
                errorMsg: '',
                rows,
                dudas: [],
                sourceEngine: 'local',
              }
            : it
        )
      );
      toast(`Lectura local completada (${rows.length} día(s))`);
    } catch (err) {
      setItems((prev) =>
        prev.map((it) =>
          it.id === itemId
            ? {
                ...it,
                status: 'error',
                errorMsg: err instanceof Error ? err.message : 'Error en OCR local',
              }
            : it
        )
      );
    }
  };

  const enqueueDataUrls = useCallback(
    async (entries: { name: string; dataUrl: string; existingDocId?: string }[]) => {
      if (!opened) {
        alertError('OCR Asistencia', 'Selecciona o abre un mes para registrar asistencias.');
        return;
      }
      const added: QueuedStripItem[] = entries.map((e) => ({
        id: uid(),
        fileName: e.name,
        dataUrl: e.dataUrl,
        status: 'pending',
        errorMsg: '',
        noReloj: null,
        nombreReloj: '',
        payId: defaultPayId || '',
        rows: [],
        dudas: [],
        sourceEngine: 'gemini',
        existingDocId: e.existingDocId,
      }));
      if (added.length === 0) return;

      setItems((prev) => [...prev, ...added]);
      setActiveId((prev) => prev || added[0].id);

      for (const item of added) {
        await scanItemWithGemini(item.id, item.dataUrl);
      }
    },
    [alertError, defaultPayId, opened, scanItemWithGemini]
  );

  const enqueueFiles = useCallback(
    async (files: { file: File | Blob; name: string }[]) => {
      const prepared: { name: string; dataUrl: string }[] = [];
      for (const f of files) {
        if (f.file.size > 20 * 1024 * 1024) {
          alertError('OCR Asistencia', `El archivo "${f.name}" supera 20 MB.`);
          continue;
        }
        prepared.push({ name: f.name, dataUrl: await readFileAsDataUrl(f.file) });
      }
      if (prepared.length > 0) await enqueueDataUrls(prepared);
    },
    [alertError, enqueueDataUrls]
  );

  useEffect(() => {
    if (!open) return;
    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      const clipItems = e.clipboardData?.items;
      if (!clipItems) return;
      const images: { file: Blob; name: string }[] = [];
      for (const item of Array.from(clipItems)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            const ext = item.type.split('/')[1] || 'png';
            images.push({
              file: blob,
              name: `captura_${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.${ext}`,
            });
          }
        }
      }
      if (images.length > 0) {
        e.preventDefault();
        void enqueueFiles(images);
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [open, enqueueFiles]);

  const handleClipboardButton = async () => {
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
        toast('Pulsa Ctrl+V directamente para pegar una captura del portapapeles.');
        return;
      }
      const clipboardContents = await navigator.clipboard.read();
      const images: { file: Blob; name: string }[] = [];
      for (const item of clipboardContents) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const ext = imgType.split('/')[1] || 'png';
          images.push({
            file: blob,
            name: `portapapeles_${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.${ext}`,
          });
        }
      }
      if (images.length === 0) {
        toast('No hay ninguna imagen en el portapapeles. Copia una captura o usa Ctrl+V.');
        return;
      }
      await enqueueFiles(images);
    } catch {
      toast('Pulsa Ctrl+V directamente dentro de esta ventana para pegar la imagen.');
    }
  };

  const activeItem = items.find((it) => it.id === activeId) || items[0] || null;

  const activeSummary = useMemo(() => {
    if (!activeItem) return null;
    return calcularHorasMensuales(rowsToDiasRecord(activeItem.rows), calcOptions);
  }, [activeItem, calcOptions]);

  const activeAbsentDays = useMemo(() => {
    if (!activeItem) return [];
    return activeItem.rows
      .filter((r) => r.tipo === 'Inasistencia')
      .map((r) => r.dia)
      .sort((a, b) => a - b);
  }, [activeItem]);

  const progressStats = useMemo(() => {
    if (items.length === 0) return { pct: 0, done: 0, scanning: false };
    const done = items.filter((i) => i.status === 'ready' || i.status === 'error').length;
    const scanning = items.some((i) => i.status === 'scanning' || i.status === 'pending');
    const pct = Math.round((done / items.length) * 100);
    return { pct, done, scanning };
  }, [items]);

  const detectMissingDaysForActive = () => {
    if (!activeItem || !period) return;
    const monthNum = MONTHS.indexOf(period.mes as (typeof MONTHS)[number]) + 1;
    if (monthNum <= 0) return;
    const daysInMonth = new Date(period.anio, monthNum, 0).getDate();
    const holidaySet = new Set((db.settings.holidays || []).map((h) => h.fecha));

    // Check optional Fecha de ingreso inside this period
    let startDay = 1;
    let endDay = daysInMonth;
    if (absenceScope === 'span') {
      const markedDays = activeItem.rows
        .filter((r) => r.tipo === 'Marcado')
        .map((r) => r.dia);
      if (markedDays.length > 0) {
        startDay = Math.min(...markedDays);
        endDay = Math.max(...markedDays);
      }
    } else if (activeItem.payId) {
      const pay = db.pays.find((p) => p.id === activeItem.payId);
      if (pay) {
        try {
          const parsed = JSON.parse(pay.datos || '{}') as { banco?: { 'Fecha de ingreso'?: string } };
          const fi = parsed.banco?.['Fecha de ingreso'] || '';
          const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fi);
          if (m && Number(m[1]) === period.anio && Number(m[2]) === monthNum) {
            startDay = Math.max(1, Number(m[3]));
          }
        } catch {
          // ignore
        }
      }
    }

    const existingDays = new Set(activeItem.rows.map((r) => r.dia));
    const additions: EditableOcrDay[] = [];
    for (let d = startDay; d <= endDay; d++) {
      if (existingDays.has(d)) continue;
      const dt = new Date(period.anio, monthNum - 1, d);
      const dow = dt.getDay(); // 0 = Sun, 6 = Sat
      if (dow === 0) continue; // Skip Sundays
      if (workWeekMode === 'lun-vie' && dow === 6) continue;
      const iso = `${period.anio}-${String(monthNum).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (holidaySet.has(iso)) continue;
      additions.push({
        dia: d,
        tipo: 'Inasistencia',
        m1: '',
        m2: '',
        m3: '',
        m4: '',
      });
    }

    if (additions.length === 0) {
      toast('No se encontraron días laborables vacíos para marcar como falta.');
      return;
    }

    setItems((prev) =>
      prev.map((it) =>
        it.id === activeItem.id
          ? { ...it, rows: [...it.rows, ...additions].sort((a, b) => a.dia - b.dia) }
          : it
      )
    );
    toast(`${additions.length} día(s) laborable(s) sin marca añadidos como Inasistencia`);
  };

  const updateActiveRow = (rowIdx: number, field: keyof EditableOcrDay, val: string) => {
    if (!activeItem) return;
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== activeItem.id) return it;
        const nextRows = it.rows.map((r, idx) => {
          if (idx !== rowIdx) return r;
          if (field === 'dia') {
            return { ...r, dia: Number(val) || 0 };
          }
          if (field === 'tipo') {
            const nextTipo = val as OcrDayKind;
            return nextTipo === 'Marcado'
              ? { ...r, tipo: nextTipo }
              : { ...r, tipo: nextTipo, m1: '', m2: '', m3: '', m4: '' };
          }
          return { ...r, tipo: 'Marcado' as OcrDayKind, [field]: val };
        });
        return { ...it, rows: nextRows };
      })
    );
  };

  const addDayRow = (tipo: OcrDayKind = 'Marcado') => {
    if (!activeItem) return;
    const used = new Set(activeItem.rows.map((r) => r.dia));
    let nextDia = 1;
    while (used.has(nextDia) && nextDia < 31) nextDia++;
    setItems((prev) =>
      prev.map((it) =>
        it.id === activeItem.id
          ? {
              ...it,
              rows: [...it.rows, { dia: nextDia, tipo, m1: '', m2: '', m3: '', m4: '' }].sort(
                (a, b) => a.dia - b.dia
              ),
            }
          : it
      )
    );
  };

  const removeDayRow = (rowIdx: number) => {
    if (!activeItem) return;
    setItems((prev) =>
      prev.map((it) =>
        it.id === activeItem.id
          ? { ...it, rows: it.rows.filter((_, idx) => idx !== rowIdx) }
          : it
      )
    );
  };

  const copySummaryToClipboard = async () => {
    if (!activeItem || !activeSummary) return;
    const link = links.find((l) => l.pay.id === activeItem.payId);
    const label = link?.person
      ? `${link.person.apellidos} ${link.person.nombres} (${link.pay.empresa})`
      : activeItem.nombreReloj || activeItem.fileName;
    const faltasTxt =
      activeAbsentDays.length > 0 ? ` · Faltas: ${activeAbsentDays.length} día(s) (${activeAbsentDays.join(', ')})` : '';
    const text = `${label} · Brutas: ${activeSummary.totalBrutasLabel} (${activeSummary.brutasDecimal} h) · Netas: ${activeSummary.totalNetasLabel} (${activeSummary.netasDecimal} h)${faltasTxt}`;
    try {
      await navigator.clipboard.writeText(text);
      toast('Total copiado al portapapeles');
    } catch {
      toast(text);
    }
  };

  const handleConfirmAndSave = () => {
    if (!period || !opened) {
      alertError('OCR Asistencia', 'Selecciona un periodo abierto.');
      return;
    }
    const itemsToSave = items.filter((it) => it.rows.length > 0 || it.dataUrl);
    if (itemsToSave.length === 0) return;

    const unassignedWithRows = itemsToSave.filter((it) => it.rows.length > 0 && !it.payId);
    if (unassignedWithRows.length > 0) {
      setActiveId(unassignedWithRows[0].id);
      alertError(
        'Falta trabajador',
        `Asigna el trabajador correcto en "${unassignedWithRows[0].fileName}" antes de guardar.`
      );
      return;
    }

    const monthNum = MONTHS.indexOf(period.mes as (typeof MONTHS)[number]) + 1;
    if (monthNum <= 0) {
      alertError('OCR Asistencia', 'Mes del periodo inválido.');
      return;
    }

    setIsSaving(true);
    try {
      let savedDocs = 0;
      let savedDays = 0;
      let savedAbsences = 0;

      mutate((d) => {
        for (const it of itemsToSave) {
          if (it.payId) getWritablePay(d, it.payId);
          const diasDict = rowsToDiasRecord(it.rows);
          const summary = calcularHorasMensuales(diasDict, calcOptions);
          const dudaMap = new Map<number, string>();
          for (const dd of it.dudas) dudaMap.set(dd.dia, dd.motivo);

          let docId = it.existingDocId || '';
          const ocrSerialized = JSON.stringify({
            engine: it.sourceEngine,
            no_reloj: it.noReloj,
            nombre_reloj: it.nombreReloj,
            dias: diasDict,
            faltas_explicitas: it.rows.filter((r) => r.tipo === 'Inasistencia').map((r) => r.dia),
            dudas: it.dudas,
            summary,
          });

          if (docId) {
            const existingDoc = d.documents.find((x) => x.id === docId && !x.eliminado);
            if (existingDoc) {
              existingDoc.pago = it.payId || existingDoc.pago;
              existingDoc.ocr = ocrSerialized;
              existingDoc.confirmado = 1;
            } else {
              docId = '';
            }
          }
          if (!docId) {
            docId = uid();
            d.documents.push({
              id: docId,
              pago: it.payId || null,
              periodo: period.id,
              nombre: it.fileName,
              contenidoDataUrl: it.dataUrl,
              sha: `${it.fileName}-${it.dataUrl.length}`,
              ocr: ocrSerialized,
              confirmado: 1,
              eliminado: 0,
            });
          }
          savedDocs++;

          if (!it.payId) continue;

          // Save worked days (Marcado)
          for (const day of summary.dias) {
            const dt = new Date(Date.UTC(period.anio, monthNum - 1, day.dia));
            if (
              dt.getUTCFullYear() !== period.anio ||
              dt.getUTCMonth() !== monthNum - 1 ||
              dt.getUTCDate() !== day.dia
            ) {
              continue;
            }
            const dateStr = `${period.anio}-${String(monthNum).padStart(2, '0')}-${String(
              day.dia
            ).padStart(2, '0')}`;

            if (day.estado === 'ABSORBIDO_NOCTURNO') {
              const stale = d.attendance.find(
                (a) => a.pago === it.payId && a.fecha === dateStr && !a.eliminado
              );
              if (stale) stale.eliminado = 1;
              continue;
            }

            const hasDuda = dudaMap.has(day.dia);
            const isValid =
              (day.estado === 'OK' || day.estado === 'NOCTURNO') && !hasDuda;
            const noteParts = [
              hasDuda ? `Duda OCR: ${dudaMap.get(day.dia)}` : '',
              day.nota,
              `OCR: ${it.fileName}`,
            ].filter(Boolean);

            saveAttendance(d, {
              payId: it.payId,
              date: dateStr,
              marks: day.marcasAplicadas,
              breakMin: day.refrigerioAplicadoMin,
              expected: 480,
              status: 'Marcado',
              approved: autoApproveValid && isValid,
              overnight: day.nocturno,
              note: noteParts.join(' · '),
              documentId: docId,
              replace: true,
            });
            savedDays++;
          }

          // Save absent & rest days (Inasistencia / Descanso)
          for (const r of it.rows) {
            if (r.tipo === 'Marcado') continue;
            if (!Number.isInteger(r.dia) || r.dia < 1 || r.dia > 31) continue;
            const dt = new Date(Date.UTC(period.anio, monthNum - 1, r.dia));
            if (
              dt.getUTCFullYear() !== period.anio ||
              dt.getUTCMonth() !== monthNum - 1 ||
              dt.getUTCDate() !== r.dia
            ) {
              continue;
            }
            const dateStr = `${period.anio}-${String(monthNum).padStart(2, '0')}-${String(
              r.dia
            ).padStart(2, '0')}`;

            if (r.tipo === 'Inasistencia') {
              saveAttendance(d, {
                payId: it.payId,
                date: dateStr,
                marks: [],
                breakMin: 0,
                expected: 480,
                status: 'Inasistencia',
                approved: autoApproveValid,
                overnight: false,
                manual: 0,
                note: `Día faltado detectado en OCR (${it.fileName})`,
                documentId: docId,
                replace: true,
              });
              savedAbsences++;
              savedDays++;
            } else if (r.tipo === 'Descanso') {
              saveAttendance(d, {
                payId: it.payId,
                date: dateStr,
                marks: [],
                breakMin: 0,
                expected: 480,
                status: 'Descanso',
                approved: autoApproveValid,
                overnight: false,
                manual: 480,
                note: `Descanso marcado en OCR (${it.fileName})`,
                documentId: docId,
                replace: true,
              });
              savedDays++;
            }
          }
        }
        addAudit(
          d,
          'Guardar OCR asistencia',
          `${savedDocs} documento(s) · ${savedDays} jornada(s) (${savedAbsences} inasistencias)`
        );
      });

      toast(
        `Guardado: ${savedDays} registro(s) en Asistencia (${savedAbsences} día(s) faltado(s))`
      );
      onClose();
    } catch (err) {
      alertError('Guardar OCR', err);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Leer asistencia biométrica (OCR)"
      subtitle={
        targetLink?.person
          ? `Trabajador seleccionado: ${targetLink.person.apellidos} ${targetLink.person.nombres} (${targetLink.pay.empresa} · ${targetLink.pay.regimen}) · ${period?.mes || ''} ${period?.anio || ''}`
          : period
            ? `Periodo: ${period.mes} ${period.anio} · Transcribe la imagen, detecta días faltados y confirma.`
            : 'Crea o selecciona un periodo abierto para registrar asistencias.'
      }
      maxWidth="max-w-6xl"
      footer={
        <>
          <div className="text-[12px] text-[var(--muted)]">
            Al guardar, las inasistencias aprobadas se descontarán automáticamente en Calcular.
          </div>
          <div className="flex items-center gap-2">
            <Button onClick={onClose}>Cancelar</Button>
            <Button
              kind="primary"
              disabled={!opened || items.length === 0 || progressStats.scanning || isSaving}
              onClick={handleConfirmAndSave}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Confirmar y guardar ({items.length})</span>
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-3 text-[13px]">
        <input
          ref={fileRef}
          type="file"
          multiple
          accept=".png,.jpg,.jpeg,.webp"
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files || []).map((file) => ({
              file,
              name: file.name,
            }));
            e.target.value = '';
            if (files.length > 0) void enqueueFiles(files);
          }}
        />

        {/* Upload / Paste Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[8px] px-3 py-2.5">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const dropped = Array.from(e.dataTransfer.files)
                .filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name) || f.type.startsWith('image/'))
                .map((file) => ({ file, name: file.name }));
              if (dropped.length > 0) void enqueueFiles(dropped);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <Button kind="primary" disabled={!opened} onClick={() => fileRef.current?.click()}>
              <Upload className="w-3.5 h-3.5" />
              <span>Subir PNG / captura</span>
            </Button>
            <Button disabled={!opened} onClick={handleClipboardButton}>
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>Pegar (Ctrl+V)</span>
            </Button>
            {workerExistingDocs.length > 0 && (
              <Button
                disabled={!opened}
                onClick={() => {
                  const notYetQueued = workerExistingDocs.filter(
                    (doc) => !items.some((it) => it.existingDocId === doc.id)
                  );
                  if (notYetQueued.length === 0) {
                    toast('Ese documento ya está en la cola de lectura.');
                    return;
                  }
                  void enqueueDataUrls(
                    notYetQueued.map((doc) => ({
                      name: doc.nombre,
                      dataUrl: doc.contenidoDataUrl,
                      existingDocId: doc.id,
                    }))
                  );
                }}
              >
                <FileScan className="w-3.5 h-3.5" />
                <span>Leer adjunto guardado ({workerExistingDocs.length})</span>
              </Button>
            )}
          </div>

          {/* Calculation Config */}
          <div className="flex flex-wrap items-center gap-3 text-[12px]">
            <label className="flex items-center gap-1.5">
              <span className="text-[var(--muted)]">Refrig. (min):</span>
              <input
                type="number"
                min={0}
                max={180}
                value={refrigerioMin}
                onChange={(e) => setRefrigerioMin(e.target.value)}
                className="w-14 bg-[var(--bg)] border border-[var(--border)] rounded-[5px] px-2 py-0.5 font-mono"
              />
            </label>
            <label className="flex items-center gap-1.5">
              <span className="text-[var(--muted)]">Desde (h):</span>
              <input
                type="number"
                min={0}
                max={12}
                value={umbralHoras}
                onChange={(e) => setUmbralHoras(e.target.value)}
                className="w-12 bg-[var(--bg)] border border-[var(--border)] rounded-[5px] px-2 py-0.5 font-mono"
              />
            </label>
            <label className="flex items-center gap-1.5">
              <span className="text-[var(--muted)]">Corte madrug.:</span>
              <input
                type="text"
                value={corteMadrugada}
                onChange={(e) => setCorteMadrugada(e.target.value)}
                className="w-16 bg-[var(--bg)] border border-[var(--border)] rounded-[5px] px-2 py-0.5 font-mono"
              />
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer font-medium">
              <input
                type="checkbox"
                checked={autoApproveValid}
                onChange={(e) => setAutoApproveValid(e.target.checked)}
                className="accent-[var(--primary)]"
              />
              <span>Aprobar válidas y faltas al guardar</span>
            </label>
          </div>
        </div>

        {/* Batch Progress Bar */}
        {items.length > 0 && progressStats.scanning && (
          <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[6px] px-3 py-2 space-y-1">
            <div className="flex items-center justify-between text-[12px]">
              <span className="flex items-center gap-2 font-medium">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--primary)]" />
                <span>
                  Transcribiendo imagen con Gemini Vision ({progressStats.done}/{items.length})...
                </span>
              </span>
              <span className="font-mono tabular-nums text-[var(--primary)]">
                {progressStats.pct}%
              </span>
            </div>
            <div className="w-full h-1.5 bg-[var(--border)] rounded-[4px] overflow-hidden">
              <div
                className="h-full bg-[var(--primary)] transition-all duration-200"
                style={{ width: `${Math.max(8, progressStats.pct)}%` }}
              />
            </div>
          </div>
        )}

        {/* Queued Images Tabs */}
        {items.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)] pb-2">
            {items.map((it, idx) => {
              const isActive = activeItem?.id === it.id;
              return (
                <div
                  key={it.id}
                  onClick={() => setActiveId(it.id)}
                  className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-[6px] border text-[12px] cursor-pointer ${
                    isActive
                      ? 'bg-[var(--primary-soft)] border-[var(--primary)] font-semibold'
                      : 'bg-[var(--surface)] border-[var(--border)] hover:bg-[var(--hover)]'
                  }`}
                >
                  {it.status === 'scanning' || it.status === 'pending' ? (
                    <Loader2 className="w-3 h-3 animate-spin text-[var(--primary)]" />
                  ) : it.status === 'error' ? (
                    <AlertTriangle className="w-3 h-3 text-[var(--danger)]" />
                  ) : it.dudas.length > 0 ? (
                    <AlertTriangle className="w-3 h-3 text-[var(--warning)]" />
                  ) : (
                    <CheckCircle2 className="w-3 h-3 text-[var(--success)]" />
                  )}
                  <span className="truncate max-w-[160px]">
                    {it.nombreReloj ? `${idx + 1}. ${it.nombreReloj}` : `${idx + 1}. ${it.fileName}`}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setItems((prev) => prev.filter((x) => x.id !== it.id));
                      if (activeId === it.id) setActiveId(null);
                    }}
                    className="text-[var(--muted)] hover:text-[var(--danger)] cursor-pointer"
                    title="Quitar imagen"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Empty State or Side-by-Side Workspace */}
        {!activeItem ? (
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const dropped = Array.from(e.dataTransfer.files)
                .filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name) || f.type.startsWith('image/'))
                .map((file) => ({ file, name: file.name }));
              if (dropped.length > 0) void enqueueFiles(dropped);
            }}
            onClick={() => opened && fileRef.current?.click()}
            className="border-2 border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--hover)] rounded-[8px] p-10 text-center cursor-pointer transition-colors"
          >
            <FileScan className="w-8 h-8 text-[var(--primary)] mx-auto mb-2.5" />
            <div className="font-semibold text-[14px]">
              Arrastra tu PNG / captura del reloj biométrico aquí o pulsa Ctrl+V
            </div>
            <p className="text-[12px] text-[var(--muted)] mt-1">
              Extrae marcaciones por día, detecta automáticamente los días faltados (Inasistencia) y prepara el descuento exacto para liquidar.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left: Image Viewer */}
            <div className="lg:col-span-5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </Button>
                  <span className="font-mono text-[12px] w-12 text-center text-[var(--muted)]">
                    {Math.round(zoom * 100)}%
                  </span>
                  <Button
                    size="sm"
                    onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </Button>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    disabled={activeItem.status === 'scanning'}
                    onClick={() => void scanItemWithGemini(activeItem.id, activeItem.dataUrl)}
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Releer IA</span>
                  </Button>
                  <Button
                    size="sm"
                    disabled={activeItem.status === 'scanning'}
                    onClick={() => void scanItemLocally(activeItem.id, activeItem.dataUrl)}
                  >
                    <span>OCR local</span>
                  </Button>
                </div>
              </div>

              <div className="border border-[var(--border)] bg-[var(--surface-subtle)] rounded-[6px] overflow-auto h-[350px] p-1">
                <img
                  src={activeItem.dataUrl}
                  alt={activeItem.fileName}
                  style={{ transform: `scale(${zoom})`, transformOrigin: 'top left' }}
                  className="max-w-none bg-white"
                />
              </div>

              <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[6px] px-3 py-2 text-[12px] space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--muted)]">Cabecera detectada:</span>
                  <span className="font-mono font-semibold">
                    {activeItem.noReloj !== null ? `No: ${activeItem.noReloj} · ` : ''}
                    {activeItem.nombreReloj || 'Sin detectar'}
                  </span>
                </div>
                {activeItem.dudas.length > 0 && (
                  <div className="text-[var(--warning)] text-[11.5px]">
                    Dudas reportadas por OCR: {activeItem.dudas.map((d) => `Día ${d.dia} (${d.motivo})`).join(' · ')}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Worker Matcher + Absent-Day Detector + Editable Grid + Summary */}
            <div className="lg:col-span-7 space-y-2.5">
              {activeItem.status === 'error' && (
                <div className="p-3 bg-[var(--danger-bg)] border border-[var(--border)] rounded-[6px] text-[var(--danger)] text-[12.5px] flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold">Error en lectura OCR (Gemini Vision)</div>
                    <div className="mt-0.5">{activeItem.errorMsg}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      size="sm"
                      onClick={() => void scanItemWithGemini(activeItem.id, activeItem.dataUrl)}
                    >
                      Reintentar
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => void scanItemLocally(activeItem.id, activeItem.dataUrl)}
                    >
                      OCR local
                    </Button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-1 min-w-[240px]">
                  <label className="text-[12px] text-[var(--muted)] whitespace-nowrap">
                    Trabajador:
                  </label>
                  <select
                    value={activeItem.payId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setItems((prev) =>
                        prev.map((it) => (it.id === activeItem.id ? { ...it, payId: val } : it))
                      );
                    }}
                    className={`flex-1 bg-[var(--bg)] border rounded-[6px] px-2.5 py-1.5 text-[12.5px] font-medium ${
                      !activeItem.payId ? 'border-[var(--warning)]' : 'border-[var(--border)]'
                    }`}
                  >
                    <option value="">-- Seleccionar trabajador de la planilla --</option>
                    {links.map(({ pay, person }) => (
                      <option key={pay.id} value={pay.id}>
                        {person?.apellidos} {person?.nombres} · {pay.empresa} ({pay.regimen})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button size="sm" onClick={() => addDayRow('Marcado')}>
                    <Plus className="w-3.5 h-3.5" />
                    <span>Día</span>
                  </Button>
                  <Button size="sm" onClick={() => addDayRow('Inasistencia')}>
                    <CalendarX className="w-3.5 h-3.5" />
                    <span>+ Falta</span>
                  </Button>
                </div>
              </div>

              {/* Missing Days Auto-Detector Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[6px] px-3 py-1.5 text-[12px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[var(--muted)] font-medium">Días sin marca:</span>
                  <select
                    value={workWeekMode}
                    onChange={(e) => setWorkWeekMode(e.target.value as 'lun-sab' | 'lun-vie')}
                    className="bg-[var(--bg)] border border-[var(--border)] rounded-[5px] px-2 py-0.5 text-[11.5px]"
                  >
                    <option value="lun-sab">Lun–Sáb (sin dom/feriado)</option>
                    <option value="lun-vie">Lun–Vie (sin sáb/dom/feriado)</option>
                  </select>
                  <select
                    value={absenceScope}
                    onChange={(e) => setAbsenceScope(e.target.value as 'month' | 'span')}
                    className="bg-[var(--bg)] border border-[var(--border)] rounded-[5px] px-2 py-0.5 text-[11.5px]"
                  >
                    <option value="month">Todo el mes</option>
                    <option value="span">Entre 1ª y última marca</option>
                  </select>
                </div>
                <Button size="sm" onClick={detectMissingDaysForActive}>
                  <CalendarX className="w-3.5 h-3.5" />
                  <span>Detectar días faltados</span>
                </Button>
              </div>

              {/* Editable Marks & Absences Table */}
              <div className="border border-[var(--border)] rounded-[6px] overflow-auto max-h-[265px] bg-[var(--surface)]">
                <table className="w-full text-left border-collapse text-[12px]">
                  <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)] z-10">
                    <tr>
                      <th className="px-2 py-1.5 w-14 text-[var(--muted)]">Día</th>
                      <th className="px-2 py-1.5 text-[var(--muted)]">Tipo</th>
                      <th className="px-2 py-1.5 w-16 text-[var(--muted)]">M1</th>
                      <th className="px-2 py-1.5 w-16 text-[var(--muted)]">M2</th>
                      <th className="px-2 py-1.5 w-16 text-[var(--muted)]">M3</th>
                      <th className="px-2 py-1.5 w-16 text-[var(--muted)]">M4</th>
                      <th className="px-2 py-1.5 text-[var(--muted)]">Netas</th>
                      <th className="px-2 py-1.5 text-[var(--muted)]">Estado</th>
                      <th className="px-2 py-1.5 w-8"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeItem.rows.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-3 py-6 text-center text-[var(--muted)]">
                          {activeItem.status === 'scanning'
                            ? 'Leyendo marcaciones...'
                            : 'Sin días cargados. Añade un día o reintenta la lectura OCR.'}
                        </td>
                      </tr>
                    ) : (
                      activeItem.rows.map((row, idx) => {
                        const calcDay =
                          row.tipo === 'Marcado'
                            ? activeSummary?.dias.find((d) => d.dia === row.dia)
                            : undefined;
                        const duda = activeItem.dudas.find((d) => d.dia === row.dia);
                        const isAbsent = row.tipo === 'Inasistencia';
                        const isRed =
                          isAbsent ||
                          calcDay?.estado === 'REVISAR' ||
                          calcDay?.estado === 'ERROR';
                        const isYellow = Boolean(duda) && !isRed;
                        const rowBg = isRed
                          ? 'bg-[var(--danger-bg)]'
                          : isYellow
                            ? 'bg-[var(--warning-bg)]'
                            : idx % 2
                              ? 'bg-[var(--row-alt)]'
                              : '';

                        return (
                          <tr key={`${row.dia}-${idx}`} className={`border-b border-[var(--border)] ${rowBg}`}>
                            <td className="px-2 py-1">
                              <input
                                type="number"
                                min={1}
                                max={31}
                                value={row.dia || ''}
                                onChange={(e) => updateActiveRow(idx, 'dia', e.target.value)}
                                className="w-12 bg-[var(--bg)] border border-[var(--border)] rounded-[4px] px-1 py-0.5 font-mono text-center font-semibold"
                              />
                            </td>
                            <td className="px-1.5 py-1">
                              <select
                                value={row.tipo}
                                onChange={(e) => updateActiveRow(idx, 'tipo', e.target.value)}
                                className="bg-[var(--bg)] border border-[var(--border)] rounded-[4px] px-1.5 py-0.5 text-[11.5px]"
                              >
                                <option value="Marcado">Asistió</option>
                                <option value="Inasistencia">Falta</option>
                                <option value="Descanso">Descanso</option>
                              </select>
                            </td>
                            {(['m1', 'm2', 'm3', 'm4'] as const).map((mf) => (
                              <td key={mf} className="px-1 py-1">
                                <input
                                  type="text"
                                  disabled={row.tipo !== 'Marcado'}
                                  value={row[mf]}
                                  placeholder={row.tipo === 'Marcado' ? 'HH:MM' : '—'}
                                  onChange={(e) => updateActiveRow(idx, mf, e.target.value)}
                                  className="w-14 bg-[var(--bg)] border border-[var(--border)] rounded-[4px] px-1 py-0.5 font-mono text-[11px] disabled:opacity-45"
                                />
                              </td>
                            ))}
                            <td className="px-2 py-1 font-mono whitespace-nowrap font-semibold">
                              {isAbsent
                                ? '0 h (−8 h)'
                                : row.tipo === 'Descanso'
                                  ? '8 h (Desc.)'
                                  : calcDay
                                    ? calcDay.netasLabel
                                    : '—'}
                            </td>
                            <td className="px-2 py-1 text-[11px] max-w-[140px] truncate" title={duda?.motivo || calcDay?.nota || ''}>
                              {isAbsent ? (
                                <span className="text-[var(--danger)] font-semibold">
                                  Día faltado (descuento)
                                </span>
                              ) : row.tipo === 'Descanso' ? (
                                <span className="text-[var(--muted)]">Descanso pagado</span>
                              ) : duda ? (
                                <span className="text-[var(--warning)] font-medium">
                                  Duda: {duda.motivo}
                                </span>
                              ) : calcDay?.estado === 'REVISAR' || calcDay?.estado === 'ERROR' ? (
                                <span className="text-[var(--danger)] font-semibold">
                                  {calcDay.nota}
                                </span>
                              ) : (
                                <span className="text-[var(--muted)]">{calcDay?.nota || ''}</span>
                              )}
                            </td>
                            <td className="px-1.5 py-1 text-right">
                              <button
                                type="button"
                                onClick={() => removeDayRow(idx)}
                                className="p-1 text-[var(--muted)] hover:text-[var(--danger)] cursor-pointer"
                                title="Quitar día"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Deterministic Summary Strip */}
              {activeSummary && (
                <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[8px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-4 text-[12px]">
                    <div>
                      <div className="text-[var(--muted)]">Horas brutas</div>
                      <div className="font-mono font-semibold text-[13px]">
                        {activeSummary.totalBrutasLabel}{' '}
                        <span className="text-[11px] text-[var(--muted)] font-normal">
                          ({activeSummary.brutasDecimal} h)
                        </span>
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--muted)]">Horas netas</div>
                      <div className="font-mono font-semibold text-[13px] text-[var(--primary)]">
                        {activeSummary.totalNetasLabel}{' '}
                        <span className="text-[11px] text-[var(--muted)] font-normal">
                          ({activeSummary.netasDecimal} h)
                        </span>
                      </div>
                    </div>
                    <div className="text-[11.5px]">
                      <div className="text-[var(--muted)]">
                        Asistidos: <strong>{activeSummary.diasConRegistro}</strong> · Nocturnos: {activeSummary.turnosNocturnos}
                      </div>
                      <div className={activeAbsentDays.length > 0 ? 'text-[var(--danger)] font-semibold' : 'text-[var(--muted)]'}>
                        Faltados: {activeAbsentDays.length}{' '}
                        {activeAbsentDays.length > 0 ? `(días ${activeAbsentDays.join(', ')})` : ''}
                        {activeSummary.diasPorRevisar > 0 ? ` · Revisar: ${activeSummary.diasPorRevisar}` : ''}
                      </div>
                    </div>
                  </div>
                  <Button size="sm" onClick={copySummaryToClipboard}>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copiar total</span>
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
