import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileScan, Link2, Loader2, Plus, Trash2, Upload, ZoomIn, ZoomOut } from 'lucide-react';
import { MONTHS, type DocumentRecord, type OcrRow } from '../types';
import { useApp } from '../store';
import {
  addAudit,
  deleteOrRestoreItem,
  getActivePeriod,
  getWritablePay,
  saveAttendance,
  uid,
} from '../services';
import { extractTimeMarks, minutos } from '../motor';
import { parseAttendanceText, scanDocumentImage } from '../ocr';
import { Button, Modal, StatusBadge } from '../components/UI';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
    reader.readAsDataURL(file);
  });
}

export function DocumentosView({
  externalDocId,
  onClearExternalDoc,
  onOpenOcr,
}: {
  externalDocId: string | null;
  onClearExternalDoc: () => void;
  onOpenOcr?: () => void;
}) {
  const { db, mutate, pid, company, confirm, toast, alertError } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);

  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadTargetPay, setUploadTargetPay] = useState<string>('');
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);

  const [assocDocId, setAssocDocId] = useState<string | null>(null);
  const [assocPayId, setAssocPayId] = useState<string>('');

  const [reviewDocId, setReviewDocId] = useState<string | null>(null);
  const [reviewPayId, setReviewPayId] = useState<string>('');
  const [syncToAttendance, setSyncToAttendance] = useState<boolean>(true);
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [scanProgress, setScanProgress] = useState<number>(0);
  const [zoom, setZoom] = useState(1);
  const [rows, setRows] = useState<OcrRow[]>([]);
  const [ocrText, setOcrText] = useState('');
  const [ocrStatus, setOcrStatus] = useState('Pulsa "Detectar horas / OCR" para leer la imagen o edita las filas.');
  const [selectedOcrRowIdx, setSelectedOcrRowIdx] = useState<number | null>(null);
  const [rowEditorOpen, setRowEditorOpen] = useState(false);
  const [rowDraft, setRowDraft] = useState({ idx: -1, day: '', marks: '' });

  const [cropBox, setCropBox] = useState<{ x: number; y: number; w: number; h: number } | null>(
    null
  );
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const imgContainerRef = useRef<HTMLDivElement>(null);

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

  const docsList = useMemo(() => {
    const allowedPays = new Set(links.map((l) => l.pay.id));
    return db.documents
      .filter((d) => {
        if (d.eliminado) return false;
        if (d.periodo !== pid && !(d.periodo === null && d.pago === null)) return false;
        if (d.pago && !allowedPays.has(d.pago)) return false;
        return true;
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [db.documents, links, pid]);

  const openReviewModal = (doc: DocumentRecord) => {
    setReviewDocId(doc.id);
    setReviewPayId(doc.pago || '');
    setSyncToAttendance(true);
    setIsScanning(false);
    setScanProgress(0);
    setZoom(1);
    setCropBox(null);
    setSelectedOcrRowIdx(null);
    let parsed: { rows?: OcrRow[]; text?: string } = {};
    try {
      parsed = JSON.parse(doc.ocr || '{}');
    } catch {
      parsed = { text: doc.ocr || '' };
    }
    setRows(Array.isArray(parsed.rows) ? parsed.rows : []);
    setOcrText(parsed.text || '');
    setOcrStatus('Pulsa "Detectar horas / OCR" para leer la imagen, o revisa las filas y termina.');
  };

  useEffect(() => {
    if (externalDocId) {
      const d = db.documents.find((x) => x.id === externalDocId && !x.eliminado);
      if (d) openReviewModal(d);
      onClearExternalDoc();
    }
  }, [externalDocId]);

  useEffect(() => {
    if (uploadModalOpen || reviewDocId) return;
    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const clip = e.clipboardData?.items;
      if (!clip || !opened) return;
      const files: File[] = [];
      for (const item of Array.from(clip)) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        setPendingFiles(files);
        setUploadTargetPay(links[0]?.pay.id || '');
        setUploadModalOpen(true);
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [uploadModalOpen, reviewDocId, opened, links]);

  const handleFilesSelected = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    if (!opened) {
      alertError('Documentos', 'Selecciona un periodo abierto.');
      return;
    }
    const valid: File[] = [];
    for (const f of Array.from(files)) {
      if (!/\.(png|jpe?g|webp|pdf)$/i.test(f.name)) {
        alertError('Documentos', 'Selecciona imágenes PNG, JPG, WEBP o documentos PDF.');
        return;
      }
      if (f.size > 20 * 1024 * 1024) {
        alertError('Documentos', 'Archivo superior a 20 MB');
        return;
      }
      valid.push(f);
    }
    setPendingFiles(valid);
    setUploadTargetPay(links[0]?.pay.id || '');
    setUploadModalOpen(true);
  };

  const handleConfirmUpload = async () => {
    if (!pid || pendingFiles.length === 0) return;
    try {
      const loaded = await Promise.all(
        pendingFiles.map(async (f) => ({
          name: f.name,
          dataUrl: await readFileAsDataUrl(f),
        }))
      );
      mutate((d) => {
        if (uploadTargetPay) getWritablePay(d, uploadTargetPay);
        for (const item of loaded) {
          d.documents.push({
            id: uid(),
            pago: uploadTargetPay || null,
            periodo: pid,
            nombre: item.name,
            contenidoDataUrl: item.dataUrl,
            sha: `${item.name}-${item.dataUrl.length}`,
            ocr: '',
            confirmado: 0,
            eliminado: 0,
          });
        }
        addAudit(d, 'Importar documentos', String(loaded.length));
      });
      setUploadModalOpen(false);
      setPendingFiles([]);
      toast('Documentos cargados');
    } catch (err) {
      alertError('Cargar documentos', err);
    }
  };

  const handleAssociate = () => {
    if (!assocDocId || !assocPayId || !pid) return;
    try {
      mutate((d) => {
        getWritablePay(d, assocPayId);
        const doc = d.documents.find((x) => x.id === assocDocId);
        if (doc) {
          doc.pago = assocPayId;
          doc.periodo = pid;
          addAudit(d, 'Asociar documento', doc.id);
        }
      });
      setAssocDocId(null);
      toast('Documento asociado al vínculo');
    } catch (err) {
      alertError('Asociar documento', err);
    }
  };

  const handleTrashDoc = (docId: string) => {
    confirm({
      title: 'Papelera',
      message: '¿Retirar el documento seleccionado? Podrás recuperarlo desde Papelera.',
      danger: true,
      onConfirm: () => {
        try {
          mutate((d) => {
            deleteOrRestoreItem(d, 'documentos', docId, false);
          });
          setSelectedDocId(null);
          toast('Enviado a Papelera');
        } catch (err) {
          alertError('Papelera', err);
        }
      },
    });
  };

  const reviewDoc = reviewDocId
    ? db.documents.find((d) => d.id === reviewDocId) || null
    : null;

  const tryAutoMatchWorkerFromText = (detectedText: string) => {
    if (reviewPayId || !detectedText.trim()) return;
    const normStr = (s: string) =>
      s
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
    const haystack = normStr(detectedText);
    const match = links.find(({ pay, person }) => {
      if (!person) return false;
      if (person.dni && haystack.includes(normStr(person.dni))) return true;
      const tokens = normStr(`${person.apellidos} ${person.nombres}`)
        .split(/\s+/)
        .filter((t) => t.length >= 3);
      return tokens.length >= 2 && tokens.filter((t) => haystack.includes(t)).length >= 2;
    });
    if (match) {
      setReviewPayId(match.pay.id);
    }
  };

  const runLocalBiometricScan = async () => {
    if (!reviewDoc || isScanning) return;
    setIsScanning(true);
    setScanProgress(5);
    setOcrStatus('Analizando documento...');
    try {
      const cropImageCoords = cropBox
        ? {
            x: cropBox.x / zoom,
            y: cropBox.y / zoom,
            w: cropBox.w / zoom,
            h: cropBox.h / zoom,
          }
        : null;

      const result = await scanDocumentImage(reviewDoc.contenidoDataUrl, {
        cropImageCoords,
        onProgress: (pct, status) => {
          setScanProgress(pct);
          setOcrStatus(`${status} (${pct}%)`);
        },
      });

      if (result.text) {
        setOcrText(result.text);
        tryAutoMatchWorkerFromText(result.text);
      }

      if (result.rows.length > 0) {
        setRows(result.rows);
        setOcrStatus(
          `${result.rows.length} día(s) con horas detectados (${
            result.method === 'svg' ? 'vector' : 'OCR imagen'
          }). Verifica antes de terminar.`
        );
      } else {
        setOcrStatus(
          'No se detectaron horas claras automáticamente. Selecciona un recorte sobre los números, o pega el texto abajo y pulsa "Leer texto".'
        );
      }
    } catch (err) {
      const fallback = parseAttendanceText(ocrText);
      if (fallback.length > 0) {
        setRows(fallback);
        setOcrStatus(`${fallback.length} fila(s) extraídas del texto. Verifica antes de guardar.`);
      } else {
        setOcrStatus(
          err instanceof Error
            ? err.message
            : 'No se pudo leer la imagen. Pega el texto con horas o añade filas manualmente.'
        );
      }
    } finally {
      setIsScanning(false);
    }
  };

  const handleParseTextOnly = () => {
    const parsed = parseAttendanceText(ocrText);
    if (parsed.length > 0) {
      setRows(parsed);
      tryAutoMatchWorkerFromText(ocrText);
      setOcrStatus(`${parsed.length} fila(s) extraídas del texto. Verifica antes de guardar.`);
    } else {
      setOcrStatus('Pega texto con horas (ej: Día 5: 08:00 17:00) o añade filas manualmente.');
    }
  };

  const handleFinishReview = () => {
    if (!reviewDoc) return;
    try {
      const targetPid = reviewDoc.periodo ?? pid;
      if (!targetPid) throw new Error('Selecciona un periodo');
      const targetPeriod = getActivePeriod(db, targetPid);
      if (reviewPayId) getWritablePay(db, reviewPayId);

      const content = JSON.stringify({ rows, text: ocrText.trim() });
      const monthNum = MONTHS.indexOf(targetPeriod.mes as (typeof MONTHS)[number]) + 1;
      let savedAttendanceCount = 0;
      let skippedRowsCount = 0;

      mutate((d) => {
        const doc = d.documents.find((x) => x.id === reviewDoc.id);
        if (doc) {
          doc.pago = reviewPayId || null;
          doc.ocr = content;
          doc.confirmado = 1;
        }

        if (syncToAttendance && reviewPayId && rows.length > 0 && monthNum > 0) {
          for (const r of rows) {
            const rawDay = String(r.day).trim();
            let dateStr = '';
            const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rawDay);
            if (iso) {
              dateStr = rawDay;
            } else if (/^([1-9]|[12]\d|3[01])$/.test(rawDay)) {
              const dayInt = Number(rawDay);
              const dt = new Date(Date.UTC(targetPeriod.anio, monthNum - 1, dayInt));
              if (
                dt.getUTCFullYear() === targetPeriod.anio &&
                dt.getUTCMonth() === monthNum - 1 &&
                dt.getUTCDate() === dayInt
              ) {
                dateStr = `${targetPeriod.anio}-${String(monthNum).padStart(2, '0')}-${String(dayInt).padStart(2, '0')}`;
              }
            }
            const marks = extractTimeMarks(r.marks);
            if (!dateStr || marks.length === 0) {
              skippedRowsCount++;
              continue;
            }

            let overnight = false;
            if (marks.length >= 2) {
              try {
                if (minutos(marks[marks.length - 1]) <= minutos(marks[0])) {
                  overnight = true;
                }
              } catch {
                overnight = false;
              }
            }

            saveAttendance(d, {
              payId: reviewPayId,
              date: dateStr,
              marks,
              breakMin: 0,
              expected: 480,
              status: 'Marcado',
              approved: false,
              overnight,
              note: r.warning && r.warning !== 'Revisar' ? r.warning : `OCR: ${reviewDoc.nombre}`,
              documentId: reviewDoc.id,
              replace: true,
            });
            savedAttendanceCount++;
          }
        }

        addAudit(
          d,
          'Revisión documental',
          `${reviewDoc.id}${savedAttendanceCount ? ` · ${savedAttendanceCount} asistencias` : ''}`
        );
      });
      setReviewDocId(null);
      if (savedAttendanceCount > 0) {
        toast(
          `Revisión terminada · ${savedAttendanceCount} jornada(s) enviadas a Asistencia${
            skippedRowsCount > 0 ? ` (${skippedRowsCount} omitidas)` : ''
          }`
        );
      } else {
        toast('Revisión terminada');
      }
    } catch (err) {
      alertError('Revisión documental', err);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight">Lectura de documentos</h1>
          <p className="text-[12.5px] text-[var(--muted)]">
            1. Carga o pega (Ctrl+V) la captura · 2. Asóciala al trabajador · 3. Revisa las marcas y termina la revisión.
          </p>
        </div>
        {onOpenOcr && (
          <Button kind="primary" disabled={!opened} onClick={onOpenOcr}>
            <FileScan className="w-3.5 h-3.5" />
            <span>Leer asistencia (OCR)</span>
          </Button>
        )}
      </div>

      <input
        ref={fileRef}
        type="file"
        multiple
        accept=".png,.jpg,.jpeg,.webp,.pdf"
        className="hidden"
        onChange={(e) => {
          handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Drop zone */}
      <div
        data-tour="docs-upload"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          handleFilesSelected(e.dataTransfer.files);
        }}
        onClick={() => opened && fileRef.current?.click()}
        className="border border-dashed border-[var(--border-strong)] bg-[var(--surface)] hover:bg-[var(--hover)] rounded-[8px] p-4 text-center text-[13px] text-[var(--muted)] cursor-pointer flex items-center justify-center gap-2.5 transition-colors"
      >
        <Upload className="w-4 h-4 text-[var(--primary)]" />
        <span>
          Arrastra imágenes (PNG, JPG, WEBP) o PDF aquí, haz clic para seleccionar o pega con Ctrl+V
        </span>
      </div>

      {/* Documents Table with Inline Actions */}
      <div className="flex-1 min-h-0 bg-[var(--surface)] border border-[var(--border)] rounded-[8px] overflow-auto">
        {docsList.length === 0 ? (
          <div className="p-8 text-center text-[var(--muted)] text-[13px]">
            No hay documentos cargados en este mes.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)]">
              <tr>
                <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)]">Documento</th>
                <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)]">Trabajador asignado</th>
                <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)]">Estado</th>
                <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)] text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {docsList.map((d, idx) => {
                const link = d.pago ? links.find((l) => l.pay.id === d.pago) : undefined;
                const personName = link?.person
                  ? `${link.person.apellidos} ${link.person.nombres}`
                  : 'Sin asociar';
                const canReassign =
                  !d.confirmado && !db.attendance.some((a) => a.documento === d.id && !a.eliminado);
                return (
                  <tr
                    key={d.id}
                    onClick={() => setSelectedDocId(d.id)}
                    onDoubleClick={() => openReviewModal(d)}
                    className={`border-b border-[var(--border)] cursor-pointer ${
                      selectedDocId === d.id
                        ? 'bg-[var(--selected)]'
                        : idx % 2
                          ? 'bg-[var(--row-alt)] hover:bg-[var(--hover)]'
                          : 'hover:bg-[var(--hover)]'
                    }`}
                  >
                    <td className="px-3.5 py-2 font-medium">{d.nombre}</td>
                    <td className="px-3.5 py-2 text-[var(--muted)]">{personName}</td>
                    <td className="px-3.5 py-2">
                      <StatusBadge
                        text={d.confirmado ? 'Revisado' : 'Pendiente'}
                        tone={d.confirmado ? 'success' : 'warning'}
                      />
                    </td>
                    <td
                      className="px-3.5 py-2 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1.5">
                        {canReassign && opened && (
                          <Button
                            size="sm"
                            onClick={() => {
                              setAssocPayId(d.pago || links[0]?.pay.id || '');
                              setAssocDocId(d.id);
                            }}
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span>Asociar</span>
                          </Button>
                        )}
                        <Button size="sm" kind="primary" onClick={() => openReviewModal(d)}>
                          <FileScan className="w-3.5 h-3.5" />
                          <span>Revisar / OCR</span>
                        </Button>
                        {opened && (
                          <Button size="sm" kind="ghost" onClick={() => handleTrashDoc(d.id)} title="Enviar a Papelera">
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Upload Association Modal */}
      <Modal
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        title="Cargar documentos"
        subtitle={`${pendingFiles.length} archivo(s) listos para importar.`}
        maxWidth="max-w-md"
        footer={
          <>
            <Button onClick={() => setUploadModalOpen(false)}>Cancelar</Button>
            <Button kind="primary" onClick={handleConfirmUpload}>
              Cargar ahora
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-[13px]">
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">
              Vínculo laboral (opcional, puedes asociar después)
            </label>
            <select
              value={uploadTargetPay}
              onChange={(e) => setUploadTargetPay(e.target.value)}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
            >
              <option value="">Sin asociar</option>
              {links.map(({ pay, person }) => (
                <option key={pay.id} value={pay.id}>
                  {person?.apellidos} {person?.nombres} · {pay.empresa} · {pay.regimen}
                </option>
              ))}
            </select>
          </div>
          <ul className="text-[12px] text-[var(--muted)] list-disc pl-5">
            {pendingFiles.map((f) => (
              <li key={f.name}>{f.name}</li>
            ))}
          </ul>
        </div>
      </Modal>

      {/* Associate Worker Modal */}
      <Modal
        open={Boolean(assocDocId)}
        onClose={() => setAssocDocId(null)}
        title="Asociar documento a vínculo"
        maxWidth="max-w-md"
        footer={
          <>
            <Button onClick={() => setAssocDocId(null)}>Cancelar</Button>
            <Button kind="primary" onClick={handleAssociate}>
              Asociar
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-[13px]">
          <label className="block text-[12px] text-[var(--muted)]">
            Elige la relación laboral correcta (una persona puede tener Planilla y RH).
          </label>
          <select
            value={assocPayId}
            onChange={(e) => setAssocPayId(e.target.value)}
            className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
          >
            {links.map(({ pay, person }) => (
              <option key={pay.id} value={pay.id}>
                {person?.apellidos} {person?.nombres} · {pay.empresa} · {pay.regimen}
              </option>
            ))}
          </select>
        </div>
      </Modal>

      {/* Full Document / OCR Review Modal */}
      <Modal
        open={Boolean(reviewDoc)}
        onClose={() => setReviewDocId(null)}
        title={reviewDoc ? `Revisión documental · ${reviewDoc.nombre}` : ''}
        maxWidth="max-w-5xl"
        footer={
          <>
            <Button onClick={() => setReviewDocId(null)}>Cerrar</Button>
            <Button kind="primary" onClick={handleFinishReview}>
              Terminar revisión
            </Button>
          </>
        }
      >
        {reviewDoc && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-[13px]">
            <div className="lg:col-span-5 flex flex-col gap-2">
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </Button>
                <span className="text-[12px] font-mono tabular-nums text-[var(--muted)] w-12 text-center">
                  {Math.round(zoom * 100)}%
                </span>
                <Button
                  size="sm"
                  onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </Button>
                {cropBox && (
                  <Button size="sm" onClick={() => setCropBox(null)}>
                    Limpiar recorte
                  </Button>
                )}
              </div>

              <div
                ref={imgContainerRef}
                onMouseDown={(e) => {
                  const rect = imgContainerRef.current?.getBoundingClientRect();
                  if (!rect) return;
                  dragStartRef.current = {
                    x: e.clientX - rect.left + (imgContainerRef.current?.scrollLeft || 0),
                    y: e.clientY - rect.top + (imgContainerRef.current?.scrollTop || 0),
                  };
                  setCropBox(null);
                }}
                onMouseUp={(e) => {
                  if (!dragStartRef.current || !imgContainerRef.current) return;
                  const rect = imgContainerRef.current.getBoundingClientRect();
                  const x2 = e.clientX - rect.left + imgContainerRef.current.scrollLeft;
                  const y2 = e.clientY - rect.top + imgContainerRef.current.scrollTop;
                  const x = Math.min(dragStartRef.current.x, x2);
                  const y = Math.min(dragStartRef.current.y, y2);
                  const w = Math.abs(x2 - dragStartRef.current.x);
                  const h = Math.abs(y2 - dragStartRef.current.y);
                  dragStartRef.current = null;
                  if (w > 10 && h > 10) setCropBox({ x, y, w, h });
                }}
                className="relative border border-[var(--border)] bg-[var(--surface-subtle)] rounded-[6px] overflow-auto h-[340px] select-none cursor-crosshair"
              >
                {reviewDoc.contenidoDataUrl.startsWith('data:application/pdf') ? (
                  <div className="p-6 text-center text-[var(--muted)]">
                    Documento PDF: {reviewDoc.nombre}
                  </div>
                ) : (
                  <div className="relative inline-block">
                    <img
                      src={reviewDoc.contenidoDataUrl}
                      alt={reviewDoc.nombre}
                      draggable={false}
                      style={{ transform: `scale(${zoom})`, transformOrigin: 'top left' }}
                      className="max-w-none bg-white"
                    />
                    {cropBox && (
                      <div
                        style={{
                          left: cropBox.x,
                          top: cropBox.y,
                          width: cropBox.w,
                          height: cropBox.h,
                        }}
                        className="absolute border-2 border-[var(--warning)] bg-[var(--warning)]/10 pointer-events-none"
                      />
                    )}
                  </div>
                )}
              </div>
              <p className="text-[11.5px] text-[var(--muted)]">
                Arrastra sobre la imagen para resaltar un área mientras transcribes o verificas.
              </p>
            </div>

            <div className="lg:col-span-7 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-[12px] text-[var(--muted)] whitespace-nowrap">
                  Trabajador:
                </label>
                <select
                  value={reviewPayId}
                  onChange={(e) => setReviewPayId(e.target.value)}
                  className="flex-1 min-w-[200px] bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1 text-[12.5px]"
                >
                  <option value="">Sin asociar (solo guardar revisión)</option>
                  {links.map(({ pay, person }) => (
                    <option key={pay.id} value={pay.id}>
                      {person?.apellidos} {person?.nombres} · {pay.empresa} ({pay.regimen})
                    </option>
                  ))}
                </select>
              </div>

              <div className="text-[12px] text-[var(--muted)] flex items-center justify-between gap-2">
                <span>{ocrStatus}</span>
                {isScanning && (
                  <span className="font-mono text-[11px] text-[var(--primary)]">{scanProgress}%</span>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  onClick={() => {
                    setRowDraft({ idx: -1, day: '', marks: '' });
                    setRowEditorOpen(true);
                  }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Añadir fila</span>
                </Button>
                <Button
                  size="sm"
                  disabled={selectedOcrRowIdx === null}
                  onClick={() => {
                    if (selectedOcrRowIdx === null) return;
                    const r = rows[selectedOcrRowIdx];
                    setRowDraft({
                      idx: selectedOcrRowIdx,
                      day: String(r.day),
                      marks: r.marks,
                    });
                    setRowEditorOpen(true);
                  }}
                >
                  Editar fila
                </Button>
                <Button
                  size="sm"
                  disabled={selectedOcrRowIdx === null}
                  onClick={() => {
                    if (selectedOcrRowIdx === null) return;
                    setRows((prev) => prev.filter((_, i) => i !== selectedOcrRowIdx));
                    setSelectedOcrRowIdx(null);
                  }}
                >
                  Quitar
                </Button>
                <Button size="sm" onClick={handleParseTextOnly} disabled={!ocrText.trim() || isScanning}>
                  Leer texto
                </Button>
                <Button size="sm" kind="primary" onClick={runLocalBiometricScan} disabled={isScanning}>
                  {isScanning ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Leyendo OCR...</span>
                    </>
                  ) : (
                    <span>Detectar horas / OCR</span>
                  )}
                </Button>
              </div>

              <div className="border border-[var(--border)] rounded-[6px] overflow-auto h-[185px] bg-[var(--surface)]">
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)]">
                    <tr>
                      <th className="px-3 py-1.5 w-16 text-[var(--muted)]">Día</th>
                      <th className="px-3 py-1.5 text-[var(--muted)]">Marcaciones</th>
                      <th className="px-3 py-1.5 text-[var(--muted)]">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, idx) => {
                      const markCount = extractTimeMarks(r.marks).length;
                      const needsReview = markCount === 1 || /duda|revisar/i.test(r.warning);
                      return (
                        <tr
                          key={idx}
                          onClick={() => setSelectedOcrRowIdx(idx)}
                          onDoubleClick={() => {
                            setRowDraft({ idx, day: String(r.day), marks: r.marks });
                            setRowEditorOpen(true);
                          }}
                          className={`border-b border-[var(--border)] cursor-pointer ${
                            selectedOcrRowIdx === idx
                              ? 'bg-[var(--selected)]'
                              : markCount === 1
                                ? 'bg-[var(--danger-bg)]'
                                : needsReview
                                  ? 'bg-[var(--warning-bg)]'
                                  : 'hover:bg-[var(--hover)]'
                          }`}
                        >
                          <td className="px-3 py-1.5 font-semibold font-mono">{r.day}</td>
                          <td className="px-3 py-1.5 font-mono">{r.marks}</td>
                          <td className="px-3 py-1.5 text-[var(--muted)]">{r.warning}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <textarea
                rows={3}
                value={ocrText}
                onChange={(e) => setOcrText(e.target.value)}
                placeholder="Texto detectado (también puedes pegar texto con horas, ej: Día 1: 08:00 17:00, y pulsar Leer texto)..."
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] p-2.5 text-[12px] font-mono"
              />

              {reviewPayId && rows.length > 0 && (
                <label className="flex items-center gap-2 text-[12px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncToAttendance}
                    onChange={(e) => setSyncToAttendance(e.target.checked)}
                    className="accent-[var(--primary)]"
                  />
                  <span>
                    Enviar automáticamente estas {rows.length} fila(s) a Asistencia al terminar
                  </span>
                </label>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Edit OCR Row Modal */}
      <Modal
        open={rowEditorOpen}
        onClose={() => setRowEditorOpen(false)}
        title="Corregir fila OCR"
        maxWidth="max-w-sm"
        footer={
          <>
            <Button onClick={() => setRowEditorOpen(false)}>Cancelar</Button>
            <Button
              kind="primary"
              onClick={() => {
                const updated: OcrRow = {
                  day: rowDraft.day.trim(),
                  marks: rowDraft.marks.trim(),
                  warning: 'Corregido manualmente',
                };
                if (rowDraft.idx >= 0) {
                  setRows((prev) => prev.map((r, i) => (i === rowDraft.idx ? updated : r)));
                } else {
                  setRows((prev) => [...prev, updated]);
                }
                setRowEditorOpen(false);
              }}
            >
              Confirmar
            </Button>
          </>
        }
      >
        <div className="space-y-2.5 text-[13px]">
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">Día del mes</label>
            <input
              type="number"
              min={1}
              max={31}
              value={rowDraft.day}
              onChange={(e) => setRowDraft({ ...rowDraft, day: e.target.value })}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
            />
          </div>
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">
              Marcaciones separadas por espacios
            </label>
            <input
              type="text"
              placeholder="Ej: 08:00 13:00 14:00 17:00"
              value={rowDraft.marks}
              onChange={(e) => setRowDraft({ ...rowDraft, marks: e.target.value })}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
