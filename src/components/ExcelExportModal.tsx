import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { useApp } from '../store';
import {
  exportFlatWorkbook,
  exportTemplateV3,
  type FlatSheetName,
} from '../excel';
import { Button, Modal } from './UI';

const ALL_FLAT_SHEETS: { key: FlatSheetName; label: string; desc: string }[] = [
  { key: 'Leeme', label: 'Leeme', desc: 'Metadatos del periodo, empresa y reglas del formato.' },
  {
    key: 'Personal',
    label: 'Personal',
    desc: '1 fila por trabajador: DNI 8 dígitos texto, Banco/Cuenta/CCI separados y Observación.',
  },
  {
    key: 'Asistencia_Marcas',
    label: 'Asistencia_Marcas',
    desc: 'Marcas M1..M4 por día con horas brutas/netas, nocturnos y confirmación.',
  },
  {
    key: 'Asistencia_Resumen',
    label: 'Asistencia_Resumen',
    desc: 'Totales mensuales por trabajador (H h MM min y decimal).',
  },
];

export function ExcelExportModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { db, pid, company, toast, alertError } = useApp();
  const activePeriods = useMemo(
    () =>
      db.periods
        .filter((p) => !p.eliminado)
        .sort((a, b) => b.anio - a.anio || b.id - a.id),
    [db.periods]
  );

  const [selectedPid, setSelectedPid] = useState<number>(pid || 0);
  const [selectedCompany, setSelectedCompany] = useState<string>(company || 'Todas');
  const [sheets, setSheets] = useState<FlatSheetName[]>([
    'Leeme',
    'Personal',
    'Asistencia_Marcas',
    'Asistencia_Resumen',
  ]);
  const [format, setFormat] = useState<'xlsx' | 'csv'>('xlsx');
  const [refrigerioMin, setRefrigerioMin] = useState<string>('60');
  const [umbralHoras, setUmbralHoras] = useState<string>('6');
  const [corteMadrugada, setCorteMadrugada] = useState<string>('06:00');

  useEffect(() => {
    if (!open) return;
    setSelectedPid(pid || activePeriods[0]?.id || 0);
    setSelectedCompany(company || 'Todas');
    setFormat('xlsx');
  }, [open, pid, company, activePeriods]);

  const parseCutoffMin = (hhmm: string): number => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
    if (!m) return 360;
    return Math.min(720, Math.max(0, Number(m[1]) * 60 + Number(m[2])));
  };

  const previewCount = useMemo(() => {
    if (!selectedPid) return { pays: 0, attendance: 0 };
    const matchingPays = db.pays.filter(
      (p) =>
        p.periodo === selectedPid &&
        !p.eliminado &&
        (selectedCompany === 'Todas' ||
          p.empresa.toUpperCase() === selectedCompany.toUpperCase())
    );
    const paySet = new Set(matchingPays.map((p) => p.id));
    const attCount = db.attendance.filter(
      (a) => !a.eliminado && paySet.has(a.pago)
    ).length;
    return { pays: matchingPays.length, attendance: attCount };
  }, [db.pays, db.attendance, selectedPid, selectedCompany]);

  const toggleSheet = (key: FlatSheetName) => {
    setSheets((prev) =>
      prev.includes(key)
        ? prev.length > 1
          ? prev.filter((s) => s !== key)
          : prev
        : ALL_FLAT_SHEETS.map((x) => x.key).filter((k) => prev.includes(k) || k === key)
    );
  };

  const handleExport = () => {
    try {
      if (!selectedPid) throw new Error('Selecciona un periodo para exportar.');
      const count = exportFlatWorkbook(db, selectedPid, {
        company: selectedCompany,
        sheets,
        format,
        refrigerioMin: Math.max(0, Number(refrigerioMin) || 0),
        umbralJornadaMin: Math.max(0, Math.round((Number(umbralHoras) || 6) * 60)),
        corteMadrugadaMin: parseCutoffMin(corteMadrugada),
      });
      toast(
        format === 'xlsx'
          ? `Excel plano exportado (${count} hoja(s))`
          : `CSV UTF-8 exportado (${count} archivo(s))`
      );
      onClose();
    } catch (err) {
      alertError('Exportación', err);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Exportar datos planos"
      subtitle="Formato limpio (1 fila = 1 registro, sin celdas combinadas) listo para Excel y re-importación."
      maxWidth="max-w-lg"
      footer={
        <>
          <Button
            size="sm"
            disabled={!selectedPid}
            onClick={() => {
              try {
                if (selectedPid) {
                  exportTemplateV3(db, selectedPid);
                  toast('Plantilla V3 exportada');
                }
              } catch (err) {
                alertError('Plantilla V3', err);
              }
            }}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Plantilla V3</span>
          </Button>
          <div className="flex items-center gap-2">
            <Button onClick={onClose}>Cancelar</Button>
            <Button
              kind="primary"
              disabled={!selectedPid || sheets.length === 0}
              onClick={handleExport}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar {format === 'xlsx' ? '.xlsx' : '.csv'}</span>
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-3.5 text-[13px]">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">Mes / Periodo</label>
            <select
              value={selectedPid}
              onChange={(e) => setSelectedPid(Number(e.target.value))}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
            >
              {activePeriods.length === 0 && <option value={0}>Sin periodos</option>}
              {activePeriods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.mes} {p.anio} {p.cerrado ? '(Cerrado)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">Empresa</label>
            <select
              value={selectedCompany}
              onChange={(e) => setSelectedCompany(e.target.value)}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
            >
              <option value="Todas">Todas (GPI y ERCON)</option>
              <option value="GPI">GPI</option>
              <option value="ERCON">ERCON</option>
            </select>
          </div>
        </div>

        <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[6px] px-3 py-2 text-[12px] text-[var(--muted)] flex items-center justify-between">
          <span>Registros en alcance:</span>
          <span className="font-mono tabular-nums font-semibold text-[var(--text)]">
            {previewCount.pays} trabajador(es) · {previewCount.attendance} marca(s)
          </span>
        </div>

        <div>
          <div className="text-[12px] font-medium text-[var(--muted)] mb-1.5">Hojas a incluir</div>
          <div className="space-y-1.5 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[6px] p-2.5">
            {ALL_FLAT_SHEETS.map((item) => (
              <label key={item.key} className="flex items-start gap-2 cursor-pointer py-0.5">
                <input
                  type="checkbox"
                  checked={sheets.includes(item.key)}
                  onChange={() => toggleSheet(item.key)}
                  className="mt-0.5 accent-[var(--primary)]"
                />
                <div>
                  <div className="font-medium text-[12.5px] font-mono">{item.label}</div>
                  <div className="text-[11.5px] text-[var(--muted)]">{item.desc}</div>
                </div>
              </label>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label className="block text-[11.5px] text-[var(--muted)] mb-1">Refrigerio (min)</label>
            <input
              type="number"
              min={0}
              max={180}
              value={refrigerioMin}
              onChange={(e) => setRefrigerioMin(e.target.value)}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1 font-mono"
            />
          </div>
          <div>
            <label className="block text-[11.5px] text-[var(--muted)] mb-1">Descontar ≥ (h)</label>
            <input
              type="number"
              min={0}
              max={12}
              value={umbralHoras}
              onChange={(e) => setUmbralHoras(e.target.value)}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1 font-mono"
            />
          </div>
          <div>
            <label className="block text-[11.5px] text-[var(--muted)] mb-1">Corte madrugada</label>
            <input
              type="text"
              value={corteMadrugada}
              onChange={(e) => setCorteMadrugada(e.target.value)}
              placeholder="06:00"
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1 font-mono"
            />
          </div>
        </div>

        <div>
          <div className="text-[12px] font-medium text-[var(--muted)] mb-1.5">Formato de salida</div>
          <div className="grid grid-cols-2 gap-2">
            <label
              className={`flex items-center gap-2 border rounded-[6px] px-3 py-2 cursor-pointer ${
                format === 'xlsx'
                  ? 'border-[var(--primary)] bg-[var(--primary-soft)]'
                  : 'border-[var(--border)] bg-[var(--surface)]'
              }`}
            >
              <input
                type="radio"
                name="flatExportFormat"
                checked={format === 'xlsx'}
                onChange={() => setFormat('xlsx')}
                className="accent-[var(--primary)]"
              />
              <div>
                <div className="font-medium text-[12.5px]">Excel (.xlsx)</div>
                <div className="text-[11px] text-[var(--muted)]">Todas las hojas, fila 1 fija</div>
              </div>
            </label>
            <label
              className={`flex items-center gap-2 border rounded-[6px] px-3 py-2 cursor-pointer ${
                format === 'csv'
                  ? 'border-[var(--primary)] bg-[var(--primary-soft)]'
                  : 'border-[var(--border)] bg-[var(--surface)]'
              }`}
            >
              <input
                type="radio"
                name="flatExportFormat"
                checked={format === 'csv'}
                onChange={() => setFormat('csv')}
                className="accent-[var(--primary)]"
              />
              <div>
                <div className="font-medium text-[12.5px]">CSV UTF-8 (BOM)</div>
                <div className="text-[11px] text-[var(--muted)]">Un CSV por hoja seleccionada</div>
              </div>
            </label>
          </div>
        </div>
      </div>
    </Modal>
  );
}
