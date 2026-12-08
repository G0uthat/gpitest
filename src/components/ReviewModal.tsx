import React, { useMemo, useState } from 'react';
import { CalendarX, CheckCircle2, FileScan } from 'lucide-react';
import { useApp } from '../store';
import { dec, durationLabel, formatMoney } from '../motor';
import {
  addAudit,
  approveValidAttendanceForPay,
  computePaymentActions,
  explainPayDiscount,
  getPaymentReceipt,
  nextPendingPayId,
} from '../services';
import { Button, Modal, StatusBadge } from './UI';
import { CompanyLogo } from './CompanyLogo';

type TabKey = 'Importes' | 'Asistencia' | 'Justificaciones y ajustes' | 'Documentos' | 'Origen del cálculo';

export function ReviewModal({
  onCalculate,
  onOpenDocument,
  onOpenOcr,
}: {
  onCalculate: (payId: string) => void;
  onOpenDocument: (docId: string) => void;
  onOpenOcr?: (payId: string) => void;
}) {
  const {
    db,
    mutate,
    pid,
    reviewPayId,
    setReviewPayId,
    reviewQueue,
    setSelectedPayId,
    confirm,
    toast,
    notify,
  } = useApp();

  const [activeTab, setActiveTab] = useState<TabKey>('Importes');
  const [selectedDocIdx, setSelectedDocIdx] = useState<number>(0);

  const data = useMemo(() => {
    if (!reviewPayId) return null;
    const pay = db.pays.find((p) => p.id === reviewPayId && !p.eliminado);
    if (!pay) return null;
    const person = db.people.find((t) => t.id === pay.persona);
    const period = db.periods.find((q) => q.id === pay.periodo && !q.eliminado);
    if (!person || !period) return null;

    let raw: Record<string, unknown> = {};
    try {
      raw = JSON.parse(pay.datos || '{}');
    } catch {
      raw = {};
    }
    const orig = Array.isArray(raw.original) ? raw.original : [];
    const historical =
      orig.length >= 13
        ? {
            sueldo: orig[9],
            descuento: orig[10],
            extra: orig[11],
            monto: orig[12],
          }
        : {};
    const formulas = (raw.formulas as Record<string, string>) || {};

    let ruleObj: Record<string, unknown> = {};
    try {
      ruleObj = JSON.parse(pay.regla || '{}');
    } catch {
      ruleObj = {};
    }
    const calculated = (ruleObj.resultado as Record<string, string>) || {};

    const attendance = db.attendance
      .filter((a) => a.pago === pay.id && !a.eliminado)
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
    const justifications = db.justifications
      .filter((j) => j.pago === pay.id && !j.eliminado)
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
    const adjustments = db.adjustments
      .filter((a) => a.pago === pay.id && !a.eliminado)
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
    const documents = db.documents
      .filter((d) => d.pago === pay.id && d.periodo === pay.periodo && !d.eliminado)
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
    const unassigned = db.documents.filter(
      (d) => d.pago === null && d.periodo === pay.periodo && !d.eliminado
    ).length;

    const pendingAttendance = attendance.filter(
      (a) => !a.aprobado || a.minutos === null || a.esperados === null
    ).length;
    const missingMinutes = attendance.reduce(
      (sum, a) =>
        a.aprobado && a.minutos !== null && a.esperados !== null
          ? sum + Math.max(0, a.esperados - a.minutos)
          : sum,
      0
    );
    const extraMinutes = attendance.reduce(
      (sum, a) =>
        a.aprobado && a.minutos !== null && a.esperados !== null
          ? sum + Math.max(0, a.minutos - a.esperados)
          : sum,
      0
    );

    const discountExp = explainPayDiscount(db, pay);

    return {
      pay,
      person,
      period,
      historical,
      formulas,
      calculated,
      attendance,
      justifications,
      adjustments,
      documents,
      unassigned,
      pendingAttendance,
      missingMinutes,
      extraMinutes,
      discountExp,
    };
  }, [db, reviewPayId]);

  if (!reviewPayId || !data) return null;

  const { pay, person, period } = data;
  const isValidated = Boolean(pay.importe_validado) && pay.monto !== '' && pay.monto !== null;
  const enabled = computePaymentActions([pay], !period.cerrado, pid);
  const nextPending = nextPendingPayId(db, reviewQueue, pay.id, period.id);

  const handleClose = () => setReviewPayId(null);

  const handleSkip = () => {
    if (nextPending) {
      setSelectedPayId(nextPending);
      setReviewPayId(nextPending);
      setSelectedDocIdx(0);
    }
  };

  const handleValidateAndNext = () => {
    confirm({
      title: 'Validar importe',
      message: `¿Confirmas el importe histórico de ${formatMoney(pay.monto)} sin recalcular?`,
      confirmLabel: 'Confirmar validación',
      onConfirm: () => {
        try {
          mutate((d) => {
            const target = d.pays.find((p) => p.id === pay.id);
            if (target) {
              target.importe_validado = 1;
              addAudit(d, 'Validación manual histórica', pay.id);
            }
          });
          toast('Importe histórico validado');
          const nextId = nextPendingPayId(db, reviewQueue, pay.id, period.id);
          if (nextId) {
            setSelectedPayId(nextId);
            setReviewPayId(nextId);
            setSelectedDocIdx(0);
          } else {
            notify('Importe validado. No quedan otros pendientes en esta vista.');
            setReviewPayId(null);
          }
        } catch (err) {
          notify(err instanceof Error ? err.message : String(err));
        }
      },
    });
  };

  const currentDoc = data.documents[selectedDocIdx] || data.documents[0];

  const handleApproveReadyAttendance = () => {
    try {
      let count = 0;
      mutate((d) => {
        count = approveValidAttendanceForPay(d, pay.id);
      });
      if (count > 0) {
        toast(`${count} jornada(s) aprobada(s). Pulsa "Calcular" para actualizar el descuento.`);
      } else {
        notify('Las jornadas pendientes tienen marcaciones incompletas (1 marca) y deben completarse en Asistencia o con OCR.');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
  };

  const handleTriggerOcr = () => {
    if (!onOpenOcr) return;
    const id = pay.id;
    setReviewPayId(null);
    onOpenOcr(id);
  };

  return (
    <Modal
      open={Boolean(reviewPayId)}
      onClose={handleClose}
      title={`${person.apellidos} ${person.nombres}`}
      subtitle={
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <CompanyLogo company={pay.empresa} size="xs" showLabel />
          <span>· {pay.regimen} · {period.mes} {period.anio} · {period.cerrado ? 'Cerrado' : 'Abierto'}</span>
        </span>
      }
      maxWidth="max-w-4xl"
      footer={
        <>
          <div className="flex items-center gap-2">
            <Button onClick={handleClose}>Cerrar</Button>
            <Button
              disabled={!nextPending}
              onClick={handleSkip}
              title="Avanza al siguiente vínculo pendiente de la selección filtrada, sin cambiar el importe actual."
            >
              Siguiente pendiente
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Button
              disabled={!enabled.Calcular}
              onClick={() => {
                const id = pay.id;
                setReviewPayId(null);
                onCalculate(id);
              }}
              title="Abre el asistente original. Revisa la vista previa antes de guardar; no se registra ningún pago."
            >
              Calcular
            </Button>
            <Button
              kind="primary"
              disabled={!enabled['Validar histórico']}
              onClick={handleValidateAndNext}
              title="Confirma el importe actual sin recalcular, solo si lo verificaste. Después abre el siguiente pendiente de la vista."
            >
              Validar y revisar siguiente
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <StatusBadge
            text={`${isValidated ? 'Validado' : 'Por revisar'} · ${pay.estado || 'Sin estado'}`}
            tone={isValidated ? 'success' : 'warning'}
          />
        </div>

        {/* Segmented Tabs */}
        <div className="inline-flex flex-wrap bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[8px] p-1 gap-1">
          {(
            [
              'Importes',
              'Asistencia',
              'Justificaciones y ajustes',
              'Documentos',
              'Origen del cálculo',
            ] as TabKey[]
          ).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`px-3 py-1.5 text-[12.5px] rounded-[6px] cursor-pointer transition-colors ${
                activeTab === tab
                  ? 'bg-[var(--surface)] font-semibold text-[var(--text)] shadow-xs border border-[var(--border)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)] border border-transparent'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] p-4 min-h-[280px]">
          {activeTab === 'Importes' && (
            <div className="space-y-3 text-[13px]">
              <h3 className="text-[14px] font-semibold tracking-tight">Comparación de importes (S/)</h3>
              <div className="border border-[var(--border)] rounded-[8px] overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[var(--surface-subtle)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      <th className="px-3 py-2">Concepto</th>
                      <th className="px-3 py-2 text-right">Excel original</th>
                      <th className="px-3 py-2 text-right">Actual</th>
                      <th className="px-3 py-2 text-right">Último cálculo*</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        ['sueldo', 'Sueldo base / del periodo', 'base'],
                        ['descuento', 'Descuentos', 'descuento'],
                        ['extra', 'Horas extras (importe)', 'extra'],
                        ['monto', 'Total a pagar', 'pago'],
                      ] as const
                    ).map(([key, label, calcKey]) => {
                      const hasCalc = Object.keys(data.calculated).length > 0;
                      const lastVal =
                        key === 'sueldo' || key === 'monto'
                          ? formatMoney(data.calculated[calcKey])
                          : hasCalc
                            ? 'Ver desglose'
                            : 'Sin dato';
                      return (
                        <tr key={key} className="border-t border-[var(--border)] hover:bg-[var(--hover)]">
                          <td className="px-3 py-2">{label}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatMoney((data.historical as Record<string, unknown>)[key])}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold">
                            {formatMoney(pay[key])}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">{lastVal}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-[11.5px] text-[var(--muted)]">
                * Cálculo guardado, no una vista previa nueva. Ver desglose en Origen del cálculo. Sin dato no equivale a cero.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1">
                <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[6px] px-3 py-2 text-[12px]">
                  {data.attendance.length > 0
                    ? `${data.attendance.length} jornadas registradas · ${data.pendingAttendance} por revisar`
                    : 'Sin asistencias registradas (no equivale a falta).'}
                </div>
                <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[6px] px-3 py-2 text-[12px]">
                  {data.attendance.length > data.pendingAttendance
                    ? `Aprobadas: faltantes ${durationLabel(data.missingMinutes)} · extra ${durationLabel(data.extraMinutes)}`
                    : 'Sin jornadas aprobadas y completas para comparar.'}
                </div>
                <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[6px] px-3 py-2 text-[12px] font-mono tabular-nums">
                  {data.justifications.length} justif. · {data.adjustments.length} ajustes · {data.documents.length} docs.
                </div>
              </div>
              {(data.pendingAttendance > 0 || data.documents.some((d) => !d.confirmado)) && (
                <div>
                  <StatusBadge tone="warning" text="Hay evidencia por revisar antes de confirmar." />
                </div>
              )}

              {/* Motivo del descuento y días faltados */}
              {(() => {
                const exp = data.discountExp;
                const hasBreakdown =
                  exp.missedDays.length > 0 ||
                  exp.shortDays.length > 0 ||
                  exp.discountAdjustments.length > 0;
                const currentDisc = dec(pay.descuento);

                if (!hasBreakdown && currentDisc <= 0) {
                  return (
                    <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[8px] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12px] text-[var(--muted)]">
                        Sin descuentos ni faltas registradas en este vínculo.
                      </span>
                      {onOpenOcr && !period.cerrado && (
                        <Button onClick={handleTriggerOcr}>
                          <FileScan className="w-3.5 h-3.5 mr-1.5" />
                          Leer PNG con OCR
                        </Button>
                      )}
                    </div>
                  );
                }

                return (
                  <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[8px] p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-semibold text-[12.5px]">
                        <CalendarX className="w-4 h-4 text-[var(--danger)]" />
                        <span>Motivo del descuento y días faltados</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {data.pendingAttendance > 0 && !period.cerrado && (
                          <Button onClick={handleApproveReadyAttendance}>
                            <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                            Aprobar válidas y faltas
                          </Button>
                        )}
                        {onOpenOcr && !period.cerrado && (
                          <Button kind={!hasBreakdown ? 'primary' : 'secondary'} onClick={handleTriggerOcr}>
                            <FileScan className="w-3.5 h-3.5 mr-1.5" />
                            Leer PNG con OCR
                          </Button>
                        )}
                      </div>
                    </div>

                    {hasBreakdown ? (
                      <div className="space-y-1.5 text-[12px]">
                        {exp.missedDays.map((m) => (
                          <div
                            key={`miss-${m.fecha}`}
                            className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-[var(--danger)]">
                                {m.fecha}
                              </span>
                              <span>Inasistencia ({durationLabel(m.minutosFaltantes)})</span>
                              <StatusBadge
                                text={m.aprobado ? 'Aprobada' : 'Por aprobar'}
                                tone={m.aprobado ? 'success' : 'warning'}
                              />
                              {m.nota && m.nota !== 'Inasistencia' && (
                                <span className="text-[var(--muted)]">· {m.nota}</span>
                              )}
                            </div>
                            <span className="font-mono tabular-nums font-semibold text-[var(--danger)]">
                              −{formatMoney(m.estimado)}
                            </span>
                          </div>
                        ))}

                        {exp.shortDays.map((s) => (
                          <div
                            key={`short-${s.fecha}`}
                            className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-[var(--warning)]">
                                {s.fecha}
                              </span>
                              <span>Horas faltantes ({durationLabel(s.minutosFaltantes)})</span>
                              <StatusBadge
                                text={s.aprobado ? 'Aprobada' : 'Por aprobar'}
                                tone={s.aprobado ? 'success' : 'warning'}
                              />
                            </div>
                            <span className="font-mono tabular-nums font-semibold text-[var(--danger)]">
                              −{formatMoney(s.estimado)}
                            </span>
                          </div>
                        ))}

                        {exp.discountAdjustments.map((adj, idx) => (
                          <div
                            key={`adj-${adj.fecha}-${idx}`}
                            className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono">{adj.fecha}</span>
                              <span className="font-medium">{adj.tipo}</span>
                              {adj.concepto && (
                                <span className="text-[var(--muted)]">· {adj.concepto}</span>
                              )}
                            </div>
                            <span className="font-mono tabular-nums font-semibold text-[var(--danger)]">
                              −{formatMoney(adj.importe)}
                            </span>
                          </div>
                        ))}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11.5px] text-[var(--muted)]">
                          <span>
                            Descuento sustentado aprobado:{' '}
                            <strong className="font-mono text-[var(--text)]">
                              {formatMoney(exp.totalExplainedSoles)}
                            </strong>
                            {Math.abs(exp.totalExplainedSoles - currentDisc) > 0.05 &&
                              ' · Pulsa "Calcular" abajo para actualizar el total.'}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="text-[12px] space-y-1 text-[var(--muted)]">
                        <p>
                          El descuento actual de{' '}
                          <strong className="font-mono text-[var(--text)]">
                            {formatMoney(pay.descuento)}
                          </strong>{' '}
                          proviene del Excel importado, pero todavía no tiene días faltados o registros OCR cargados para sustentarlo.
                        </p>
                        {exp.approxDaysBase30 && (
                          <p className="font-mono text-[11.5px]">
                            Equivalencia referencial: ~{exp.approxDaysBase30} día(s) en base 30d (
                            {exp.approxDaysWorking26} días en base 26d · {exp.approxHoursBase30} h).
                          </p>
                        )}
                        {exp.excelFormulaDescuento && (
                          <p className="font-mono text-[11.5px]">
                            Fórmula Excel ({exp.excelFormulaDescuento})
                          </p>
                        )}
                        {exp.profileNote && (
                          <p>Nota en ficha: {exp.profileNote}</p>
                        )}
                        {onOpenOcr && !period.cerrado && (
                          <p className="text-[var(--text)]">
                            Usa <strong>Leer PNG con OCR</strong> para extraer las asistencias y detectar los días faltados del mes.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              <p className="text-[11.5px] text-[var(--muted)]">
                Validar conserva el importe actual. Calcular abre una nueva vista previa. No se transfiere dinero.
              </p>
              {(() => {
                const receipt = getPaymentReceipt(pay);
                if (!receipt) return null;
                return (
                  <div className="pt-2 border-t border-[var(--border)] flex items-center gap-3">
                    <img
                      src={receipt.dataUrl}
                      alt={receipt.nombre}
                      className="h-14 w-20 object-cover rounded-[5px] border border-[var(--border)] bg-white shrink-0"
                    />
                    <div className="text-[12px] min-w-0">
                      <div className="font-semibold">Comprobante de pago adjunto</div>
                      <div className="text-[var(--muted)] truncate">
                        {receipt.nombre} · {receipt.fecha}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {activeTab === 'Asistencia' && (
            <div className="space-y-2.5 text-[13px]">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                <span className="text-[12px] text-[var(--muted)]">
                  {data.attendance.length} registro(s) · {data.pendingAttendance} por aprobar
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {data.pendingAttendance > 0 && !period.cerrado && (
                    <Button onClick={handleApproveReadyAttendance}>
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                      Aprobar válidas y faltas
                    </Button>
                  )}
                  {onOpenOcr && !period.cerrado && (
                    <Button kind={data.attendance.length === 0 ? 'primary' : 'secondary'} onClick={handleTriggerOcr}>
                      <FileScan className="w-3.5 h-3.5 mr-1.5" />
                      Leer PNG con OCR
                    </Button>
                  )}
                </div>
              </div>
              {data.attendance.length === 0 ? (
                <p className="text-[var(--muted)]">
                  Sin asistencia registrada para este vínculo. Usa "Leer PNG con OCR" para cargar la boleta o captura del reloj.
                </p>
              ) : (
                <div className="border border-[var(--border)] rounded-[8px] overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[var(--surface-subtle)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                        <th className="px-3 py-2">Fecha</th>
                        <th className="px-3 py-2">Marcaciones</th>
                        <th className="px-3 py-2">Efectivas</th>
                        <th className="px-3 py-2">Esperadas</th>
                        <th className="px-3 py-2">Estado</th>
                        <th className="px-3 py-2">Revisión</th>
                        <th className="px-3 py-2">Nota</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.attendance.map((a) => {
                        let marks: string[] = [];
                        try {
                          marks = JSON.parse(a.marcas || '[]');
                        } catch {
                          marks = [];
                        }
                        const complete = a.aprobado && a.minutos !== null && a.esperados !== null;
                        return (
                          <tr key={a.id} className="border-t border-[var(--border)] hover:bg-[var(--hover)]">
                            <td className="px-3 py-2 font-mono tabular-nums">{a.fecha}</td>
                            <td className="px-3 py-2 font-mono text-[12px] tabular-nums">
                              {marks.join(' ') || [a.entrada, a.salida].filter(Boolean).join(' ')}
                            </td>
                            <td className="px-3 py-2 font-mono tabular-nums">{durationLabel(a.minutos)}</td>
                            <td className="px-3 py-2 font-mono tabular-nums">{durationLabel(a.esperados)}</td>
                            <td className="px-3 py-2">{a.estado}</td>
                            <td className="px-3 py-2">
                              <StatusBadge
                                text={complete ? 'Aprobada' : 'Por revisar'}
                                tone={complete ? 'success' : 'warning'}
                              />
                            </td>
                            <td className="px-3 py-2 text-[var(--muted)]">{a.nota}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="text-[11.5px] text-[var(--muted)]">
                Solo se suman diferencias de jornadas aprobadas y completas. Las justificaciones no se aplican automáticamente.
              </p>
            </div>
          )}

          {activeTab === 'Justificaciones y ajustes' && (
            <div className="space-y-4 text-[13px]">
              <div>
                <h4 className="font-semibold mb-1.5">Justificaciones</h4>
                {data.justifications.length === 0 ? (
                  <p className="text-[var(--muted)]">Sin justificaciones registradas.</p>
                ) : (
                  <div className="border border-[var(--border)] rounded-[8px] overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[var(--surface-subtle)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                          <th className="px-3 py-2">Fecha</th>
                          <th className="px-3 py-2">Tipo</th>
                          <th className="px-3 py-2">Motivo</th>
                          <th className="px-3 py-2">Estado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.justifications.map((j) => (
                          <tr key={j.id} className="border-t border-[var(--border)]">
                            <td className="px-3 py-2 font-mono tabular-nums">{j.fecha}</td>
                            <td className="px-3 py-2">{j.tipo}</td>
                            <td className="px-3 py-2">{j.motivo}</td>
                            <td className="px-3 py-2">{j.estado}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              <div>
                <h4 className="font-semibold mb-1.5">Ajustes salariales</h4>
                {data.adjustments.length === 0 ? (
                  <p className="text-[var(--muted)]">Sin ajustes registrados.</p>
                ) : (
                  <div className="border border-[var(--border)] rounded-[8px] overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[var(--surface-subtle)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                          <th className="px-3 py-2">Fecha</th>
                          <th className="px-3 py-2">Tipo</th>
                          <th className="px-3 py-2">Concepto</th>
                          <th className="px-3 py-2 text-right">Cantidad</th>
                          <th className="px-3 py-2 text-right">Tarifa</th>
                          <th className="px-3 py-2 text-right">Factor</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.adjustments.map((a) => (
                          <tr key={a.id} className="border-t border-[var(--border)]">
                            <td className="px-3 py-2 font-mono tabular-nums">{a.fecha}</td>
                            <td className="px-3 py-2">{a.tipo}</td>
                            <td className="px-3 py-2">{a.concepto}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">{a.cantidad}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">{a.tarifa || 'Según regla'}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">{a.factor}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'Documentos' && (
            <div className="space-y-3 text-[13px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {data.unassigned > 0 ? (
                  <p className="text-[12px] text-[var(--muted)]">
                    Documentos del mes sin asignar: {data.unassigned}. Asócialos en Documentos antes de usarlos.
                  </p>
                ) : (
                  <span className="text-[12px] text-[var(--muted)]">
                    {data.documents.length} documento(s) asociado(s)
                  </span>
                )}
                {onOpenOcr && !period.cerrado && (
                  <Button onClick={handleTriggerOcr}>
                    <FileScan className="w-3.5 h-3.5 mr-1.5" />
                    Leer PNG con OCR
                  </Button>
                )}
              </div>
              {data.documents.length === 0 ? (
                <p className="text-[var(--muted)]">No hay evidencia vinculada a este registro.</p>
              ) : (
                <>
                  <select
                    value={String(selectedDocIdx)}
                    onChange={(e) => setSelectedDocIdx(Number(e.target.value))}
                    className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-[6px] px-3 py-2 focus:outline-none focus:border-[var(--primary)]"
                  >
                    {data.documents.map((d, idx) => (
                      <option key={d.id} value={idx}>
                        {d.nombre} · {d.confirmado ? 'Revisado' : 'Por revisar'}
                      </option>
                    ))}
                  </select>
                  {currentDoc && (
                    <div className="flex flex-col items-center justify-center py-4 bg-[var(--bg)] border border-[var(--border)] rounded-[8px]">
                      {currentDoc.contenidoDataUrl.startsWith('data:application/pdf') ? (
                        <div className="text-[var(--muted)] py-8">
                          Archivo PDF adjunto: {currentDoc.nombre}
                        </div>
                      ) : (
                        <img
                          src={currentDoc.contenidoDataUrl}
                          alt={currentDoc.nombre}
                          className="max-h-[240px] max-w-full object-contain border border-[var(--border)] bg-white rounded-[4px]"
                        />
                      )}
                    </div>
                  )}
                  {currentDoc && (
                    <Button
                      onClick={() => {
                        const docId = currentDoc.id;
                        setReviewPayId(null);
                        onOpenDocument(docId);
                      }}
                    >
                      Ver documento completo / OCR
                    </Button>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'Origen del cálculo' && (
            <div className="space-y-3 text-[13px]">
              {Object.keys(data.calculated).length === 0 ? (
                <p className="text-[var(--muted)]">
                  No existe un cálculo guardado para este vínculo.
                </p>
              ) : (
                <div className="border border-[var(--border)] rounded-[8px] overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[var(--surface-subtle)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                        <th className="px-3 py-2">Concepto del último cálculo</th>
                        <th className="px-3 py-2 text-right">Importe</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(
                        [
                          ['base', 'Sueldo del periodo'],
                          ['descuento', 'Descuento por asistencia'],
                          ['otros', 'Otros descuentos'],
                          ['extra', 'Horas extra de asistencia'],
                          ['adicionales', 'Otros ingresos'],
                          ['pago', 'Total calculado'],
                        ] as const
                      ).map(([k, label]) => (
                        <tr key={k} className="border-t border-[var(--border)]">
                          <td className="px-3 py-2">{label}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatMoney(data.calculated[k])}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {Object.keys(data.formulas).length > 0 ? (
                <div>
                  <h4 className="font-semibold mb-1.5">
                    Fórmulas conservadas del Excel original (referencia)
                  </h4>
                  <div className="border border-[var(--border)] rounded-[8px] overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[var(--surface-subtle)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                          <th className="px-3 py-2">Celda</th>
                          <th className="px-3 py-2">Fórmula</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(data.formulas).map(([col, f]) => (
                          <tr key={col} className="border-t border-[var(--border)]">
                            <td className="px-3 py-2 font-mono">{col}</td>
                            <td className="px-3 py-2 font-mono text-[12px]">{f}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                Object.keys(data.calculated).length === 0 && (
                  <p className="text-[12px] text-[var(--muted)]">
                    No hay fórmula de origen disponible. No se inventará una regla.
                  </p>
                )
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
