import React, { useState } from 'react';
import type { ModuleName } from './types';
import { Eye, EyeOff } from 'lucide-react';
import { AppProvider, useApp } from './store';
import { Shell } from './components/Shell';
import { Button, GlobalModals } from './components/UI';
import { GuidedTour } from './components/GuidedTour';
import { CommandPalette } from './components/CommandPalette';
import { PeriodWizardModal } from './components/PeriodWizardModal';
import { ExcelImportModal } from './components/ExcelImportModal';
import { ExcelExportModal } from './components/ExcelExportModal';
import { BiometricOcrModal } from './components/BiometricOcrModal';
import { LiquidationWizardModal } from './components/LiquidationWizardModal';
import { ReviewModal } from './components/ReviewModal';
import { WorkerSecurityModals } from './components/WorkerSecurityModals';
import { InicioView } from './views/InicioView';
import { SueldosView } from './views/SueldosView';
import { HistorialView } from './views/HistorialView';
import { ReportesView } from './views/ReportesView';
import { PersonalView } from './views/PersonalView';
import { AsistenciaView } from './views/AsistenciaView';
import { CalendarioView } from './views/CalendarioView';
import { DocumentosView } from './views/DocumentosView';
import { AjustesView } from './views/AjustesView';
import { PapeleraView } from './views/PapeleraView';
import { ConfiguracionView } from './views/ConfiguracionView';

import { addAudit } from './services';
import { hashPassword, verifyPassword } from './security';
import { CompanyBrandGroup } from './components/CompanyLogo';

