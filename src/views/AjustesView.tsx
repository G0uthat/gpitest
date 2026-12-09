import { MonthlyWorkerSelect } from '../components/WorkerLinkSelect';
import React, { useMemo, useState } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import type { AdjustmentKind } from '../types';
import { MONTHS } from '../types';
import { useApp } from '../store';
import { addAdjustment, deleteOrRestoreItem } from '../services';
import { dec, formatMoney, moneyStr } from '../motor';
import { exportTablePdf, exportTableXlsx } from '../excel';
import { Button, Modal, PageHelpButton } from '../components/UI';

const ADJUSTMENT_KINDS: AdjustmentKind[] = [
  'Adelanto',
  'Descuento fijo',
  'Ingreso fijo',
  'Horas faltantes',
  'Horas extra',
  'Días faltantes',
];

export function AjustesView() {
  const { db, mutate, pid, company, confirm, toast, alertError } = useApp();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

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

  const rows = useMemo(() => {
    const allowed = new Set(links.map((l) => l.pay.id));
    return db.adjustments
      .filter((a) => !a.eliminado && allowed.has(a.pago))
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
  }, [db.adjustments, links]);

  const [form, setForm] = useState({
    payId: '',
    fecha: '',
    tipo: 'Descuento fijo' as AdjustmentKind,
    concepto: '',
    cantidad: '',
    tarifa: '',
    factor: '1',
    nota: '',
  });

  const openModal = (preset?: { kind: AdjustmentKind; concept: string }) => {
    if (!opened || !period) {
      alertError('Ajustes', 'Selecciona un periodo abierto.');
      return;
    }
    const mIdx = MONTHS.indexOf(period.mes as (typeof MONTHS)[number]) + 1;
    setForm({
      payId: links[0]?.pay.id || '',
      fecha: `${period.anio}-${String(mIdx).padStart(2, '0')}-01`,
      tipo: preset?.kind || 'Descuento fijo',
      concepto: preset?.concept || '',
      cantidad: '',
      tarifa: '',
      factor: '1',
      nota: '',
    });
    setModalOpen(true);
  };

  const estimatedImpact = useMemo(() => {
    if (!form.cantidad || Number.isNaN(Number(form.cantidad))) return null;
    const q = dec(form.cantidad);
    const f = dec(form.factor || '1');
    if (form.tipo === 'Adelanto' || form.tipo === 'Descuento fijo' || form.tipo === 'Ingreso fijo') {
      return moneyStr(q);
    }
    const link = links.find((l) => l.pay.id === form.payId);
    const baseSalary = link ? dec(link.pay.sueldo) : 0;
    const rate =
      form.tarifa !== ''
        ? dec(form.tarifa)
        : form.tipo === 'Días faltantes'
          ? baseSalary / 30
          : baseSalary / 30 / 8;
    return moneyStr(q * rate * f);
  }, [form, links]);

  const qtyUnitLabel =
    form.tipo === 'Adelanto' || form.tipo === 'Descuento fijo' || form.tipo === 'Ingreso fijo'
      ? 'Importe (S/) *'
      : form.tipo === 'Días faltantes'
        ? 'Cantidad de días *'
        : 'Cantidad de horas *';

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (!form.cantidad) throw new Error('Cantidad requerida');
      mutate((d) => {
        addAdjustment(d, {
          payId: form.payId,
          date: form.fecha,
          kind: form.tipo,
          concept: form.concepto,
          qty: form.cantidad,
          rate: form.tarifa,
          factor: form.factor,
          note: form.nota,
        });
      });
      setModalOpen(false);
      toast('Ajuste guardado');
    } catch (err) {
      alertError('Ajustes', err);
    }
  };

  const handleTrash = (id: string) => {
    confirm({
      title: 'Papelera',
      message: '¿Retirar el ajuste seleccionado? Podrás recuperarlo desde Papelera.',
      danger: true,
      onConfirm: () => {
        try {
          mutate((d) => {
            deleteOrRestoreItem(d, 'ajustes', id, false);
          });
          setSelectedId(null);
          toast('Enviado a Papelera');
        } catch (err) {
          alertError('Papelera', err);
        }
      },
    });
  };

  const handleExport = (kind: 'xlsx' | 'pdf') => {
    const headers = ['Persona', 'Fecha', 'Tipo', 'Concepto', 'Cantidad', 'Tarifa', 'Factor', 'Nota'];
    const data = rows.map((r) => {
      const link = links.find((l) => l.pay.id === r.pago);
      const name = link?.person ? `${link.person.apellidos} ${link.person.nombres}` : '';
      return [name, r.fecha, r.tipo, r.concepto, r.cantidad, r.tarifa, r.factor, r.nota];
    });
    if (kind === 'xlsx') exportTableXlsx('Descuentos_y_extras', headers, data);
    else exportTablePdf('Descuentos y horas extras', `${period?.mes || ''} ${period?.anio || ''}`, headers, data, 'Descuentos_y_extras');
    toast('Exportación generada');
  };

  return (
    <div className="flex flex-col h-full min-h-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[20px] font-semibold tracking-tight">Descuentos y horas extras</h1>
            <PageHelpButton moduleName="Descuentos y horas extras" />
          </div>
          <p className="text-[12.5px] text-[var(--muted)]">
            Registra adelantos, faltas, horas extra o ingresos adicionales con vista previa estimada.
          </p>
        </div>

        <div data-tour="ajustes-actions" className="flex flex-wrap items-center gap-2">
          <Button
            disabled={!opened}
            onClick={() => openModal({ kind: 'Horas faltantes', concept: 'Falta' })}
          >
            + Falta
          </Button>
          <Button
            disabled={!opened}
            onClick={() => openModal({ kind: 'Horas extra', concept: 'Hora extra' })}
          >
            + Hora extra
          </Button>
          <Button
            disabled={!opened}
            onClick={() => openModal({ kind: 'Adelanto', concept: 'Adelanto' })}
          >
            + Adelanto
          </Button>
          <Button kind="primary" disabled={!opened} onClick={() => openModal()}>
            <Plus className="w-3.5 h-3.5" />
            <span>Nuevo ajuste</span>
          </Button>
          <Button onClick={() => handleExport('xlsx')}>
            <Download className="w-3.5 h-3.5" />
            <span>XLSX</span>
          </Button>
          <Button onClick={() => handleExport('pdf')}>PDF</Button>
        </div>
      </div>

      <div
        data-tour="ajustes-table"
        className="flex-1 min-h-0 bg-[var(--surface)] border border-[var(--border)] rounded-[8px] overflow-auto"
      >
        {rows.length === 0 ? (
          <div className="p-8 text-center text-[var(--muted)] text-[13px]">
            No hay ajustes registrados en este periodo.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)]">
              <tr>
                {['Persona', 'Fecha', 'Tipo', 'Concepto', 'Cantidad', 'Tarifa', 'Factor', 'Nota', ''].map(
                  (h) => (
                    <th key={h} className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)]">
                      {h}
                    </th>
                  )
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => {
                const link = links.find((l) => l.pay.id === r.pago);
                const name = link?.person ? `${link.person.apellidos} ${link.person.nombres}` : '';
                return (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedId(r.id)}
                    className={`border-b border-[var(--border)] cursor-pointer ${
                      selectedId === r.id
                        ? 'bg-[var(--selected)]'
                        : idx % 2
                          ? 'bg-[var(--row-alt)] hover:bg-[var(--hover)]'
                          : 'hover:bg-[var(--hover)]'
                    }`}
                  >
                    <td className="px-3.5 py-2 font-medium">{name}</td>
                    <td className="px-3.5 py-2 font-mono text-[12px]">{r.fecha}</td>
                    <td className="px-3.5 py-2">{r.tipo}</td>
                    <td className="px-3.5 py-2">{r.concepto}</td>
                    <td className="px-3.5 py-2 font-mono tabular-nums">{r.cantidad}</td>
                    <td className="px-3.5 py-2 font-mono tabular-nums text-[var(--muted)]">
                      {r.tarifa || 'Según regla'}
                    </td>
                    <td className="px-3.5 py-2 font-mono tabular-nums">{r.factor}</td>
                    <td className="px-3.5 py-2 text-[var(--muted)]">{r.nota}</td>
                    <td className="px-3.5 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                      {opened && (
                        <Button size="sm" kind="ghost" onClick={() => handleTrash(r.id)} title="Retirar">
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Ajuste salarial"
        subtitle="Descuento fijo, Ingreso fijo, Horas faltantes, Horas extra o Días faltantes."
        maxWidth="max-w-lg"
        footer={
          <>
            <Button onClick={() => setModalOpen(false)}>Cancelar</Button>
            <Button kind="primary" onClick={handleSave}>
              Guardar ajuste
            </Button>
          </>
        }
      >
        <form onSubmit={handleSave} className="space-y-3 text-[13px]">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="block text-[12px] text-[var(--muted)] mb-1">
                Trabajador / vínculo
              </label>
              <MonthlyWorkerSelect
                value={form.payId}
                onValue={(id) => setForm(old=>({...old,payId:id}))}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
              >
                <option value="">Seleccionar trabajador...</option>
                {links.map(({ pay, person }) => (
                  <option key={pay.id} value={pay.id}>
                    {person?.apellidos} {person?.nombres} · {pay.empresa} · {pay.regimen}
                  </option>
                ))}
              </MonthlyWorkerSelect>
            </div>
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">Fecha</label>
              <input
                type="date"
                value={form.fecha}
                onChange={(e) => setForm({ ...form, fecha: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">Tipo</label>
              <select
                value={form.tipo}
                onChange={(e) => setForm({ ...form, tipo: e.target.value as AdjustmentKind })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
              >
                {ADJUSTMENT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-[12px] text-[var(--muted)] mb-1">Concepto *</label>
              <input
                type="text"
                value={form.concepto}
                onChange={(e) => setForm({ ...form, concepto: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
                required
              />
            </div>
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">
                {qtyUnitLabel}
              </label>
              <input
                type="number"
                step="any"
                value={form.cantidad}
                onChange={(e) => setForm({ ...form, cantidad: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
                required
              />
            </div>
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">
                Tarifa (vacía = regla)
              </label>
              <input
                type="number"
                step="any"
                value={form.tarifa}
                onChange={(e) => setForm({ ...form, tarifa: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
              />
            </div>
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">Factor</label>
              <input
                type="number"
                step="any"
                value={form.factor}
                onChange={(e) => setForm({ ...form, factor: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
              />
            </div>
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">Nota</label>
              <input
                type="text"
                value={form.nota}
                onChange={(e) => setForm({ ...form, nota: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
              />
            </div>
          </div>

          {estimatedImpact !== null && (
            <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[6px] px-3 py-2 flex items-center justify-between text-[12.5px]">
              <span className="text-[var(--muted)]">Impacto estimado (base 30d / 8h):</span>
              <span className="font-mono font-semibold tabular-nums">
                {formatMoney(estimatedImpact)}
              </span>
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
}
