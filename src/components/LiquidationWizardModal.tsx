import React, { useEffect, useState } from 'react';
import type { LiquidationDetail, LiquidationRuleInput, PayLink } from '../types';
import { useApp } from '../store';
import {
  applyLiquidation,
  approveValidAttendanceForPay,
  explainPayDiscount,
  previewLiquidation,
} from '../services';
import { durationLabel, formatMoney } from '../motor';
import { Button, Modal, StatusBadge } from './UI';
import { CompanyLogo } from './CompanyLogo';

export function LiquidationWizardModal({
  payId,
  relation,
  onClose,
  onApplied,
}: {
  payId: string | null;
  relation?: { origen: string; total_acordado: string } | null;
  onClose: () => void;
  onApplied?: () => void;
}) {
  const { db, mutate, toast, alertError } = useApp();
  const [step, setStep] = useState<1 | 2>(1);
  const [preview, setPreview] = useState<LiquidationDetail | null>(null);

  const pay: PayLink | undefined = db.pays.find((p) => p.id === payId && !p.eliminado);
  const person = pay ? db.people.find((t) => t.id === pay.persona) : undefined;

  const [rule, setRule] = useState<LiquidationRuleInput>({
    dias: '30',
    jornada: '8',
    tarifa: '',
    factor: '1',
    trabajados: '',
    asistencia: 'si',
  });

  useEffect(() => {
    if (!pay) return;
    setStep(1);
    setPreview(null);
    let prev: Partial<LiquidationRuleInput> = {};
    try {
      prev = JSON.parse(pay.condicion || '{}');
    } catch {
      prev = {};
    }
    setRule({
      dias: prev.dias || '30',
      jornada: prev.jornada || '8',
      tarifa: prev.tarifa ?? '',
      factor: prev.factor || '1',
      trabajados: prev.trabajados ?? '',
      asistencia: prev.asistencia === 'no' ? 'no' : 'si',
      ...(relation ? relation : {}),
    });
  }, [payId, pay, relation]);

  if (!payId || !pay) return null;

  const handlePreview = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const fullRule: LiquidationRuleInput = {
        ...rule,
        ...(relation ? relation : {}),
      };
      const detail = previewLiquidation(db, payId, fullRule);
      setPreview(detail);
      setStep(2);
    } catch (err) {
      alertError('Condiciones del sueldo', err);
    }
  };

  const handleApply = () => {
    try {
      const fullRule: LiquidationRuleInput = {
        ...rule,
        ...(relation ? relation : {}),
      };
      mutate((d) => {
        applyLiquidation(d, payId, fullRule);
      });
      toast('Liquidación guardada y validada');
      onClose();
      onApplied?.();
    } catch (err) {
      alertError('Liquidación', err);
    }
  };

  return (
    <Modal
      open={Boolean(payId)}
      onClose={onClose}
      title={
        step === 1
          ? 'Paso 1 de 2 · Condiciones del sueldo'
          : 'Paso 2 de 2 · Revisar liquidación'
      }
      subtitle={
        person ? (
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <span>{person.apellidos} {person.nombres} ·</span>
            <CompanyLogo company={pay.empresa} size="xs" showLabel />
            <span>· {pay.regimen} · Base: {formatMoney(pay.sueldo)}</span>
          </span>
        ) : undefined
      }
      maxWidth="max-w-xl"
      footer={
        step === 1 ? (
          <>
            <Button onClick={onClose}>Cancelar</Button>
            <Button kind="primary" onClick={handlePreview}>
              Ver vista previa
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => setStep(1)}>Volver a editar</Button>
            <Button
              kind="primary"
              disabled={Boolean(preview && preview.pendientes > 0)}
              onClick={handleApply}
            >
              Aplicar y validar
            </Button>
          </>
        )
      }
    >
      {step === 1 && (
        <form onSubmit={handlePreview} className="space-y-3.5 text-[13px]">
          {relation && (
            <div className="p-2.5 bg-[var(--warning-bg)] text-[var(--warning)] border border-[var(--border)] rounded-[6px] text-[12.5px]">
              <strong>Pago combinado activo:</strong> Total acordado S/ {relation.total_acordado}.
            </div>
          )}

          {/* Quick Rule Presets */}
          <div>
            <div className="text-[11.5px] font-medium text-[var(--muted)] mb-1.5">
              Reglas frecuentes
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: 'Mensual estándar (30d · 8h)', dias: '30', jornada: '8', factor: '1' },
                { label: 'Mensual extra 25% (30d · 8h · x1.25)', dias: '30', jornada: '8', factor: '1.25' },
                { label: 'Quincenal (15d · 8h)', dias: '15', jornada: '8', factor: '1' },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    setRule({ ...rule, dias: preset.dias, jornada: preset.jornada, factor: preset.factor })
                  }
                  className="px-2.5 py-1 text-[11.5px] font-medium bg-[var(--surface-subtle)] hover:bg-[var(--hover)] border border-[var(--border)] rounded-[5px] cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium mb-1">
                Días de la base salarial *
              </label>
              <input
                type="number"
                step="any"
                value={rule.dias}
                onChange={(e) => setRule({ ...rule, dias: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
                required
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium mb-1">
                Horas por jornada *
              </label>
              <input
                type="number"
                step="any"
                value={rule.jornada}
                onChange={(e) => setRule({ ...rule, jornada: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
                required
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium mb-1">
                Tarifa extra por hora (S/)
              </label>
              <input
                type="number"
                step="any"
                placeholder="Vacío = tarifa ordinaria"
                value={rule.tarifa}
                onChange={(e) => setRule({ ...rule, tarifa: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium mb-1">
                Multiplicador de horas extras *
              </label>
              <input
                type="number"
                step="any"
                value={rule.factor}
                onChange={(e) => setRule({ ...rule, factor: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
                required
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium mb-1">
                Días remunerados (opcional)
              </label>
              <input
                type="number"
                step="any"
                placeholder="Vacío = base completa"
                value={rule.trabajados}
                onChange={(e) => setRule({ ...rule, trabajados: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
              />
            </div>

            <div className="flex flex-col justify-center">
              <label className="flex items-center gap-2 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={rule.asistencia === 'si'}
                  onChange={(e) =>
                    setRule({ ...rule, asistencia: e.target.checked ? 'si' : 'no' })
                  }
                />
                <span>Usar asistencia aprobada</span>
              </label>
              <p className="text-[11px] text-[var(--muted)] mt-1">
                Desmarca solo si corresponde calcular sin asistencia.
              </p>
            </div>
          </div>

          {(() => {
            const exp = explainPayDiscount(db, pay);
            const attRows = db.attendance.filter((a) => a.pago === pay.id && !a.eliminado);
            const pendingCount = attRows.filter(
              (a) => !a.aprobado || a.minutos === null || a.esperados === null
            ).length;
            const readyToApprove = attRows.filter(
              (a) =>
                !a.aprobado &&
                a.estado !== 'Pendiente' &&
                a.minutos !== null &&
                a.esperados !== null
            ).length;
            if (attRows.length === 0 && exp.discountAdjustments.length === 0) return null;
            return (
              <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[6px] p-2.5 text-[12px] space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>Asistencia cargada:</strong> {attRows.length} jornada(s) ·{' '}
                    {exp.missedDays.length} día(s) faltado(s) · {exp.shortDays.length} incompleta(s)
                    {pendingCount > 0 ? ` · ${pendingCount} por aprobar` : ''}
                  </span>
                  {readyToApprove > 0 && (
                    <Button
                      onClick={() => {
                        let c = 0;
                        mutate((d) => {
                          c = approveValidAttendanceForPay(d, pay.id);
                        });
                        if (c > 0) toast(`${c} jornada(s) aprobada(s)`);
                      }}
                    >
                      Aprobar {readyToApprove} lista(s)
                    </Button>
                  )}
                </div>
                {exp.missedDays.length > 0 && (
                  <div className="text-[11.5px] text-[var(--muted)] font-mono">
                    Faltas: {exp.missedDays.map((m) => m.fecha).join(', ')}
                  </div>
                )}
              </div>
            );
          })()}
        </form>
      )}

      {step === 2 && preview && (
        <div className="space-y-3 text-[13px]">
          <div className="flex flex-wrap gap-4 text-[12.5px] font-mono tabular-nums">
            <span>
              <strong>Faltantes:</strong> {preview.faltas_h}h
            </span>
            <span>
              <strong>Extras:</strong> {preview.extras_h}h
            </span>
            <span>
              <strong>Tarifa ord.:</strong> S/ {preview.resultado.tarifa}/h
            </span>
          </div>

          <div className="border border-[var(--border)] rounded-[6px] overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[var(--surface-subtle)] text-[12px] font-semibold text-[var(--muted)]">
                  <th className="px-3.5 py-2">Concepto</th>
                  <th className="px-3.5 py-2 text-right">Importe (S/)</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ['Sueldo del periodo', preview.resultado.base],
                  ['Descuento por asistencia', preview.resultado.descuento],
                  ['Otros descuentos', preview.resultado.otros],
                  ['Horas extras de asistencia', preview.resultado.extra],
                  ['Otros ingresos', preview.resultado.adicionales],
                  ['Total a pagar', preview.resultado.pago],
                ].map(([label, val], idx) => (
                  <tr
                    key={label}
                    className={
                      idx === 5
                        ? 'bg-[var(--success-bg)] text-[var(--success)] font-bold border-t border-[var(--border)]'
                        : 'bg-[var(--surface)] border-t border-[var(--border)]'
                    }
                  >
                    <td className="px-3.5 py-2">{label}</td>
                    <td className="px-3.5 py-2 text-right font-mono tabular-nums">{val}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {((preview.detalle_faltas && preview.detalle_faltas.length > 0) ||
            preview.ajustes.some(
              (a) => a.tipo !== 'Feriado (sin descanso sustitutorio)' && a.tipo !== 'Ingreso fijo' && a.tipo !== 'Horas extra'
            )) && (
            <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[6px] px-3 py-2 text-[12px] space-y-1">
              <div className="font-semibold text-[var(--text)]">
                Detalle del descuento y días faltados
              </div>
              {preview.detalle_faltas?.map((f) => (
                <div key={`${f.fecha}-${f.tipo}`} className="flex justify-between gap-2 text-[var(--muted)]">
                  <span>
                    <strong className="font-mono text-[var(--danger)]">{f.fecha}</strong> · {f.tipo} (
                    {durationLabel(f.minutos_faltantes)})
                  </span>
                  <span className="font-mono tabular-nums text-[var(--danger)]">−{f.importe}</span>
                </div>
              ))}
              {preview.ajustes
                .filter(
                  (a) =>
                    a.tipo !== 'Feriado (sin descanso sustitutorio)' &&
                    a.tipo !== 'Ingreso fijo' &&
                    a.tipo !== 'Horas extra'
                )
                .map((a) => (
                  <div key={a.id} className="flex justify-between gap-2 text-[var(--muted)]">
                    <span>
                      {a.tipo} · {a.concepto}
                    </span>
                    <span className="font-mono tabular-nums text-[var(--danger)]">−{a.importe}</span>
                  </div>
                ))}
            </div>
          )}

          {preview.ajustes.some((a) => a.tipo === 'Feriado (sin descanso sustitutorio)') && (
            <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[6px] px-3 py-2 text-[12px] space-y-1">
              <div className="font-semibold text-[var(--text)]">Feriados laborados sin descanso sustitutorio</div>
              {preview.ajustes
                .filter((a) => a.tipo === 'Feriado (sin descanso sustitutorio)')
                .map((a) => (
                  <div key={a.id} className="flex justify-between text-[var(--muted)]">
                    <span>{a.concepto}</span>
                    <span className="font-mono tabular-nums text-[var(--text)]">+{a.importe}</span>
                  </div>
                ))}
            </div>
          )}

          {preview.pendientes > 0 && (
            <StatusBadge
              tone="warning"
              text={`${preview.pendientes} asistencias pendientes: aprueba o revisa antes de guardar.`}
            />
          )}

          <p className="text-[12px] text-[var(--muted)]">{preview.aviso}</p>
        </div>
      )}
    </Modal>
  );
}