function Workspace() {
  const {
    db,
    mutate,
    pid,
    year,
    module,
    setModule,
    konamiModalOpen,
    setKonamiModalOpen,
    unlocked,
    setUnlocked,
    startTour,
    toast,
    confirm,
    alertError,
  } = useApp();

  const [importSession, setImportSession] = useState<{ origin: ModuleName; pid: number | null; year: number } | null>(null);
  const importVisible = Boolean(!konamiModalOpen && importSession && (module === importSession.origin || module === 'Inicio'));
  const openImport = () => setImportSession(old => old ? { ...old, origin: module } : { origin: module, pid, year });
  const suspendImport = () => setModule(module === 'Personal' ? 'Sueldos' : 'Personal');
  const [exportOpen, setExportOpen] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [ocrTargetPayId, setOcrTargetPayId] = useState<string | undefined>(undefined);
  const [calcTarget, setCalcTarget] = useState<{
    payId: string;
    relation?: { origen: string; total_acordado: string } | null;
  } | null>(null);
  const [externalPersonId, setExternalPersonId] = useState<string | null>(null);
  const [externalPersonTab, setExternalPersonTab] = useState<'datos' | 'sueldos' | 'documentos' | 'asistencia' | 'vinculos' | null>(null);
  const [externalDocId, setExternalDocId] = useState<string | null>(null);
  const [externalAttTarget, setExternalAttTarget] = useState<{
    payId: string;
    attId?: string;
  } | null>(null);
  const [lockPw, setLockPw] = useState('');
  const [showLockPw, setShowLockPw] = useState(false);
  const [setupPw, setSetupPw] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [showSetupPw, setShowSetupPw] = useState(false);
  const [submittingAuth, setSubmittingAuth] = useState(false);
  const [failedAttempts,setFailedAttempts] = useState(0);
  const [blockedUntil,setBlockedUntil] = useState(0);

  const needsFirstRunSetup =
    !db.settings.passwordHash;

  if (needsFirstRunSetup) {
    const handleCreateFirstPassword = async (e: React.FormEvent) => {
      e.preventDefault();
      if (submittingAuth) return;
      if (setupPw.length < 8) {
        alertError('Contraseña', 'Usa al menos 8 caracteres para crear la contraseña.');
        return;
      }
      if (setupPw !== setupConfirm) {
        alertError('Contraseña', 'Las contraseñas no coinciden.');
        return;
      }
      setSubmittingAuth(true);
      try {
        const hashed = await hashPassword(setupPw);
        mutate((d) => {
          d.settings.passwordHash = hashed;
          d.settings.passwordPromptCompleted = true;
          addAudit(d, 'Contraseña inicial creada', 'Acceso protegido al inicio');
        });
        setSetupPw('');
        setSetupConfirm('');
        setUnlocked(true);
        toast('Contraseña configurada');
        window.setTimeout(() => startTour(null), 180);
      } catch (err) {
        alertError('Contraseña', err);
      } finally {
        setSubmittingAuth(false);
      }
    };


    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[var(--bg)] text-[var(--text)] p-4 anim-fade">
        <form
          onSubmit={handleCreateFirstPassword}
          className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-[8px] p-6 shadow-xl space-y-4 anim-modal"
        >
          <CompanyBrandGroup size="lg" className="justify-center pb-1" />
          <div className="space-y-1 text-center">
            <h1 className="text-[18px] font-semibold tracking-tight">Bienvenido al sistema</h1>
            <p className="text-[12.5px] text-[var(--muted)]">
              Crea una contraseña de acceso para proteger este equipo. Al terminar iniciará el recorrido guiado.
            </p>
          </div>
          <div className="space-y-2.5 text-[13px]">
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">
                Nueva contraseña (mín. 8 caracteres)
              </label>
              <div className="relative">
                <input
                  type={showSetupPw ? 'text' : 'password'}
                  autoFocus
                  value={setupPw}
                  onChange={(e) => setSetupPw(e.target.value)}
                  placeholder="Escribe una contraseña"
                  className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] pl-3 pr-9 py-1.5"
                />
                <button
                  type="button"
                  onClick={() => setShowSetupPw((v) => !v)}
                  title={showSetupPw ? 'Ocultar' : 'Ver contraseña'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                >
                  {showSetupPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">
                Confirmar contraseña
              </label>
              <input
                type={showSetupPw ? 'text' : 'password'}
                value={setupConfirm}
                onChange={(e) => setSetupConfirm(e.target.value)}
                placeholder="Repite la contraseña"
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-3 py-1.5"
              />
            </div>
          </div>
          <div className="flex flex-col gap-2 pt-1">
            <Button type="submit" kind="primary" disabled={submittingAuth} className="w-full">
              Crear contraseña y comenzar recorrido
            </Button>
          </div>
        </form>
        <GlobalModals />
      </div>
    );
  }

  if (!unlocked) {
    const handleUnlock = async (e: React.FormEvent) => {
      e.preventDefault();
      if (submittingAuth) return;
      if (Date.now() < blockedUntil) { alertError('Acceso','Espera antes de volver a intentar.'); return; }
      setSubmittingAuth(true);
      try {
        const ok = await verifyPassword(lockPw, db.settings.passwordHash);
        if (ok) {
          setFailedAttempts(0); setBlockedUntil(0);
          if (!db.settings.passwordHash.startsWith('pbkdf2:')) {
            const upgraded = await hashPassword(lockPw);
            mutate(d => { d.settings.passwordHash = upgraded; });
          }
          setLockPw('');
          setUnlocked(true);
        } else {
          const attempts = failedAttempts + 1; setFailedAttempts(attempts);
          if (attempts >= 3) setBlockedUntil(Date.now() + Math.min(300000, 1000 * 2 ** attempts));
          alertError('Acceso', 'Contraseña incorrecta');
        }
      } catch (err) { alertError('Acceso', err); } finally {
        setSubmittingAuth(false);
      }
    };


    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[var(--bg)] text-[var(--text)] p-4 anim-fade">
        <form
          onSubmit={handleUnlock}
          className="w-full max-w-sm bg-[var(--surface)] border border-[var(--border)] rounded-[8px] p-6 shadow-xl space-y-4 anim-modal"
        >
          <CompanyBrandGroup size="md" className="justify-center" />
          <div className="text-center space-y-1">
            <h1 className="text-[17px] font-semibold">Acceso al sistema</h1>
            <p className="text-[12.5px] text-[var(--muted)]">
              Introduce la contraseña local para desbloquear la sesión.
            </p>
          </div>
          <div className="relative">
            <input
              type={showLockPw ? 'text' : 'password'}
              autoFocus
              value={lockPw}
              onChange={(e) => setLockPw(e.target.value)}
              placeholder="Contraseña"
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] pl-3 pr-9 py-1.5 text-[13px]"
            />
            <button
              type="button"
              onClick={() => setShowLockPw((v) => !v)}
              title={showLockPw ? 'Ocultar' : 'Ver contraseña'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
            >
              {showLockPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <Button type="submit" kind="primary" disabled={submittingAuth} className="w-full">
            Desbloquear
          </Button>
          <p className="text-[12px] text-[var(--muted)] text-center">Si olvidaste la contraseña, conserva tus datos. El acceso no se puede retirar desde esta pantalla.</p>
        </form>
        <GlobalModals />
      </div>
    );
  }

  return (
    <>
      <Shell>
        {konamiModalOpen ? (
          <ReportesView onOpenExport={() => setExportOpen(true)} onClose={() => setKonamiModalOpen(false)} />
        ) : (<>
        {importSession && !importVisible && <div className="mb-2 flex items-center justify-between gap-2 px-3 py-2 border border-[var(--border)] rounded-[6px] bg-[var(--surface)] text-[12px]">
          <span>Importación Excel en curso · puedes continuar al volver a Inicio.</span>
          <Button size="sm" onClick={() => setModule('Inicio')}>Volver a importación</Button>
        </div>}
        {(module==='Sueldos'||module==='Descuentos y horas extras') && <nav className="flex gap-2 mb-3" aria-label="Gestión salarial"><Button kind={module==='Sueldos'?'primary':'secondary'} onClick={()=>setModule('Sueldos')}>Sueldos</Button><Button kind={module==='Descuentos y horas extras'?'primary':'secondary'} onClick={()=>setModule('Descuentos y horas extras')}>Descuentos y extras</Button></nav>}
        {(module==='Configuración'||module==='Papelera'||module==='Historial') && <nav className="flex gap-2 mb-3" aria-label="Sistema"><Button kind={module==='Configuración'?'primary':'secondary'} onClick={()=>setModule('Configuración')}>Configuración</Button><Button kind={module==='Historial'?'primary':'secondary'} onClick={()=>setModule('Historial')}>Historial</Button><Button kind={module==='Papelera'?'primary':'secondary'} onClick={()=>setModule('Papelera')}>Papelera</Button></nav>}

        {module === 'Inicio' && (
          <InicioView
            onOpenImport={openImport}
            onOpenExport={() => setExportOpen(true)}
            onOpenOcr={() => {
              setOcrTargetPayId(undefined);
              setOcrOpen(true);
            }}
          />
        )}

        {module === 'Sueldos' && (
          <SueldosView
            mode="Sueldos"
            onOpenImport={openImport}
            onOpenExport={() => setExportOpen(true)}
            onCalculate={(payId, relation) => setCalcTarget({ payId, relation })}
            onOpenPersonProfile={(personId) => {
              setExternalPersonId(personId);
              setExternalPersonTab('datos');
              setModule('Personal');
            }}
          />
        )}

        {module === 'Historial' && (
          <HistorialView
            onOpenPersonProfile={(personId) => {
              setExternalPersonId(personId);
              setExternalPersonTab('datos');
              setModule('Personal');
            }}
          />
        )}

        {module === 'Personal' && (
          <PersonalView
            onOpenImport={openImport}
            onOpenDocument={(docId) => {
              setExternalDocId(docId);
              setModule('Lectura de documentos');
            }}
            onEditAttendance={(payId, attId) => {
              setExternalAttTarget({ payId, attId });
              setModule('Asistencia');
            }}
            externalPersonId={externalPersonId}
            externalPersonTab={externalPersonTab}
            onClearExternalPerson={() => {
              setExternalPersonId(null);
              setExternalPersonTab(null);
            }}
          />
        )}

        {module === 'Asistencia' && (
          <AsistenciaView
            externalEditTarget={externalAttTarget}
            onClearExternalEdit={() => setExternalAttTarget(null)}
            onOpenOcr={() => {
              setOcrTargetPayId(undefined);
              setOcrOpen(true);
            }}
            onOpenExport={() => setExportOpen(true)}
          />
        )}

        {module === 'Calendario de oficina' && <CalendarioView />}

        {module === 'Lectura de documentos' && (
          <DocumentosView
            externalDocId={externalDocId}
            onClearExternalDoc={() => setExternalDocId(null)}
            onOpenPersonDocs={(personId) => {
              setExternalPersonId(personId);
              setExternalPersonTab('documentos');
              setModule('Personal');
            }}
          />
        )}

        {module === 'Descuentos y horas extras' && <AjustesView />}

        {module === 'Papelera' && <PapeleraView />}

        {module === 'Configuración' && <ConfiguracionView />}
        </>)}
      </Shell>

      <PeriodWizardModal />
      {importSession && <ExcelImportModal open hidden={!importVisible} sessionPid={importSession.pid} sessionYear={importSession.year} onSuspend={suspendImport} onClose={() => setImportSession(null)} />}
      <ExcelExportModal open={exportOpen} onClose={() => setExportOpen(false)} />
      <BiometricOcrModal
        open={ocrOpen}
        defaultPayId={ocrTargetPayId}
        onClose={() => {
          setOcrOpen(false);
          setOcrTargetPayId(undefined);
        }}
      />
      <LiquidationWizardModal
        payId={calcTarget?.payId || null}
        relation={calcTarget?.relation}
        onClose={() => setCalcTarget(null)}
      />
      <ReviewModal
        onCalculate={(payId) => setCalcTarget({ payId })}
        onOpenDocument={(docId) => {
          setExternalDocId(docId);
          setModule('Lectura de documentos');
        }}
        onOpenOcr={(payId) => {
          setOcrTargetPayId(payId);
          setOcrOpen(true);
        }}
      />
      <CommandPalette />
      <GuidedTour />
      <WorkerSecurityModals />
      <GlobalModals />
    </>
  );
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="h-screen w-screen flex items-center justify-center bg-[var(--bg)] text-[var(--text)] p-6">
          <div className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-[8px] p-6 shadow-lg space-y-3">
            <h1 className="text-[16px] font-semibold">Se produjo un error inesperado</h1>
            <p className="text-[13px] text-[var(--muted)]">{this.state.error.message}</p>
            <button className="border rounded p-2" onClick={() => this.setState({ error: null })}>Reintentar</button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <AppProvider>
        <Workspace />
      </AppProvider>
    </AppErrorBoundary>
  );
}
