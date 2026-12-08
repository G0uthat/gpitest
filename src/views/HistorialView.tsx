import React, { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  CalendarRange,
  Download,
  FileSpreadsheet,
  FileWarning,
  History,
  Search,
  User,
} from 'lucide-react';
import type { LiquidationDetail, PayLink } from '../types';
import { MONTHS } from '../types';
import { useApp } from '../store';
import { dec, formatMoney } from '../motor';
import { exportTablePdf, exportTableXlsx } from '../excel';
import { formatTxtAuditLine, readProtectedTxtEntries } from '../vault';
import { Button, Modal, PageHelpButton, StatusBadge } from '../components/UI';
import { CompanyLogo } from '../components/CompanyLogo';

type HistTab = 'periods' | 'timeline' | 'calculations' | 'removals';

export function HistorialView({
  onOpenPersonProfile,
}: {
  onOpenPersonProfile: (personId: string) => void;
}) {
  const { db, company, selectPeriod, setModule, toast } = useApp();

  const [tab, setTab] = useState<HistTab>('periods');
  const [search, setSearch] = useState('');
  const [filterRegime, setFilterRegime] = useState('Todos');
  const [filterPersonId, setFilterPersonId] = useState('Todos');
  const [detailPay, setDetailPay] = useState<PayLink | null>(null);
  const [txtLines, setTxtLines] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    readProtectedTxtEntries()
      .then((raw) => {
        if (active) {
          setTxtLines(
            raw
              .split('\n')
              .map((s) => s.trim())
              .filter((s) => Boolean(s) && !s.startsWith('#'))
          );
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [(db.workerSecurityLogs || []).length]);

  const orderedPeriods = useMemo(
    () =>
      [...db.periods]
        .filter((p) => !p.eliminado)
        .sort(
          (a, b) =>
            b.anio - a.anio ||
            MONTHS.indexOf(b.mes as (typeof MONTHS)[number]) -
              MONTHS.indexOf(a.mes as (typeof MONTHS)[number])
        ),
    [db.periods]
  );

  const periodSummaries = useMemo(() => {
    return orderedPeriods.map((p) => {
      const pays = db.pays.filter(
        (x) =>
          x.periodo === p.id &&
          !x.eliminado &&
          (company === 'Todas' || x.empresa === company)
      );
      const total = pays.reduce((s, r) => s + dec(r.monto), 0);
      const paidPays = pays.filter((r) => (r.estado || '').toUpperCase() === 'PAGADO');
      const paid = paidPays.reduce((s, r) => s + dec(r.monto), 0);
      const discounts = pays.reduce((s, r) => s + dec(r.descuento), 0);
      const extras = pays.reduce((s, r) => s + dec(r.extra), 0);
      return {
        period: p,
        links: pays.length,
        paidCount: paidPays.length,
        total,
        paid,
        pending: total - paid,
        discounts,
        extras,
      };
    });
  }, [orderedPeriods, db.pays, company]);

  const allTimelineRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.pays
      .filter((p) => {
        if (p.eliminado) return false;
        const per = db.periods.find((qPer) => qPer.id === p.periodo && !qPer.eliminado);
        if (!per) return false;
        if (company !== 'Todas' && p.empresa !== company) return false;
        if (filterRegime !== 'Todos' && p.regimen !== filterRegime) return false;
        if (filterPersonId !== 'Todos' && p.persona !== filterPersonId) return false;
        return true;
      })
      .map((p) => {
        const person = db.people.find((t) => t.id === p.persona);
        const per = db.periods.find((qPer) => qPer.id === p.periodo);
        return {
          pay: p,
          personName: person ? `${person.apellidos} ${person.nombres}` : p.persona,
          dni: person?.dni || '',
          periodAnio: per?.anio || 0,
          periodMesIdx: per ? MONTHS.indexOf(per.mes as (typeof MONTHS)[number]) : 0,
          periodLabel: per ? `${per.mes} ${per.anio}` : '',
        };
      })
      .filter((row) => {
        if (!q) return true;
        return [
          row.personName,
          row.dni,
          row.pay.empresa,
          row.pay.regimen,
          row.pay.cargo,
          row.pay.proyecto,
          row.periodLabel,
          row.pay.estado,
        ]
          .join(' ')
          .toLowerCase()
          .includes(q);
      })
      .sort(
        (a, b) =>
          b.periodAnio - a.periodAnio ||
          b.periodMesIdx - a.periodMesIdx ||
          a.personName.localeCompare(b.personName)
      );
  }, [db.pays, db.people, db.periods, company, filterRegime, filterPersonId, search]);

  const calculationRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...db.calculations]
      .sort((a, b) => b.fecha.localeCompare(a.fecha))
      .map((calc) => {
        const pay = db.pays.find((p) => p.id === calc.pago);
        if (!pay) return null;
        if (company !== 'Todas' && pay.empresa !== company) return null;
        if (filterRegime !== 'Todos' && pay.regimen !== filterRegime) return null;
        if (filterPersonId !== 'Todos' && pay.persona !== filterPersonId) return null;
        const person = db.people.find((t) => t.id === pay.persona);
        const per = db.periods.find((qPer) => qPer.id === pay.periodo);
        let parsed: LiquidationDetail | null = null;
        try {
          parsed = JSON.parse(calc.detalle) as LiquidationDetail;
        } catch {
          parsed = null;
        }
        return {
          calc,
          pay,
          personName: person ? `${person.apellidos} ${person.nombres}` : pay.persona,
          periodLabel: per ? `${per.mes} ${per.anio}` : String(pay.periodo),
          parsed,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .filter((row) => {
        if (!q) return true;
        return [row.personName, row.pay.empresa, row.pay.regimen, row.periodLabel, row.calc.fecha]
          .join(' ')
          .toLowerCase()
          .includes(q);
      });
  }, [db.calculations, db.pays, db.people, db.periods, company, filterRegime, filterPersonId, search]);

  const removalEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    const fromState = (db.workerSecurityLogs || []).filter((l) => {
      const text = `${l.accion} ${l.detalle} ${l.motivo || ''}`.toLowerCase();
      return (
        l.motivo ||
        /quitar|retir|elimin|papelera|reabrir|desactiv/.test(text)
      );
    });
    const sigSeen = new Set(fromState.map((l) => formatTxtAuditLine(l)));
    const extraTxt = txtLines
      .filter((line) => !sigSeen.has(line) && (/POR_QUE:\s*(?!—)/.test(line) || /QUITAR|RETIR|PAPELERA|REABRIR|ELIMIN/i.test(line)))
      .map((line, idx) => {
        const m = /^\[([^\]]+)\]\s*\|\s*([^|]+)\|\s*([^|]+)\|\s*([^|]+)\|\s*POR_QUE:\s*([^|]+)\|\s*([^|]+)/.exec(line);
        return {
          id: `txt-${idx}`,
          fecha: m?.[1]?.trim() || '—',
          categoria: (m?.[2]?.trim().toLowerCase() || 'sueldo') as 'sueldo',
          accion: m?.[3]?.trim() || 'Registro TXT',
          trabajador: m?.[4]?.trim() || '—',
          motivo: m?.[5]?.trim() === '—' ? '' : m?.[5]?.trim() || '',
          detalle: m?.[6]?.trim() || line,
          empresa: '',
        };
      });

    return [...fromState, ...extraTxt].filter((ev) => {
      if (company !== 'Todas' && ev.empresa && ev.empresa !== company) return false;
      if (!q) return true;
      return [ev.accion, ev.trabajador, ev.motivo || '', ev.detalle, ev.fecha]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [db.workerSecurityLogs, txtLines, company, search]);

  const globalTotals = useMemo(() => {
    const paid = periodSummaries.reduce((s, r) => s + r.paid, 0);
    const total = periodSummaries.reduce((s, r) => s + r.total, 0);
    const links = periodSummaries.reduce((s, r) => s + r.links, 0);
    return {
      periodsCount: periodSummaries.length,
      links,
      total,
      paid,
      removalsCount: removalEvents.length,
    };
  }, [periodSummaries, removalEvents.length]);

  const regimeOptions = useMemo(
    () => ['Todos', ...Array.from(new Set(db.pays.filter((p) => !p.eliminado).map((p) => p.regimen))).sort()],
    [db.pays]
  );

  const exportCurrentTab = (kind: 'xlsx' | 'pdf') => {
    if (tab === 'periods') {
      const headers = ['Periodo', 'Estado', 'Vínculos', 'Pagados', 'Descuentos', 'Adicionales', 'Total', 'Pagado', 'Por pagar'];
      const rows = periodSummaries.map((s) => [
        `${s.period.mes} ${s.period.anio}`,
        s.period.cerrado ? 'Cerrado' : 'Abierto',
        s.links,
        s.paidCount,
        s.discounts.toFixed(2),
        s.extras.toFixed(2),
        s.total.toFixed(2),
        s.paid.toFixed(2),
        s.pending.toFixed(2),
      ]);
      if (kind === 'xlsx') exportTableXlsx('Historial_Periodos', headers, rows);
      else exportTablePdf('Historial por periodos', `Empresa: ${company}`, headers, rows, 'Historial_Periodos');
    } else if (tab === 'removals') {
      const headers = ['Fecha y Hora', 'Acción', 'Trabajador', 'Por qué (Motivo)', 'Detalle'];
      const rows = removalEvents.map((e) => [e.fecha, e.accion, e.trabajador, e.motivo || '—', e.detalle]);
      if (kind === 'xlsx') exportTableXlsx('Historial_Retiros_Motivos', headers, rows);
      else exportTablePdf('Historial de retiros y motivos', `Empresa: ${company}`, headers, rows, 'Historial_Retiros_Motivos');
    } else {
      const headers = ['Periodo', 'Trabajador', 'DNI', 'Empresa', 'Régimen', 'Sueldo', 'Descuento', 'Extra', 'A pagar', 'Estado'];
      const rows = allTimelineRows.map((r) => [
        r.periodLabel,
        r.personName,
        r.dni,
        r.pay.empresa,
        r.pay.regimen,
        r.pay.sueldo,
        r.pay.descuento,
        r.pay.extra,
        r.pay.monto || '0.00',
        r.pay.estado,
      ]);
      if (kind === 'xlsx') exportTableXlsx('Historial_Pagos_Historico', headers, rows);
      else exportTablePdf('Evolución histórica de pagos', `Empresa: ${company}`, headers, rows, 'Historial_Pagos_Historico');
    }
    toast('Historial exportado');
  };

  let parsedDetail: LiquidationDetail | null = null;
  if (detailPay?.regla) {
    try {
      parsedDetail = JSON.parse(detailPay.regla) as LiquidationDetail;
    } catch {
      parsedDetail = null;
    }
  }

  return (
    <div className="flex flex-col h-full min-h-0 gap-3">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[20px] font-semibold tracking-tight flex items-center gap-2">
              <History className="w-5 h-5 text-[var(--primary)]" />
              <span>Historial histórico de nómina</span>
            </h1>
            <PageHelpButton moduleName="Historial" />
          </div>
          <p className="text-[12.5px] text-[var(--muted)]">
            Comparativa multi-mes de periodos, liquidaciones guardadas y retiros de Planilla / RH con su motivo.
          </p>
        </div>
        <div data-tour="historial-header" className="flex items-center gap-2">
          <Button onClick={() => exportCurrentTab('xlsx')}>
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel</span>
          </Button>
          <Button onClick={() => exportCurrentTab('pdf')}>
            <Download className="w-3.5 h-3.5" />
            <span>PDF</span>
          </Button>
        </div>
      </div>

      {/* Multi-period KPI strip */}
      <div data-tour="historial-kpis" className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] px-3.5 py-2.5">
          <div className="text-[11.5px] text-[var(--muted)]">Periodos históricos</div>
          <div className="text-[19px] font-semibold font-mono tabular-nums mt-0.5">
            {globalTotals.periodsCount}
          </div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] px-3.5 py-2.5">
          <div className="text-[11.5px] text-[var(--muted)]">Vínculos acumulados</div>
          <div className="text-[19px] font-semibold font-mono tabular-nums mt-0.5">
            {globalTotals.links}
          </div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] px-3.5 py-2.5">
          <div className="text-[11.5px] text-[var(--muted)]">Total pagado acumulado</div>
          <div className="text-[19px] font-semibold font-mono tabular-nums mt-0.5 text-[var(--success)]">
            {formatMoney(globalTotals.paid)}
          </div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] px-3.5 py-2.5">
          <div className="text-[11.5px] text-[var(--muted)]">Retiros / bajas con motivo</div>
          <div className="text-[19px] font-semibold font-mono tabular-nums mt-0.5 text-[var(--warning)]">
            {globalTotals.removalsCount}
          </div>
        </div>
      </div>

      {/* Sub-tabs + Filters */}
      <div
        data-tour="historial-tabs"
        className="flex flex-wrap items-center justify-between gap-3 bg-[var(--surface)] border border-[var(--border)] rounded-[8px] px-3 py-2"
      >
        <div className="flex flex-wrap items-center gap-1 bg-[var(--surface-subtle)] p-1 rounded-[6px]">
          {[
            { id: 'periods' as HistTab, label: `Resumen por periodos (${periodSummaries.length})`, icon: CalendarRange },
            { id: 'timeline' as HistTab, label: `Pagos por trabajador (${allTimelineRows.length})`, icon: User },
            { id: 'calculations' as HistTab, label: `Cálculos realizados (${calculationRows.length})`, icon: Calculator },
            { id: 'removals' as HistTab, label: `Retiros Planilla / RH / Pagos (${removalEvents.length})`, icon: FileWarning },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px] rounded-[5px] cursor-pointer ${
                  tab === t.id
                    ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs font-semibold'
                    : 'text-[var(--muted)] hover:text-[var(--text)] font-medium'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar trabajador, motivo o mes..."
              className="pl-8 pr-2.5 py-1 bg-[var(--bg)] border border-[var(--border)] rounded-[6px] text-[12.5px] w-56"
            />
          </div>
          {(tab === 'timeline' || tab === 'calculations') && (
            <>
              <select
                value={filterPersonId}
                onChange={(e) => setFilterPersonId(e.target.value)}
                className="bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1 text-[12.5px] max-w-[200px]"
              >
                <option value="Todos">Todos los trabajadores</option>
                {[...db.people]
                  .sort((a, b) => `${a.apellidos} ${a.nombres}`.localeCompare(`${b.apellidos} ${b.nombres}`))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.apellidos} {p.nombres}
                    </option>
                  ))}
              </select>
              <select
                value={filterRegime}
                onChange={(e) => setFilterRegime(e.target.value)}
                className="bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1 text-[12.5px]"
              >
                {regimeOptions.map((r) => (
                  <option key={r} value={r}>
                    {r === 'Todos' ? 'Todos los regímenes' : r}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      </div>

      {/* Body Table */}
      <div
        data-tour="historial-table"
        className="flex-1 min-h-0 bg-[var(--surface)] border border-[var(--border)] rounded-[8px] overflow-auto"
      >
        {tab === 'periods' && (
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)]">
              <tr className="text-[12px] font-semibold text-[var(--muted)]">
                <th className="px-3 py-2">Periodo</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2 text-right">Vínculos</th>
                <th className="px-3 py-2 text-right">Pagados</th>
                <th className="px-3 py-2 text-right">Descuentos</th>
                <th className="px-3 py-2 text-right">Adicionales</th>
                <th className="px-3 py-2 text-right">Total neto</th>
                <th className="px-3 py-2 text-right">Pagado</th>
                <th className="px-3 py-2 text-right">Acción</th>
              </tr>
            </thead>
            <tbody>
              {periodSummaries.map((s, idx) => (
                <tr key={s.period.id} className={`border-b border-[var(--border)] ${idx % 2 ? 'bg-[var(--row-alt)]' : ''}`}>
                  <td className="px-3 py-2 font-semibold">{s.period.mes} {s.period.anio}</td>
                  <td className="px-3 py-2">
                    <StatusBadge text={s.period.cerrado ? 'Cerrado' : 'Abierto'} tone={s.period.cerrado ? 'neutral' : 'success'} />
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{s.links}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{s.paidCount}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--danger)]">{formatMoney(s.discounts)}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--success)]">{formatMoney(s.extras)}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold">{formatMoney(s.total)}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{formatMoney(s.paid)}</td>
                  <td className="px-3 py-2 text-right">
                    <Button
                      size="sm"
                      onClick={() => {
                        selectPeriod(s.period.anio, s.period.id);
                        setModule('Sueldos');
                      }}
                    >
                      Abrir mes
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'timeline' && (
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)]">
              <tr className="text-[12px] font-semibold text-[var(--muted)]">
                <th className="px-3 py-2">Periodo</th>
                <th className="px-3 py-2">Trabajador</th>
                <th className="px-3 py-2">Empresa</th>
                <th className="px-3 py-2">Régimen</th>
                <th className="px-3 py-2 text-right">Sueldo</th>
                <th className="px-3 py-2 text-right">Descuento</th>
                <th className="px-3 py-2 text-right">Extra</th>
                <th className="px-3 py-2 text-right">A pagar</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2 text-right">Detalle</th>
              </tr>
            </thead>
            <tbody>
              {allTimelineRows.map((r, idx) => (
                <tr key={r.pay.id} className={`border-b border-[var(--border)] ${idx % 2 ? 'bg-[var(--row-alt)]' : ''}`}>
                  <td className="px-3 py-2 font-mono text-[12px] whitespace-nowrap">{r.periodLabel}</td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => onOpenPersonProfile(r.pay.persona)}
                      className="font-medium text-left hover:text-[var(--primary)] cursor-pointer"
                    >
                      {r.personName}
                    </button>
                  </td>
                  <td className="px-3 py-2"><CompanyLogo company={r.pay.empresa} size="sm" showLabel /></td>
                  <td className="px-3 py-2">{r.pay.regimen}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{formatMoney(r.pay.sueldo)}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--danger)]">{formatMoney(r.pay.descuento)}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--success)]">{formatMoney(r.pay.extra)}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold">
                    {r.pay.monto ? formatMoney(r.pay.monto) : '—'}
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge
                      text={r.pay.estado}
                      tone={(r.pay.estado || '').toUpperCase() === 'PAGADO' ? 'success' : 'warning'}
                    />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Button size="sm" onClick={() => setDetailPay(r.pay)}>
                      Cálculo
                    </Button>
                  </td>
                </tr>
              ))}
              {allTimelineRows.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-[var(--muted)]">
                    No hay registros históricos para los filtros actuales.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {tab === 'calculations' && (
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)]">
              <tr className="text-[12px] font-semibold text-[var(--muted)]">
                <th className="px-3 py-2">Fecha cálculo</th>
                <th className="px-3 py-2">Periodo</th>
                <th className="px-3 py-2">Trabajador</th>
                <th className="px-3 py-2">Empresa / Régimen</th>
                <th className="px-3 py-2 text-right">Faltas (h)</th>
                <th className="px-3 py-2 text-right">Extras (h)</th>
                <th className="px-3 py-2 text-right">Neto calculado</th>
              </tr>
            </thead>
            <tbody>
              {calculationRows.map((row, idx) => (
                <tr key={row.calc.id} className={`border-b border-[var(--border)] ${idx % 2 ? 'bg-[var(--row-alt)]' : ''}`}>
                  <td className="px-3 py-2 font-mono text-[12px] whitespace-nowrap">{row.calc.fecha}</td>
                  <td className="px-3 py-2">{row.periodLabel}</td>
                  <td className="px-3 py-2 font-medium">{row.personName}</td>
                  <td className="px-3 py-2">{row.pay.empresa} · {row.pay.regimen}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{row.parsed?.faltas_h ?? '0'}h</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{row.parsed?.extras_h ?? '0'}h</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold">
                    {row.parsed ? formatMoney(row.parsed.resultado.pago) : '—'}
                  </td>
                </tr>
              ))}
              {calculationRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-[var(--muted)]">
                    Aún no se han guardado cálculos de liquidación.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {tab === 'removals' && (
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)]">
              <tr className="text-[12px] font-semibold text-[var(--muted)]">
                <th className="px-3 py-2">Fecha y hora</th>
                <th className="px-3 py-2">Acción</th>
                <th className="px-3 py-2">Trabajador</th>
                <th className="px-3 py-2">¿Por qué? (Motivo registrado)</th>
                <th className="px-3 py-2">Detalle</th>
              </tr>
            </thead>
            <tbody>
              {removalEvents.map((ev, idx) => (
                <tr key={ev.id} className={`border-b border-[var(--border)] ${idx % 2 ? 'bg-[var(--row-alt)]' : ''}`}>
                  <td className="px-3 py-2 font-mono text-[12px] whitespace-nowrap">{ev.fecha}</td>
                  <td className="px-3 py-2 font-medium">{ev.accion}</td>
                  <td className="px-3 py-2 font-medium">{ev.trabajador}</td>
                  <td className="px-3 py-2">
                    {ev.motivo ? (
                      <span className="inline-block px-2 py-0.5 rounded-[4px] bg-[var(--warning-bg)] text-[var(--warning)] font-medium text-[12px]">
                        {ev.motivo}
                      </span>
                    ) : (
                      <span className="text-[var(--muted)]">Sin motivo explícito</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-[12.5px] text-[var(--muted)]">{ev.detalle}</td>
                </tr>
              ))}
              {removalEvents.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-[var(--muted)]">
                    No hay retiros o bajas de Planilla / RH registrados todavía.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Calculation detail modal */}
      <Modal
        open={Boolean(detailPay)}
        onClose={() => setDetailPay(null)}
        title="Detalle de liquidación histórica"
        maxWidth="max-w-lg"
        footer={<Button onClick={() => setDetailPay(null)}>Cerrar</Button>}
      >
        {detailPay && parsedDetail ? (
          <div className="space-y-2 text-[13px]">
            <div className="grid grid-cols-2 gap-2 bg-[var(--bg)] border border-[var(--border)] rounded-[6px] p-3">
              <div>Sueldo base: <strong className="font-mono">{formatMoney(detailPay.sueldo)}</strong></div>
              <div>Descuento: <strong className="font-mono text-[var(--danger)]">{formatMoney(detailPay.descuento)}</strong></div>
              <div>Adicional: <strong className="font-mono text-[var(--success)]">{formatMoney(detailPay.extra)}</strong></div>
              <div>Neto a pagar: <strong className="font-mono">{formatMoney(detailPay.monto)}</strong></div>
            </div>
            <p className="text-[12px] text-[var(--muted)]">{parsedDetail.aviso}</p>
          </div>
        ) : (
          <p className="text-[13px] text-[var(--muted)]">Este vínculo no tiene cálculo desglosado guardado (importe importado directo).</p>
        )}
      </Modal>
    </div>
  );
}
