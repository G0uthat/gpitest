import React, { useEffect, useRef, useState } from 'react';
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

// The sequence is only a discovery shortcut; authorization is still mandatory.
export function SecretWorkerAuditModal() {
  const { unlocked, authPrompt, tourOpen, commandOpen, konamiModalOpen, setKonamiModalOpen, requestWorkerAuth, recordWorkerLog } = useApp();
  const seqIndexRef = useRef(0);
  const lastKeyAt = useRef(0);
  const blocked = useRef(false);
  blocked.current = !unlocked || Boolean(authPrompt) || tourOpen || commandOpen || konamiModalOpen;

  useEffect(() => {
    let active = true;
    let pending = false;
    const onKeyDown = (e: KeyboardEvent) => {
      if (blocked.current || pending || isTextInputTarget(e.target) || e.ctrlKey || e.altKey || e.metaKey || e.repeat || e.isComposing) {
        seqIndexRef.current = 0;
        return;
      }
      const now = Date.now();
      if (now - lastKeyAt.current > 4000) seqIndexRef.current = 0;
      lastKeyAt.current = now;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (key === KONAMI_SEQUENCE[seqIndexRef.current]) {
        seqIndexRef.current += 1;
        if (seqIndexRef.current === KONAMI_SEQUENCE.length) {
          seqIndexRef.current = 0;
          e.preventDefault();
          pending = true;
          requestWorkerAuth('Acceso a la bitácora protegida', async () => {
            if (!active) return;
            await recordWorkerLog({
              accion: 'Consulta de log de seguridad',
              trabajador: 'Sistema',
              categoria: 'seguridad',
              detalle: 'Apertura autorizada del registro confidencial',
            });
            if (active) setKonamiModalOpen(true);
          });
          // The auth prompt prevents another sequence; allow a retry after cancellation.
          queueMicrotask(() => { pending = false; });
        }
      } else {
        seqIndexRef.current = key === KONAMI_SEQUENCE[0] ? 1 : 0;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [requestWorkerAuth, setKonamiModalOpen, recordWorkerLog]);
  return null;
}

export function WorkerSecurityModals() {
  return (
    <>
      <WorkerAuthGateModal />
      <SecretWorkerAuditModal />
    </>
  );
}
