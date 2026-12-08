import React, { useEffect, useState } from 'react';
import { MONTHS } from '../types';
import { useApp } from '../store';
import { addAudit, copyPeriod, syncRecurringRegimesToPeriod } from '../services';
import { Button, Modal } from './UI';

export function PeriodWizardModal() {
  const {
    db,
    mutate,
    year,
    pid,
    selectPeriod,
    newMonthModalOpen,
    setNewMonthModalOpen,
    toast,
    alertError,
  } = useApp();

  const [formYear, setFormYear] = useState(String(year));
  const [formMonth, setFormMonth] = useState<string>('Diciembre');
  const [copyFromCurrent, setCopyFromCurrent] = useState<boolean>(Boolean(pid));
  const [onlyActive, setOnlyActive] = useState<boolean>(true);

  const activePeriods = db.periods.filter((p) => !p.eliminado);
  const currentPeriod = activePeriods.find((p) => p.id === pid);

  useEffect(() => {
    if (!newMonthModalOpen) return;
    setFormYear(String(year));
    const usedInYear = new Set(
      db.periods.filter((p) => !p.eliminado && p.anio === year).map((p) => p.mes)
    );
    const nextAvailable = MONTHS.find((m) => !usedInYear.has(m)) || 'Diciembre';
    setFormMonth(nextAvailable);
    setCopyFromCurrent(Boolean(pid));
  }, [newMonthModalOpen, year, pid, db.periods]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const y = Number(formYear);
      const m = formMonth.trim();
      if (!Number.isInteger(y) || y < 1 || y > 9999 || !MONTHS.includes(m as (typeof MONTHS)[number])) {
        throw new Error('Introduce un año válido y selecciona un mes completo.');
      }
      if (activePeriods.some((p) => p.anio === y && p.mes === m)) {
        throw new Error(`El periodo ${m} ${y} ya existe.`);
      }
      let newId = 1;
      let copiedCount = 0;
      let recurringCount = 0;
      mutate((d) => {
        newId = d.periods.reduce((max, p) => Math.max(max, p.id), 0) + 1;
        d.periods.push({ id: newId, anio: y, mes: m, cerrado: 0, eliminado: 0 });
        if (!d.years.includes(y)) d.years.push(y);
        if (copyFromCurrent && pid) {
          copiedCount = copyPeriod(d, pid, newId, onlyActive);
        }
        recurringCount = syncRecurringRegimesToPeriod(d, newId);
        addAudit(d, 'Crear periodo', `${m} ${y} (#${newId})`);
      });
      selectPeriod(y, newId);
      setNewMonthModalOpen(false);
      const totalAdded = copiedCount + recurringCount;
      toast(
        totalAdded > 0
          ? `Mes ${m} ${y} creado (${totalAdded} vínculo(s) cargados)`
          : `Mes ${m} ${y} creado`
      );
    } catch (err) {
      alertError('Crear periodo', err);
    }
  };

  return (
    <Modal
      open={newMonthModalOpen}
      onClose={() => setNewMonthModalOpen(false)}
      title="Crear mes"
      subtitle="Crea una carpeta mensual vacía o copia los vínculos del periodo actual."
      maxWidth="max-w-md"
      footer={
        <>
          <Button onClick={() => setNewMonthModalOpen(false)}>Cancelar</Button>
          <Button kind="primary" onClick={handleSubmit}>
            Crear mes
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-[13px]">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[12px] font-medium text-[var(--muted)] mb-1">Año</label>
            <input
              type="number"
              value={formYear}
              onChange={(e) => setFormYear(e.target.value)}
              min={1900}
              max={9999}
              className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-[6px] px-3 py-2 font-mono tabular-nums focus:outline-none focus:border-[var(--primary)]"
              required
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[var(--muted)] mb-1">Mes</label>
            <select
              value={formMonth}
              onChange={(e) => setFormMonth(e.target.value)}
              className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-[6px] px-3 py-2 focus:outline-none focus:border-[var(--primary)]"
            >
              {MONTHS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        {currentPeriod && (
          <div className="p-3.5 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[8px] space-y-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={copyFromCurrent}
                onChange={(e) => setCopyFromCurrent(e.target.checked)}
                className="accent-[var(--primary)]"
              />
              <span>
                Copiar vínculos y condiciones de{' '}
                <strong className="font-semibold">
                  {currentPeriod.mes} {currentPeriod.anio}
                </strong>
              </span>
            </label>
            {copyFromCurrent && (
              <label className="flex items-center gap-2 pl-5 text-[12.5px] text-[var(--muted)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyActive}
                  onChange={(e) => setOnlyActive(e.target.checked)}
                  className="accent-[var(--primary)]"
                />
                <span>Copiar solo vínculos activos (excluir cesados/baja)</span>
              </label>
            )}
            <p className="text-[11.5px] text-[var(--muted)] leading-relaxed">
              Al copiar no pasan asistencias, documentos, ajustes ni pagos confirmados.
            </p>
          </div>
        )}
      </form>
    </Modal>
  );
}
