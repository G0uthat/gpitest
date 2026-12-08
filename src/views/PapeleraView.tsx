import React, { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useApp } from '../store';
import {
  deleteOrRestoreItem,
  purgeAllTrash,
  purgeItem,
  type TrashTable,
} from '../services';
import { Button, PageHelpButton } from '../components/UI';

interface TrashRow {
  key: string;
  table: TrashTable;
  id: string;
  kind: string;
  description: string;
  period: string;
  deletedAt: string;
}

export function PapeleraView() {
  const {
    db,
    mutate,
    recentTrash,
    setRecentTrash,
    toast,
    alertError,
    requestWorkerAuth,
    recordWorkerLog,
  } = useApp();
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

  const entries = useMemo<TrashRow[]>(() => {
    const dates = new Map<string, string>();
    for (const a of [...db.audit].reverse()) {
      if (a.accion === 'Papelera') dates.set(a.detalle, a.fecha);
    }

    const periodLabel = (pid: number | null) => {
      const q = db.periods.find((p) => p.id === pid);
      return q ? `${q.mes} ${q.anio}` : 'Sin periodo';
    };

    const personLabel = (personaId: string | null | undefined) => {
      const t = db.people.find((p) => p.id === personaId);
      return t ? `${t.apellidos} ${t.nombres}`.trim() : 'Sin persona asociada';
    };

    const out: TrashRow[] = [];

    for (const p of db.periods.filter((x) => x.eliminado)) {
      const key = `periodos:${p.id}`;
      out.push({
        key,
        table: 'periodos',
        id: String(p.id),
        kind: 'Periodo',
        description: `${p.mes} ${p.anio}`,
        period: `${p.mes} ${p.anio}`,
        deletedAt: dates.get(key) || 'No registrada',
      });
    }

    for (const p of db.pays.filter((x) => x.eliminado)) {
      const key = `pagos:${p.id}`;
      out.push({
        key,
        table: 'pagos',
        id: p.id,
        kind: 'Vínculo salarial',
        description: [personLabel(p.persona), p.empresa, p.regimen].filter(Boolean).join(' · '),
        period: periodLabel(p.periodo),
        deletedAt: dates.get(key) || dates.get(p.id) || 'No registrada',
      });
    }

    for (const a of db.attendance.filter((x) => x.eliminado)) {
      const key = `asistencia:${a.id}`;
      const pay = db.pays.find((p) => p.id === a.pago);
      out.push({
        key,
        table: 'asistencia',
        id: a.id,
        kind: 'Asistencia',
        description: `${personLabel(pay?.persona)} · ${a.fecha}`,
        period: periodLabel(pay?.periodo ?? null),
        deletedAt: dates.get(key) || 'No registrada',
      });
    }

    for (const a of db.adjustments.filter((x) => x.eliminado)) {
      const key = `ajustes:${a.id}`;
      const pay = db.pays.find((p) => p.id === a.pago);
      out.push({
        key,
        table: 'ajustes',
        id: a.id,
        kind: 'Ajuste salarial',
        description: `${personLabel(pay?.persona)} · ${a.concepto || 'Ajuste salarial'}`,
        period: periodLabel(pay?.periodo ?? null),
        deletedAt: dates.get(key) || 'No registrada',
      });
    }

    for (const d of db.documents.filter((x) => x.eliminado)) {
      const key = `documentos:${d.id}`;
      const pay = d.pago ? db.pays.find((p) => p.id === d.pago) : undefined;
      out.push({
        key,
        table: 'documentos',
        id: d.id,
        kind: 'Documento',
        description: `${personLabel(pay?.persona)} · ${d.nombre}`,
        period: periodLabel(d.periodo ?? pay?.periodo ?? null),
        deletedAt: dates.get(key) || 'No registrada',
      });
    }

    return out;
  }, [db]);

  const recoverItems = (items: { table: TrashTable; id: string }[]) => {
    const needsAuth = items.some((i) => i.table === 'pagos' || i.table === 'periodos');
    const executeRecover = async () => {
      try {
        mutate((d) => {
          for (const item of items) {
            deleteOrRestoreItem(d, item.table, item.id, true);
          }
        });
        for (const item of items) {
          if (item.table === 'pagos') {
            const pay = db.pays.find((p) => p.id === item.id);
            const per = pay ? db.people.find((x) => x.id === pay.persona) : undefined;
            const fullName = per ? `${per.apellidos} ${per.nombres}`.trim() : item.id;
            await recordWorkerLog({
              accion: 'Recuperar vínculo salarial',
              trabajador: fullName,
              personaId: pay?.persona,
              detalle: pay ? `${pay.empresa} · ${pay.regimen}` : `Pago #${item.id}`,
            });
          }
        }
        setRecentTrash((prev) =>
          prev.filter((x) => !items.some((i) => i.table === x.table && i.id === x.id))
        );
        setSelectedKeys([]);
        toast(`${items.length} elemento(s) recuperados`);
      } catch (err) {
        alertError('No se pudo recuperar', err);
      }
    };

    if (needsAuth) {
      requestWorkerAuth(
        `Recuperar ${items.length} vínculo(s)/periodo(s) de Papelera`,
        executeRecover
      );
    } else {
      void executeRecover();
    }
  };

  const handlePermanentDelete = (row: TrashRow) => {
    requestWorkerAuth(
      `Eliminar definitivamente "${row.description}"`,
      async () => {
        try {
          mutate((d) => {
            purgeItem(d, row.table, row.id);
          });
          if (row.table === 'pagos' || row.table === 'periodos') {
            await recordWorkerLog({
              accion: `Eliminar definitivo (${row.kind})`,
              trabajador: row.description,
              detalle: `Periodo: ${row.period}`,
            });
          }
          setRecentTrash((prev) =>
            prev.filter((x) => !(x.table === row.table && x.id === row.id))
          );
          toast('Registro eliminado definitivamente');
        } catch (err) {
          alertError('No se pudo eliminar', err);
        }
      }
    );
  };

  const handleEmptyTrash = () => {
    if (entries.length === 0) return;
    const totalCount = entries.length;
    requestWorkerAuth(
      `Vaciar definitivamente ${totalCount} elemento(s) de la Papelera`,
      async () => {
        try {
          mutate((d) => {
            purgeAllTrash(d);
          });
          await recordWorkerLog({
            accion: 'Vaciar papelera',
            trabajador: 'Varios',
            detalle: `${totalCount} registro(s) eliminados definitivamente`,
          });
          setRecentTrash([]);
          setSelectedKeys([]);
          toast('Papelera vaciada');
        } catch (err) {
          alertError('Vaciar papelera', err);
        }
      }
    );
  };

  return (
    <div className="flex flex-col h-full min-h-0 gap-3">
      <div data-tour="papelera-header" className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[20px] font-semibold tracking-tight">Papelera</h1>
            <PageHelpButton moduleName="Papelera" />
          </div>
          <p className="text-[12.5px] text-[var(--muted)]">
            Registros retirados de todos los periodos. Puedes recuperarlos o eliminarlos definitivamente.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {recentTrash.length > 0 && (
            <Button kind="primary" onClick={() => recoverItems(recentTrash)}>
              Deshacer último retiro
            </Button>
          )}
          {entries.length > 0 && (
            <Button kind="danger" onClick={handleEmptyTrash}>
              <Trash2 className="w-3.5 h-3.5" />
              <span>Vaciar papelera</span>
            </Button>
          )}
        </div>
      </div>

      <div
        data-tour="papelera-table"
        className="flex-1 min-h-0 bg-[var(--surface)] border border-[var(--border)] rounded-[8px] overflow-auto"
      >
        {entries.length === 0 ? (
          <p className="p-8 text-center text-[var(--muted)]">
            La Papelera está vacía. Los registros retirados aparecerán aquí.
          </p>
        ) : (
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)]">
              <tr>
                <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)]">Tipo</th>
                <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)]">Persona / descripción</th>
                <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)]">Periodo</th>
                <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)]">Fecha de retiro</th>
                <th className="px-3.5 py-2 text-right font-semibold text-[12px] text-[var(--muted)]">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((row, idx) => (
                <tr
                  key={row.key}
                  onClick={() => setSelectedKeys([row.key])}
                  className={`border-b border-[var(--border)] cursor-pointer ${
                    selectedKeys.includes(row.key)
                      ? 'bg-[var(--selected)]'
                      : idx % 2
                        ? 'bg-[var(--row-alt)] hover:bg-[var(--hover)]'
                        : 'hover:bg-[var(--hover)]'
                  }`}
                >
                  <td className="px-3.5 py-2 font-medium">{row.kind}</td>
                  <td className="px-3.5 py-2">{row.description}</td>
                  <td className="px-3.5 py-2">{row.period}</td>
                  <td className="px-3.5 py-2 font-mono text-[12px] text-[var(--muted)]">
                    {row.deletedAt}
                  </td>
                  <td className="px-3.5 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex items-center gap-1.5">
                      <Button
                        size="sm"
                        onClick={() => recoverItems([{ table: row.table, id: row.id }])}
                      >
                        Recuperar
                      </Button>
                      <Button
                        size="sm"
                        kind="danger"
                        onClick={() => handlePermanentDelete(row)}
                        title="Eliminar definitivamente"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Eliminar</span>
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
