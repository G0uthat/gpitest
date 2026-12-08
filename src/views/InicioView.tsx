import React, { useMemo, useState } from 'react';
import { ArrowRight, Cake, Download, FileScan, Upload } from 'lucide-react';
import { useApp } from '../store';
import { addAudit, computeMonthOverview, computeStages, getUpcomingBirthdays } from '../services';
import { formatMoney } from '../motor';
import { exportTemplateV3 } from '../excel';
import { Button, Modal, PageHelpButton, StatusBadge } from '../components/UI';
import { CompanyLogo } from '../components/CompanyLogo';

export function InicioView({
  onOpenImport,
  onOpenExport,
  onOpenOcr,
}: {
  onOpenImport: () => void;
  onOpenExport: () => void;
  onOpenOcr: () => void;
}) {
  const {
    db,
    mutate,
    pid,
    company,
    setModule,
    setNewMonthModalOpen,
    setSelectedPayId,
    setSelectedAttendancePayId,
    confirm,
    toast,
    alertError,
    notify,
  } = useApp();

  const [closeModalOpen, setCloseModalOpen] = useState(false);

  const data = computeMonthOverview(db, pid, company);
  const fullData = computeMonthOverview(db, pid, 'Todas');
  const stageStates = computeStages(data);
  const upcomingBirthdays = useMemo(() => getUpcomingBirthdays(db, new Date(), 3), [db]);

  const navigateWithSelection = (
    targetModule: 'Sueldos' | 'Asistencia' | 'Lectura de documentos' | 'Reportes',
    ids: string[],
    hintMsg?: string
  ) => {
    if (targetModule === 'Sueldos' && ids.length > 0) {
      setSelectedPayId(ids[0]);
    }
    if (targetModule === 'Asistencia' && ids.length > 0) {
      const att = db.attendance.find((a) => a.id === ids[0]);
      if (att) setSelectedAttendancePayId(att.pago);
    }
    setModule(targetModule);
    if (hintMsg) notify(hintMsg);
  };

  // Smart next-step recommendation so users always know what to do next
  const nextRecommendation = (() => {
    if (!data.period) {
      return {
        title: 'Crea o selecciona un mes para comenzar',
        desc: 'Abre una carpeta mensual nueva o copia la nómina de un periodo anterior en segundos.',
        cta: 'Crear mes',
        onAction: () => setNewMonthModalOpen(true),
      };
    }
    if (data.closed) {
      return {
        title: `Periodo ${data.period.mes} ${data.period.anio} cerrado`,
        desc: 'Los datos están protegidos. Puedes consultar el historial o exportar reportes.',
        cta: 'Abrir Reportes',
        onAction: () => setModule('Reportes'),
      };
    }
    if (data.links === 0) {
      return {
        title: 'Aún no hay trabajadores en este mes',
        desc: 'Importa tu archivo Excel habitual o registra un vínculo manualmente desde Sueldos.',
        cta: 'Importar Excel',
        onAction: onOpenImport,
      };
    }
    if (data.documentsPending.length > 0) {
      return {
        title: `Tienes ${data.documentsPending.length} documento(s) sin revisar`,
        desc: 'Convierte las capturas biométricas en jornadas de asistencia antes de calcular los sueldos.',
        cta: 'Ir a Documentos',
        onAction: () => navigateWithSelection('Lectura de documentos', data.documentsPending),
      };
    }
    if (data.attendancePending.length > 0) {
      return {
        title: `Tienes ${data.attendancePending.length} jornada(s) de asistencia por aprobar`,
        desc: 'Verifica las horas registradas en el calendario y apruébalas para incluirlas en el cálculo.',
        cta: 'Revisar asistencia',
        onAction: () => navigateWithSelection('Asistencia', data.attendancePending),
      };
    }
    if (data.invalid.length > 0) {
      return {
        title: `Faltan ${data.invalid.length} importe(s) por calcular o validar`,
        desc: 'Abre Sueldos y revisa cada vínculo pendiente desde el panel de acciones rápidas.',
        cta: 'Ir a Sueldos',
        onAction: () =>
          navigateWithSelection('Sueldos', data.invalid, 'Selecciona un vínculo pendiente para calcular o validar.'),
      };
    }
    if (data.readyToPay.length > 0) {
      return {
        title: `Listo para registrar ${data.readyToPay.length} pago(s) validado(s)`,
        desc: 'Todos los importes están validados. Marca como pagados los abonos ya realizados.',
        cta: 'Registrar pagos',
        onAction: () => navigateWithSelection('Sueldos', data.readyToPay, 'Confirma los pagos validados.'),
      };
    }
    return {
      title: 'Todo el periodo está validado y pagado',
      desc: 'Ya puedes revisar el resumen de cierre y proteger el periodo.',
      cta: 'Revisar cierre',
      onAction: () => setCloseModalOpen(true),
    };
  })();

  const flowSteps = [
    {
      num: '01',
      label: 'Importar',
      action: data.period ? 'Importar Excel' : 'Crear mes',
      disabled: data.closed,
      onClick: data.period ? onOpenImport : () => setNewMonthModalOpen(true),
    },
    {
      num: '02',
      label: 'Asistencia',
      action: 'Revisar jornadas',
      disabled: !data.period,
      onClick: () => navigateWithSelection('Asistencia', data.attendancePending),
    },
    {
      num: '03',
      label: 'Calcular',
      action: 'Ir a Sueldos',
      disabled: !data.period,
      onClick: () =>
        navigateWithSelection(
          'Sueldos',
          data.toCalculate,
          'Selecciona un vínculo y pulsa Calcular.'
        ),
    },
    {
      num: '04',
      label: 'Validar',
      action: 'Revisar importes',
      disabled: !data.period,
      onClick: () =>
        navigateWithSelection(
          'Sueldos',
          data.invalid,
          'Comprueba el importe o utiliza Validar histórico.'
        ),
    },
    {
      num: '05',
      label: 'Pagar',
      action: 'Confirmar pagos',
      disabled: !data.period,
      onClick: () =>
        navigateWithSelection(
          'Sueldos',
          data.readyToPay.length ? data.readyToPay : data.unpaid,
          'Marca como pagado solo después de confirmar el pago.'
        ),
    },
    {
      num: '06',
      label: 'Cerrar',
      action: data.closed ? 'Ver cierre' : 'Cerrar periodo',
      disabled: !data.period,
      onClick: () => setCloseModalOpen(true),
    },
  ];

  const pendingRows = [
    {
      name: 'Importes por validar',
      chip: `${data.invalid.length} · ${data.missing.length} sin importe`,
      isPending: data.invalid.length > 0,
      actionLabel: 'Ir a Sueldos',
      onClick: () =>
        navigateWithSelection('Sueldos', data.invalid, 'Revisa los importes pendientes.'),
    },
    {
      name: 'Asistencias por revisar',
      chip: data.attendanceCount ? `${data.attendancePending.length} pendientes` : 'Sin registros',
      isPending: data.attendancePending.length > 0,
      actionLabel: 'Ir a Asistencia',
      onClick: () => navigateWithSelection('Asistencia', data.attendancePending),
    },
    {
      name: 'Documentos sin revisar',
      chip:
        `${data.documentsPending.length}` +
        (data.globalDocumentsPending ? ` (${data.globalDocumentsPending} sin mes)` : ''),
      isPending: data.documentsPending.length > 0,
      actionLabel: 'Ir a Documentos',
      onClick: () => navigateWithSelection('Lectura de documentos', data.documentsPending),
    },
    {
      name: 'Pagos pendientes',
      chip: `${data.unpaid.length} · ${data.readyToPay.length} validados`,
      isPending: data.unpaid.length > 0,
      actionLabel: 'Ver pagos',
      onClick: () =>
        navigateWithSelection(
          'Sueldos',
          data.readyToPay.length ? data.readyToPay : data.unpaid,
          'Revisa el estado de pago de los vínculos.'
        ),
    },
    {
      name: 'Cierre del periodo',
      chip: data.closed ? 'Cerrado' : data.period ? 'Abierto' : 'Sin mes',
      isPending: Boolean(data.period && !data.closed),
      actionLabel: 'Ver cierre',
      onClick: () => setCloseModalOpen(true),
    },
  ];

  const handleTogglePeriodClose = () => {
    if (!fullData.period) return;
    setCloseModalOpen(false);
    confirm({
      title: 'Periodo',
      message: `¿${fullData.closed ? 'Reabrir' : 'Cerrar'} el periodo ${fullData.period.mes} ${fullData.period.anio}?`,
      confirmLabel: fullData.closed ? 'Reabrir periodo' : 'Cerrar periodo',
      onConfirm: () => {
        mutate((d) => {
          const p = d.periods.find((x) => x.id === fullData.period!.id);
          if (p) {
            p.cerrado = p.cerrado ? 0 : 1;
            addAudit(d, 'Cambio de cierre', String(p.id));
          }
        });
        toast(fullData.closed ? 'Periodo reabierto' : 'Periodo cerrado');
      },
    });
  };

  return (
    <div className="space-y-5 pb-6">
      {/* Page Title & Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[20px] font-semibold tracking-tight">Inicio</h1>
            <PageHelpButton moduleName="Inicio" />
          </div>
          <p className="text-[12.5px] text-[var(--muted)] mt-0.5">
            {data.period
              ? `${data.period.mes} ${data.period.anio} · ${
                  data.closed ? 'Periodo cerrado (solo lectura)' : 'Periodo abierto para edición'
                }`
              : 'Selecciona o crea un mes para comenzar'}
          </p>
        </div>

        <div data-tour="inicio-actions" className="flex flex-wrap items-center gap-2">
          <Button disabled={!data.period || data.closed} onClick={onOpenOcr}>
            <FileScan className="w-3.5 h-3.5" />
            <span>Leer asistencia (OCR)</span>
          </Button>
          <Button disabled={!data.period} onClick={onOpenExport}>
            <Download className="w-3.5 h-3.5" />
            <span>Exportar</span>
          </Button>
          <Button
            disabled={!data.period}
            onClick={() => {
              try {
                if (pid) exportTemplateV3(db, pid);
              } catch (err) {
                alertError('Exportar plantilla', err);
              }
            }}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Plantilla V3</span>
          </Button>
          {data.period === null ? (
            <Button kind="primary" onClick={() => setNewMonthModalOpen(true)}>
              Crear mes
            </Button>
          ) : (
            <Button kind="primary" disabled={data.closed} onClick={onOpenImport}>
              <Upload className="w-3.5 h-3.5" />
              <span>Importar Excel</span>
            </Button>
          )}
        </div>
      </div>

      {/* Smart Next Action Banner */}
      <div
        data-tour="inicio-next-action"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] px-4 py-3.5 flex flex-wrap items-center justify-between gap-4"
      >
        <div className="min-w-0 flex-1">
          <div className="text-[11.5px] font-semibold text-[var(--primary)]">
            Siguiente paso recomendado
          </div>
          <div className="text-[15px] font-semibold mt-0.5">{nextRecommendation.title}</div>
          <p className="text-[12.5px] text-[var(--muted)] mt-0.5">{nextRecommendation.desc}</p>
        </div>
        <Button kind="primary" onClick={nextRecommendation.onAction}>
          <span>{nextRecommendation.cta}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Button>
      </div>

      {/* 3-Day Advance Birthday Alert */}
      {upcomingBirthdays.length > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/40 rounded-[8px] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Cake className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold text-amber-300">
                Recordatorio de cumpleaños (próximos 3 días)
              </div>
              <div className="text-[13px] text-[var(--text)] mt-0.5">
                {upcomingBirthdays
                  .map((b) =>
                    b.daysLeft === 0
                      ? `${b.fullName} cumple años HOY (${b.dateLabel})`
                      : b.daysLeft === 1
                        ? `${b.fullName} cumple años mañana (${b.dateLabel})`
                        : `${b.fullName} cumple años en ${b.daysLeft} días (${b.dateLabel})`
                  )
                  .join(' · ')}
              </div>
            </div>
          </div>
          <Button size="sm" onClick={() => setModule('Calendario de oficina')}>
            Ver calendario
          </Button>
        </div>
      )}

      {/* Metrics Strip */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border)]">
        {[
          ['Total registrado', data.total, `${data.links} vínculos · ${data.missing.length} sin importe`],
          ['Pagado', data.paid, `${data.paidCount} de ${data.links} confirmados`],
          ['Por pagar', data.pending, `Descuentos ${formatMoney(data.discounts)} · Adicionales ${formatMoney(data.extras)}`],
        ].map(([label, val, sub]) => (
          <div key={String(label)} className="px-4 py-3.5">
            <div className="text-[12px] font-medium text-[var(--muted)]">{label}</div>
            <div className="text-[22px] font-semibold font-mono tabular-nums tracking-tight mt-1">
              {data.links ? formatMoney(val) : '—'}
            </div>
            <div className="text-[11.5px] text-[var(--muted)] mt-1 truncate">{sub}</div>
          </div>
        ))}
      </div>

      {/* 6-Stage Monthly Workflow */}
      <section data-tour="inicio-flow">
        <div className="flex items-center justify-between mb-2.5">
          <h2 className="text-[15px] font-semibold">Flujo del mes</h2>
          <span className="text-[12px] text-[var(--muted)]">
            Haz clic en cualquier etapa para continuar
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {flowSteps.map((step, i) => {
            const st = stageStates[i];
            return (
              <button
                key={step.label}
                type="button"
                disabled={step.disabled}
                onClick={step.onClick}
                className="text-left bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--primary)] rounded-[8px] p-3 flex flex-col justify-between gap-2.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-[13px] font-semibold">
                    {step.num}. {step.label}
                  </span>
                </div>
                <StatusBadge text={st.state} tone={st.tone} />
                <div className="text-[12px] font-medium text-[var(--primary)] flex items-center gap-1 pt-0.5">
                  <span>{step.action}</span>
                  <ArrowRight className="w-3 h-3" />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Two-Column Pendientes + Resumen */}
      <div data-tour="inicio-summary" className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <section className="lg:col-span-6">
          <h2 className="text-[15px] font-semibold mb-2.5">Pendientes del periodo</h2>
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] divide-y divide-[var(--border)]">
            {pendingRows.map((row) => (
              <div
                key={row.name}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-medium text-[13px]">{row.name}</div>
                  <div className="mt-0.5">
                    <StatusBadge text={row.chip} tone={row.isPending ? 'warning' : 'neutral'} />
                  </div>
                </div>
                <Button size="sm" disabled={!data.period} onClick={row.onClick}>
                  {row.actionLabel}
                </Button>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-6">
          <h2 className="text-[15px] font-semibold mb-2.5">Resumen por empresa y proyecto</h2>
          {data.groups.length === 0 ? (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] p-6 text-center text-[13px] text-[var(--muted)]">
              Aún no hay registros para este periodo y empresa.
            </div>
          ) : (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] overflow-x-auto">
              <table className="w-full text-left border-collapse text-[13px]">
                <thead>
                  <tr className="bg-[var(--surface-subtle)] text-[12px] font-semibold text-[var(--muted)] border-b border-[var(--border)]">
                    <th className="px-3.5 py-2">Empresa</th>
                    <th className="px-3.5 py-2">Proyecto</th>
                    <th className="px-3.5 py-2 text-right">Vínculos</th>
                    <th className="px-3.5 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {data.groups.map((g, idx) => (
                    <tr
                      key={`${g.company}-${g.project}`}
                      className={`border-t border-[var(--border)] ${idx % 2 ? 'bg-[var(--row-alt)]' : ''}`}
                    >
                      <td className="px-3.5 py-2 font-medium">
                        <CompanyLogo company={g.company} size="sm" showLabel />
                      </td>
                      <td className="px-3.5 py-2 text-[var(--muted)]">{g.project}</td>
                      <td className="px-3.5 py-2 text-right font-mono tabular-nums">{g.count}</td>
                      <td className="px-3.5 py-2 text-right font-mono tabular-nums font-medium">
                        {formatMoney(g.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Revisión de cierre Modal */}
      <Modal
        open={closeModalOpen}
        onClose={() => setCloseModalOpen(false)}
        title="Revisión de cierre"
        maxWidth="max-w-md"
        footer={
          <>
            <Button onClick={() => setCloseModalOpen(false)}>Volver</Button>
            {!fullData.closed ? (
              <Button kind="primary" onClick={handleTogglePeriodClose}>
                Cerrar periodo
              </Button>
            ) : (
              <Button onClick={handleTogglePeriodClose}>Reabrir periodo</Button>
            )}
          </>
        }
      >
        {fullData.period && (
          <div className="space-y-3 text-[13px]">
            <div className="text-[15px] font-semibold">
              {fullData.period.mes} de {fullData.period.anio}
            </div>
            <div className="text-[var(--muted)]">
              Alcance: todas las empresas · {fullData.closed ? 'Periodo cerrado.' : 'Periodo abierto.'}
            </div>
            <ul className="space-y-1.5 pt-2 border-t border-[var(--border)]">
              <li>
                {fullData.links} vínculos · {fullData.missing.length} sin importe
              </li>
              <li>{fullData.invalid.length} importes por validar</li>
              <li>{fullData.attendancePending.length} asistencias por revisar</li>
              <li>
                {fullData.documentsPending.length - fullData.globalDocumentsPending} documentos del
                mes sin revisar
              </li>
              <li>{fullData.globalDocumentsPending} documentos sin mes</li>
              <li>{fullData.unpaid.length} vínculos sin pago confirmado</li>
            </ul>
            <p className="text-[12px] text-[var(--muted)] pt-1">
              El cierre protege el periodo contra cambios accidentales. Puedes reabrirlo cuando lo necesites.
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}
