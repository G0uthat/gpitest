import React, { useMemo, useRef, useState } from 'react';
import { Download, Eye, EyeOff, History, Lock, RefreshCw, Shield, Trash2, Upload } from 'lucide-react';
import { MONTHS, type AppDatabase } from '../types';
import { useApp } from '../store';
import {
  addAudit,
  AUTO_BACKUP_KEY,
  deleteOrRestoreItem,
  deleteYearFolder,
  purgeItem,
} from '../services';
import { hashPassword, verifyPassword } from '../security';
import { validateDatabase } from '../databaseValidation';
import { AISettings } from '../components/AISettings';
import { UpdateSettings } from '../components/UpdateSettings';
import { Button, Modal, PageHelpButton } from '../components/UI';

export function ConfiguracionView() {
  const {
    db,
    mutate,
    replaceDb,
    year,
    pid,
    selectPeriod,
    setRecentTrash,
    setUnlocked,
    confirm,
    toast,
    alertError,
  } = useApp();

  const restoreFileRef = useRef<HTMLInputElement>(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameYear, setRenameYear] = useState('2026');
  const [renameMonth, setRenameMonth] = useState('Noviembre');
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [pwForm, setPwForm] = useState({ oldPw: '', newPw: '', confirmPw: '' });
  const [showPwModal, setShowPwModal] = useState(false);
  const [deleteYearOpen, setDeleteYearOpen] = useState(false);
  const [yearToDelete, setYearToDelete] = useState<number>(year);

  const period = db.periods.find((p) => p.id === pid && !p.eliminado) || null;
  const availableYears = useMemo(
    () =>
      Array.from(
        new Set([
          ...db.years,
          ...db.periods.filter((p) => !p.eliminado).map((p) => p.anio),
        ])
      ).sort((a, b) => a - b),
    [db.years, db.periods]
  );

  const handleTogglePeriod = () => {
    if (!period) return;
    confirm({
      title: 'Periodo',
      message: `¿${period.cerrado ? 'Reabrir' : 'Cerrar'} el periodo ${period.mes} ${period.anio}?`,
      onConfirm: () => {
        mutate((d) => {
          const p = d.periods.find((x) => x.id === period.id);
          if (p) {
            p.cerrado = p.cerrado ? 0 : 1;
            addAudit(d, 'Cambio de cierre', String(p.id));
          }
        });
        toast(period.cerrado ? 'Periodo reabierto' : 'Periodo cerrado');
      },
    });
  };

  const switchToFallbackPeriod = (removedPeriodId: number | null, removedYear?: number) => {
    const active = db.periods
      .filter((p) => !p.eliminado && p.id !== removedPeriodId && (removedYear === undefined || p.anio !== removedYear))
      .sort(
        (a, b) =>
          a.anio - b.anio ||
          MONTHS.indexOf(a.mes as (typeof MONTHS)[number]) -
            MONTHS.indexOf(b.mes as (typeof MONTHS)[number])
      );
    const next = active[active.length - 1] || null;
    if (next) {
      selectPeriod(next.anio, next.id);
    } else {
      const remYears = availableYears.filter((y) => y !== removedYear);
      selectPeriod(remYears[remYears.length - 1] ?? new Date().getFullYear(), null);
    }
  };

  const handleArchivePeriod = () => {
    if (!period || period.cerrado) {
      alertError('Periodo', 'Selecciona un periodo abierto.');
      return;
    }
    const n = db.pays.filter((p) => p.periodo === period.id && !p.eliminado).length;
    const docs = db.documents.filter((d) => d.periodo === period.id && !d.eliminado).length;
    confirm({
      title: 'Papelera',
      message: `¿Archivar ${period.mes} ${period.anio} con ${n} vínculos y ${docs} documentos?`,
      danger: true,
      onConfirm: () => {
        try {
          mutate((d) => {
            deleteOrRestoreItem(d, 'periodos', String(period.id), false);
          });
          setRecentTrash([{ table: 'periodos', id: String(period.id) }]);
          switchToFallbackPeriod(period.id);
          toast('Periodo archivado a Papelera');
        } catch (err) {
          alertError('Archivar periodo', err);
        }
      },
    });
  };

  const handleDeleteMonthPermanent = () => {
    if (!period || period.cerrado) {
      alertError('Eliminar mes', 'Selecciona un periodo abierto.');
      return;
    }
    const n = db.pays.filter((p) => p.periodo === period.id).length;
    confirm({
      title: 'Eliminar mes definitivamente',
      message: `¿Eliminar ${period.mes} ${period.anio} (${n} vínculos y todos sus registros)? Esta acción no se puede deshacer.`,
      danger: true,
      onConfirm: () => {
        try {
          mutate((d) => {
            purgeItem(d, 'periodos', String(period.id));
          });
          switchToFallbackPeriod(period.id);
          toast(`Mes ${period.mes} ${period.anio} eliminado`);
        } catch (err) {
          alertError('Eliminar mes', err);
        }
      },
    });
  };

  const handleConfirmDeleteYear = () => {
    const targetY = Number(yearToDelete);
    if (!Number.isInteger(targetY)) return;
    const closedCount = db.periods.filter((p) => !p.eliminado && p.anio === targetY && p.cerrado).length;
    if (closedCount > 0) {
      alertError(
        'Eliminar año',
        `El año ${targetY} tiene ${closedCount} mes(es) cerrado(s). Reábrelos primero.`
      );
      return;
    }
    const monthCount = db.periods.filter((p) => !p.eliminado && p.anio === targetY).length;
    setDeleteYearOpen(false);
    confirm({
      title: `Eliminar año ${targetY}`,
      message:
        monthCount > 0
          ? `¿Eliminar el año ${targetY} junto con ${monthCount} mes(es) y todos sus registros? Esta acción no se puede deshacer.`
          : `¿Eliminar el año ${targetY}?`,
      danger: true,
      onConfirm: () => {
        try {
          mutate((d) => {
            deleteYearFolder(d, targetY);
          });
          if (year === targetY || period?.anio === targetY) {
            switchToFallbackPeriod(null, targetY);
          }
          toast(`Año ${targetY} eliminado`);
        } catch (err) {
          alertError('Eliminar año', err);
        }
      },
    });
  };

  const handleOpenRename = () => {
    if (!period || period.cerrado) {
      alertError('Periodo', 'Selecciona un periodo abierto.');
      return;
    }
    if (db.pays.some((p) => p.periodo === period.id)) {
      alertError(
        'Periodo',
        'Solo se puede renombrar un periodo vacío; evita alterar fechas históricas.'
      );
      return;
    }
    setRenameYear(String(period.anio));
    setRenameMonth(period.mes);
    setRenameOpen(true);
  };

  const handleRenameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!period) return;
    const y = Number(renameYear);
    if (!Number.isInteger(y) || y < 1 || y > 9999 || !MONTHS.includes(renameMonth as (typeof MONTHS)[number])) {
      alertError('Periodo', 'Fecha no válida');
      return;
    }
    mutate((d) => {
      const p = d.periods.find((x) => x.id === period.id);
      if (p) {
        p.anio = y;
        p.mes = renameMonth;
        addAudit(d, 'Renombrar periodo', String(p.id));
      }
    });
    setRenameOpen(false);
    toast('Periodo renombrado');
  };

  const handleBackupJson = () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `respaldo_gpi_ercon_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast('Descarga de JSON solicitada (sin cifrar; no incluye la bóveda)', 'warning');
  };

  const handleRestoreFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = validateDatabase(JSON.parse(text));
      if (!parsed || !Array.isArray(parsed.periods) || !Array.isArray(parsed.pays)) {
        throw new Error('Archivo de respaldo inválido');
      }
      confirm({
        title: 'Restaurar respaldo',
        message: `¿Reemplazar los datos actuales con este respaldo? Contiene ${parsed.people.length} trabajadores, ${parsed.periods.length} periodos, ${parsed.pays.length} vínculos y ${parsed.documents.length} documentos administrativos. Los archivos externos de la bóveda no están incluidos en JSON.`,
        onConfirm: () => {
          replaceDb({...parsed,settings:{...parsed.settings,passwordHash:db.settings.passwordHash,passwordPromptCompleted:true}});
          toast('Respaldo restaurado correctamente');
        },
      });
    } catch (err) {
      alertError('Restaurar', err);
    }
  };

  const latestAutoBackup = useMemo(() => {
    try {
      const raw = localStorage.getItem(AUTO_BACKUP_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as {
        savedAt: string;
        label: string;
        fileName: string;
        db: AppDatabase;
      };
      if (!parsed?.db || !Array.isArray(parsed.db.periods)) return null;
      return parsed;
    } catch {
      return null;
    }
  }, [db]);

  const handleRestoreAutoBackup = () => {
    if (!latestAutoBackup) return;
    const when = latestAutoBackup.savedAt.slice(0, 16).replace('T', ' ');
    confirm({
      title: 'Restaurar último respaldo automático',
      message: `¿Restaurar la copia guardada antes de reemplazar ${latestAutoBackup.label} (${when})?`,
      onConfirm: () => {
        replaceDb({...latestAutoBackup.db,settings:{...latestAutoBackup.db.settings,passwordHash:db.settings.passwordHash,passwordPromptCompleted:true}});
        toast('Respaldo automático restaurado');
      },
    });
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (db.settings.passwordHash) {
        const valid = await verifyPassword(pwForm.oldPw, db.settings.passwordHash);
        if (!valid) throw new Error('Contraseña actual incorrecta');
      }
      if (pwForm.newPw.length < 8) {
        throw new Error('Usa al menos 8 caracteres para el bloqueo de sesión');
      }
      if (pwForm.newPw !== pwForm.confirmPw) {
        throw new Error('Las contraseñas no coinciden');
      }
      const hashed = await hashPassword(pwForm.newPw);
      mutate((d) => {
        d.settings.passwordHash = hashed;
        d.settings.passwordPromptCompleted = true;
        addAudit(d, 'Contraseña actualizada', 'Bloqueo local configurado');
      });
      setPasswordModalOpen(false);
      setPwForm({ oldPw: '', newPw: '', confirmPw: '' });
      toast('Contraseña local guardada');
    } catch (err) {
      alertError('Contraseña', err);
    }
  };


  return (
    <div data-tour="config-panel" className="space-y-5 pb-8 max-w-4xl">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-[20px] font-semibold tracking-tight">Configuración</h1>
          <PageHelpButton moduleName="Configuración" />
        </div>
        <p className="text-[12.5px] text-[var(--muted)]">
          Apariencia, administración del periodo y respaldos locales.
        </p>
      </div>

      {/* Apariencia */}
      <div
        data-tour="config-appearance"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] p-4 space-y-3"
      >
        <div className="font-semibold text-[14px]">Apariencia</div>
        <div className="grid grid-cols-2 gap-2 max-w-xs bg-[var(--surface-subtle)] p-1 rounded-[6px]">
          {(
            [
              ['Claro', 'light'],
              ['Oscuro', 'dark'],
            ] as const
          ).map(([label, mode]) => (
            <button
              key={mode}
              type="button"
              onClick={() =>
                mutate((d) => {
                  d.settings.theme = mode;
                })
              }
              className={`py-1.5 text-[13px] font-medium rounded-[5px] cursor-pointer transition-colors ${
                db.settings.theme === mode
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs font-semibold'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="block text-[13px]">Tema corporativo
          <select value={db.settings.corporateTheme || 'unified'} onChange={e=>mutate(d=>{d.settings.corporateTheme=e.target.value as typeof d.settings.corporateTheme;})} className="block mt-1 bg-[var(--bg)] border border-[var(--border)] rounded p-2">
            <option value="unified">Corporativo Unificado</option><option value="gpi">GPI Corporativo</option><option value="ercon">ERCON Industrial</option><option value="gps">GPS Predial</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={!!db.settings.reduceMotion} onChange={e=>mutate(d=>{d.settings.reduceMotion=e.target.checked;})}/> Reducir animaciones</label>
        <label className="block text-[13px]">Bloqueo por inactividad
          <select value={db.settings.idleMinutes ?? 15} onChange={e=>mutate(d=>{d.settings.idleMinutes=Number(e.target.value);})} className="block mt-1 bg-[var(--bg)] border border-[var(--border)] rounded p-2"><option value={5}>5 minutos</option><option value={15}>15 minutos</option><option value={30}>30 minutos</option><option value={0}>Desactivado</option></select>
        </label>
        <label className="flex items-center gap-2 cursor-pointer text-[13px] pt-1">
          <input
            type="checkbox"
            checked={db.settings.hoverHelp}
            onChange={(e) =>
              mutate((d) => {
                d.settings.hoverHelp = e.target.checked;
              })
            }
          />
          <span>Mostrar ayudas al pasar el cursor</span>
        </label>
      </div>

      <AISettings />
      <UpdateSettings />

      {/* Period & Backup Controls */}
      <div
        data-tour="config-period-backup"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] p-4 space-y-3"
      >
        <div className="font-semibold text-[14px]">Periodo y respaldos</div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!period} onClick={handleTogglePeriod}>
            {period?.cerrado ? 'Reabrir periodo' : 'Cerrar periodo'}
          </Button>
          <Button disabled={!period || Boolean(period.cerrado)} onClick={handleArchivePeriod}>
            Archivar mes
          </Button>
          <Button
            kind="danger"
            disabled={!period || Boolean(period.cerrado)}
            onClick={handleDeleteMonthPermanent}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Eliminar mes</span>
          </Button>
          <Button
            kind="danger"
            disabled={availableYears.length === 0}
            onClick={() => {
              setYearToDelete(availableYears.includes(year) ? year : availableYears[0]);
              setDeleteYearOpen(true);
            }}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Eliminar año...</span>
          </Button>
          <Button disabled={!period || Boolean(period.cerrado)} onClick={handleOpenRename}>
            Renombrar periodo vacío
          </Button>
          <Button onClick={handleBackupJson}>
            <Download className="w-3.5 h-3.5" />
            <span>Respaldar (JSON)</span>
          </Button>
          <Button onClick={() => restoreFileRef.current?.click()}>
            <Upload className="w-3.5 h-3.5" />
            <span>Restaurar (JSON)</span>
          </Button>
          {latestAutoBackup && (
            <Button onClick={handleRestoreAutoBackup} title={latestAutoBackup.fileName}>
              <History className="w-3.5 h-3.5" />
              <span>Restaurar último respaldo previo</span>
            </Button>
          )}
          <input
            ref={restoreFileRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleRestoreFile(f);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {/* Administrative Tools */}
      <div
        data-tour="config-admin"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] divide-y divide-[var(--border)]"
      >
        {[
          {
            label: 'Contraseña local',
            desc: 'Protección de acceso a la aplicación en este equipo.',
            icon: Shield,
            action: () => setPasswordModalOpen(true),
          },
          {
            label: 'Bloquear sesión',
            desc: 'Solicitar contraseña antes de volver a entrar.',
            icon: Lock,
            action: () => {
              if (!db.settings.passwordHash) {
                alertError('Bloqueo', 'Configura una contraseña primero.');
                return;
              }
              setUnlocked(false);
            },
          },
          {
            label: 'Ver auditoría',
            desc: 'Registro cronológico de operaciones administrativas.',
            icon: RefreshCw,
            action: () => setAuditOpen(true),
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="px-4 py-3 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-[13.5px] font-medium">{item.label}</div>
                <div className="text-[12.5px] text-[var(--muted)]">{item.desc}</div>
              </div>
              <Button onClick={item.action}>
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </Button>
            </div>
          );
        })}
      </div>

      {/* Audit Log Modal */}
      <Modal
        open={auditOpen}
        onClose={() => setAuditOpen(false)}
        title="Auditoría"
        maxWidth="max-w-3xl"
        footer={
          <div className="ml-auto">
            <Button kind="primary" onClick={() => setAuditOpen(false)}>
              Cerrar
            </Button>
          </div>
        }
      >
        <div className="border border-[var(--border)] rounded-[6px] overflow-auto max-h-[60vh]">
          <table className="w-full text-left border-collapse text-[12.5px]">
            <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)]">
              <tr>
                <th className="px-3 py-1.5 font-semibold text-[var(--muted)]">Fecha</th>
                <th className="px-3 py-1.5 font-semibold text-[var(--muted)]">Acción</th>
                <th className="px-3 py-1.5 font-semibold text-[var(--muted)]">Detalle</th>
              </tr>
            </thead>
            <tbody>
              {db.audit.map((a) => (
                <tr key={a.id} className="border-t border-[var(--border)]">
                  <td className="px-3 py-1.5 font-mono whitespace-nowrap text-[var(--muted)]">
                    {a.fecha}
                  </td>
                  <td className="px-3 py-1.5 font-medium">{a.accion}</td>
                  <td className="px-3 py-1.5">{a.detalle}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Modal>

      {/* Rename Empty Period Modal */}
      <Modal
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        title="Renombrar periodo vacío"
        maxWidth="max-w-sm"
        footer={
          <>
            <Button onClick={() => setRenameOpen(false)}>Cancelar</Button>
            <Button kind="primary" onClick={handleRenameSubmit}>
              Confirmar
            </Button>
          </>
        }
      >
        <form onSubmit={handleRenameSubmit} className="space-y-3 text-[13px]">
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">Año</label>
            <input
              type="number"
              value={renameYear}
              onChange={(e) => setRenameYear(e.target.value)}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
            />
          </div>
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">Mes</label>
            <select
              value={renameMonth}
              onChange={(e) => setRenameMonth(e.target.value)}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
            >
              {MONTHS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </form>
      </Modal>

      {/* Password Modal */}
      <Modal
        open={passwordModalOpen}
        onClose={() => setPasswordModalOpen(false)}
        title="Contraseña local"
        maxWidth="max-w-sm"
        footer={
          <>
            <div className="flex items-center gap-2">
              <Button onClick={() => setPasswordModalOpen(false)}>Cancelar</Button>

            </div>
            <Button kind="primary" onClick={handleSavePassword}>
              Guardar
            </Button>
          </>
        }
      >
        <form onSubmit={handleSavePassword} className="space-y-2.5 text-[13px]">
          {db.settings.passwordHash && (
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">
                Contraseña actual
              </label>
              <input
                type={showPwModal ? 'text' : 'password'}
                value={pwForm.oldPw}
                onChange={(e) => setPwForm({ ...pwForm, oldPw: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
              />
            </div>
          )}
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">
              Nueva contraseña
            </label>
            <div className="relative">
              <input
                type={showPwModal ? 'text' : 'password'}
                value={pwForm.newPw}
                onChange={(e) => setPwForm({ ...pwForm, newPw: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] pl-2.5 pr-9 py-1.5"
              />
              <button
                type="button"
                onClick={() => setShowPwModal((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
              >
                {showPwModal ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">
              Repetir contraseña
            </label>
            <input
              type={showPwModal ? 'text' : 'password'}
              value={pwForm.confirmPw}
              onChange={(e) => setPwForm({ ...pwForm, confirmPw: e.target.value })}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
            />
          </div>
        </form>
      </Modal>

      {/* Delete Year Modal */}
      <Modal
        open={deleteYearOpen}
        onClose={() => setDeleteYearOpen(false)}
        title="Eliminar año"
        maxWidth="max-w-sm"
        footer={
          <>
            <Button onClick={() => setDeleteYearOpen(false)}>Cancelar</Button>
            <Button kind="danger" onClick={handleConfirmDeleteYear}>
              <Trash2 className="w-3.5 h-3.5" />
              <span>Eliminar año</span>
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-[13px]">
          <p className="text-[var(--muted)]">
            Selecciona el año que deseas eliminar de forma definitiva junto con sus meses y registros.
          </p>
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">Año</label>
            <select
              value={String(yearToDelete)}
              onChange={(e) => setYearToDelete(Number(e.target.value))}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
            >
              {availableYears.map((y) => {
                const count = db.periods.filter((p) => !p.eliminado && p.anio === y).length;
                return (
                  <option key={y} value={y}>
                    {y} ({count} {count === 1 ? 'mes' : 'meses'})
                  </option>
                );
              })}
            </select>
          </div>
        </div>
      </Modal>
    </div>
  );
}
