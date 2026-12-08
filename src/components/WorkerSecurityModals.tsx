import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Eye,
  EyeOff,
  Lock,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useApp } from '../store';
import { hashPassword, verifyPassword } from '../security';
import { addAudit } from '../services';
import { verifyLogChain } from '../vault';
import { Button, Modal } from './UI';

const KONAMI_SEQUENCE = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
  'b',
  'a',
];

function isTextInputTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export function WorkerAuthGateModal() {
  const {
    db,
    mutate,
    authPrompt,
    closeAuthPrompt,
    recordWorkerLog,
    toast,
  } = useApp();

  const [password, setPassword] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [reasonText, setReasonText] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const hasPassword = Boolean(db.settings.passwordHash);
  const requireReason = Boolean(authPrompt?.options?.requireReason);

  useEffect(() => {
    if (authPrompt) {
      setPassword('');
      setConfirmPw('');
      setReasonText('');
      setShowPw(false);
      setErrorMsg('');
      setBusy(false);
    }
  }, [authPrompt]);

  if (!authPrompt) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorMsg('');

    const cleanReason = reasonText.trim();
    if (requireReason && cleanReason.length < 3) {
      setErrorMsg('Indica el motivo (¿por qué?) de esta acción (mín. 3 caracteres).');
      return;
    }

    if (!hasPassword) {
      if (password.length < 4) {
        setErrorMsg('La contraseña debe tener al menos 4 caracteres.');
        return;
      }
      if (password !== confirmPw) {
        setErrorMsg('Las contraseñas no coinciden.');
        return;
      }
      setBusy(true);
      try {
        const hashed = await hashPassword(password);
        mutate((d) => {
          d.settings.passwordHash = hashed;
          d.settings.passwordPromptCompleted = true;
          addAudit(d, 'Contraseña de seguridad creada', authPrompt.actionLabel);
        });
        await recordWorkerLog({
          accion: 'Contraseña configurada',
          trabajador: 'Sistema',
          categoria: 'seguridad',
          detalle: `Clave maestra creada al autorizar: ${authPrompt.actionLabel}`,
        });
        const callback = authPrompt.onAuthorized;
        closeAuthPrompt();
        toast('Contraseña de seguridad activada');
        await callback(cleanReason || undefined);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!password) {
      setErrorMsg('Ingresa la contraseña para continuar.');
      return;
    }

    setBusy(true);
    try {
      const ok = await verifyPassword(password, db.settings.passwordHash);
      if (!ok) {
        setErrorMsg('Contraseña incorrecta. Operación bloqueada.');
        await recordWorkerLog({
          accion: 'Clave incorrecta en operación protegida',
          trabajador: 'Sistema',
          categoria: 'seguridad',
          motivo: cleanReason || undefined,
          detalle: `Intento fallido al solicitar: ${authPrompt.actionLabel}`,
        });
        return;
      }
      const callback = authPrompt.onAuthorized;
      closeAuthPrompt();
      await callback(cleanReason || undefined);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(authPrompt)}
      onClose={closeAuthPrompt}
      title={
        hasPassword
          ? 'Autorización requerida'
          : 'Configurar contraseña de seguridad'
      }
      subtitle={authPrompt.actionLabel}
      maxWidth="max-w-md"
      footer={
        <>
          <Button onClick={closeAuthPrompt} disabled={busy}>
            Cancelar
          </Button>
          <Button kind="primary" disabled={busy} onClick={handleSubmit}>
            <Lock className="w-3.5 h-3.5" />
            <span>{hasPassword ? 'Autorizar y continuar' : 'Guardar clave y continuar'}</span>
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-3 text-[13px]">
        <p className="text-[12.5px] text-[var(--muted)]">
          {hasPassword
            ? 'Todo cambio en trabajadores, sueldos, fotos o documentos requiere verificar tu contraseña y queda registrado.'
            : 'Aún no hay una contraseña configurada. Crea una clave para proteger altas, bajas, sueldos y documentos.'}
        </p>

        {requireReason && (
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">
              {authPrompt.options?.reasonLabel || '¿Por qué realizas esta acción? (Motivo obligatorio) *'}
            </label>
            <textarea
              rows={2}
              autoFocus
              value={reasonText}
              onChange={(e) => {
                setReasonText(e.target.value);
                setErrorMsg('');
              }}
              placeholder={
                authPrompt.options?.reasonPlaceholder ||
                'Ej. Fin de contrato, cambio de empresa o corrección de régimen...'
              }
              className="w-full bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--primary)] rounded-[6px] px-3 py-1.5 outline-none resize-none"
            />
          </div>
        )}

        <div>
          <label className="block text-[12px] text-[var(--muted)] mb-1">
            {hasPassword ? 'Contraseña' : 'Nueva contraseña (mín. 4 caracteres)'}
          </label>
          <div className="relative">
            <input
              type={showPw ? 'text' : 'password'}
              autoFocus={!requireReason}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setErrorMsg('');
              }}
              placeholder="Escribe la contraseña..."
              className="w-full bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--primary)] rounded-[6px] pl-3 pr-9 py-1.5 outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPw((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
              aria-label={showPw ? 'Ocultar contraseña' : 'Ver contraseña'}
            >
              {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {!hasPassword && (
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">
              Confirmar contraseña
            </label>
            <input
              type={showPw ? 'text' : 'password'}
              value={confirmPw}
              onChange={(e) => {
                setConfirmPw(e.target.value);
                setErrorMsg('');
              }}
              placeholder="Repite la contraseña..."
              className="w-full bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--primary)] rounded-[6px] px-3 py-1.5 outline-none"
            />
          </div>
        )}

        {errorMsg && (
          <div className="px-3 py-2 rounded-[6px] bg-[var(--danger-bg)] border border-[var(--border)] text-[var(--danger)] text-[12px] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </form>
    </Modal>
  );
}

export function SecretWorkerAuditModal() {
  const {
    db,
    konamiModalOpen,
    setKonamiModalOpen,
    requestWorkerAuth,
    recordWorkerLog,
  } = useApp();

  const seqIndexRef = useRef(0);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('Todas');
  const [chainState, setChainState] = useState<{
    valid: boolean;
    brokenAt?: number;
  }>({ valid: true });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTextInputTarget(e.target)) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const expected = KONAMI_SEQUENCE[seqIndexRef.current];
      if (key === expected) {
        seqIndexRef.current += 1;
        if (seqIndexRef.current === KONAMI_SEQUENCE.length) {
          seqIndexRef.current = 0;
          e.preventDefault();
          requestWorkerAuth(
            'Acceso al registro privado de movimientos de personal',
            async () => {
              setKonamiModalOpen(true);
              await recordWorkerLog({
                accion: 'Consulta de log de seguridad',
                trabajador: 'Sistema',
                detalle: 'Apertura autorizada del registro confidencial',
              });
            }
          );
        }
      } else {
        seqIndexRef.current = key === KONAMI_SEQUENCE[0] ? 1 : 0;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [requestWorkerAuth, setKonamiModalOpen, recordWorkerLog]);

  const logs = useMemo(
    () => db.workerSecurityLogs || [],
    [db.workerSecurityLogs]
  );

  useEffect(() => {
    if (!konamiModalOpen) return;
    let active = true;
    void verifyLogChain(logs).then((res) => {
      if (active) setChainState({ valid: res });
    });
    return () => {
      active = false;
    };
  }, [konamiModalOpen, logs]);

  const actionOptions = useMemo(() => {
    const set = new Set(logs.map((l) => l.accion).filter(Boolean));
    return ['Todas', ...Array.from(set).sort()];
  }, [logs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (actionFilter !== 'Todas' && entry.accion !== actionFilter) return false;
      if (!q) return true;
      return `${entry.fecha} ${entry.categoria || ''} ${entry.accion} ${entry.trabajador} ${entry.motivo || ''} ${entry.detalle}`
        .toLowerCase()
        .includes(q);
    });
  }, [logs, search, actionFilter]);

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      chainIntegrity: chainState,
      totalEntries: logs.length,
      entries: logs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `registro_movimientos_personal_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (!konamiModalOpen) return null;

  return (
    <Modal
      open={konamiModalOpen}
      onClose={() => setKonamiModalOpen(false)}
      title="Registro de movimientos de personal"
      subtitle="Bitácora protegida con encadenamiento SHA-256"
      maxWidth="max-w-5xl"
      footer={
        <>
          <div className="flex items-center gap-2 text-[12px]">
            {chainState.valid ? (
              <span className="inline-flex items-center gap-1.5 text-[var(--success)] font-medium">
                <ShieldCheck className="w-4 h-4" />
                <span>Cadena SHA-256 íntegra ({logs.length} evento(s))</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[var(--danger)] font-medium">
                <AlertTriangle className="w-4 h-4" />
                <span>Alerta de alteración detectada en entrada #{chainState.brokenAt}</span>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button onClick={handleExportJson} disabled={logs.length === 0}>
              <Download className="w-3.5 h-3.5" />
              <span>Exportar JSON</span>
            </Button>
            <Button kind="primary" onClick={() => setKonamiModalOpen(false)}>
              Cerrar
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-3 text-[13px]">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar por trabajador, acción o detalle..."
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] pl-8 pr-8 py-1.5 outline-none focus:border-[var(--primary)]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                aria-label="Limpiar filtro"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 text-[12.5px]"
          >
            {actionOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt === 'Todas' ? 'Acción: Todas' : opt}
              </option>
            ))}
          </select>
        </div>

        <div className="border border-[var(--border)] rounded-[8px] overflow-auto max-h-[52vh] bg-[var(--bg)]">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-[var(--muted)]">
              No hay movimientos registrados con el filtro actual.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)] text-[var(--muted)]">
                <tr>
                  <th className="px-3 py-2 font-medium whitespace-nowrap">Fecha</th>
                  <th className="px-3 py-2 font-medium whitespace-nowrap">Hora</th>
                  <th className="px-3 py-2 font-medium whitespace-nowrap">Acción</th>
                  <th className="px-3 py-2 font-medium whitespace-nowrap">Trabajador</th>
                  <th className="px-3 py-2 font-medium">Detalle específico / Motivo</th>
                  <th className="px-3 py-2 font-medium whitespace-nowrap">Firma</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filtered.map((entry) => {
                  const [datePart, timePart] = String(entry.fecha || '').split(' ');
                  const isError = /incorrecta|bloqueada/i.test(entry.accion);
                  return (
                    <tr
                      key={entry.id}
                      className={isError ? 'bg-[var(--danger-bg)]/45 hover:bg-[var(--danger-bg)]/70' : 'hover:bg-[var(--hover)]'}
                    >
                      <td className="px-3 py-2 font-mono tabular-nums whitespace-nowrap text-[11.5px] text-[var(--muted)]">
                        {datePart || entry.fecha}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums whitespace-nowrap text-[11.5px] text-[var(--muted)]">
                        {timePart || '—'}
                      </td>
                      <td className={`px-3 py-2 font-medium whitespace-nowrap ${isError ? 'text-[var(--danger)]' : ''}`}>
                        {entry.accion}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{entry.trabajador}</td>
                      <td className="px-3 py-2 text-[var(--muted)]">
                        {entry.motivo && (
                          <div className="text-[var(--text)] font-medium text-[12px]">
                            Por qué: {entry.motivo}
                          </div>
                        )}
                        <div>{entry.detalle}</div>
                      </td>
                      <td
                        className="px-3 py-2 font-mono text-[11px] text-[var(--muted)] whitespace-nowrap"
                        title={`Prev: ${entry.hashPrev}\nHash: ${entry.hash}`}
                      >
                        {entry.hash.slice(0, 12)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </Modal>
  );
}

export function WorkerSecurityModals() {
  return (
    <>
      <WorkerAuthGateModal />
      <SecretWorkerAuditModal />
    </>
  );
}
