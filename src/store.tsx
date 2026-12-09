import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import type {
  AppDatabase,
  ModuleName,
  WorkerLogCategory,
  WorkerSecurityLogEntry,
} from './types';
import { MONTHS } from './types';
import { emptyDatabase, validateDatabase } from './databaseValidation';
import { syncOfficialHolidays } from './holidays';
import { uid } from './services';
import {
  appendProtectedTxtEntry,
  buildChainedLogEntry,
  persistVaultLogEntry,
  readVaultLogs,
} from './vault';

const STORAGE_KEY = 'gpi_ercon_web_db_v54';
let initialDesktopDatabase: AppDatabase | undefined;
export async function prepareDesktopDatabase() {
  const bridge=window.electronWindow?.database;
  if (!bridge) return;
  const existing=await bridge.read();
  if (existing !== null) { initialDesktopDatabase=validateDatabase(JSON.parse(existing)); return; }
  const legacy=localStorage.getItem(STORAGE_KEY);
  const initial=legacy !== null ? validateDatabase(JSON.parse(legacy)) : emptyDatabase();
  await bridge.migrate(legacy ?? JSON.stringify(initial));
  const verified=await bridge.read();
  if(verified !== (legacy ?? JSON.stringify(initial))) throw new Error('Migración no verificada; los datos originales se mantienen.');
  initialDesktopDatabase=initial;
  // Retain the original legacy key in this beta for safe rollback.
}


function normalizeDatabase(parsed: AppDatabase): AppDatabase {
  return {
    ...parsed,
    years: Array.isArray(parsed.years) ? parsed.years : [],
    workerDocs: Array.isArray(parsed.workerDocs) ? parsed.workerDocs : [],
    workerSecurityLogs: Array.isArray(parsed.workerSecurityLogs) ? parsed.workerSecurityLogs : [],
    settings: {
      ...parsed.settings,
      theme: parsed.settings?.theme === 'light' ? 'light' : 'dark',
      hoverHelp: parsed.settings?.hoverHelp ?? true,
      idleMinutes: parsed.settings?.idleMinutes ?? 15,
      passwordHash: parsed.settings?.passwordHash ?? '',
      passwordPromptCompleted: parsed.settings?.passwordPromptCompleted,
      holidays: Array.isArray(parsed.settings?.holidays) ? parsed.settings.holidays : [],
      holidaysSyncedAt: parsed.settings?.holidaysSyncedAt,
      holidaysSource: parsed.settings?.holidaysSource,
    },
  };
}

function loadDatabase(): AppDatabase {
  if (initialDesktopDatabase) return normalizeDatabase(initialDesktopDatabase);
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AppDatabase;
      return normalizeDatabase(validateDatabase(parsed));
    }
  } catch {
    throw new Error('No se pudo leer la base anterior. No se ha sobrescrito. Recupera una copia antes de continuar.');
  }
  return emptyDatabase();
}

export interface ConfirmState {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
}

export interface ToastItem {
  id: number;
  text: string;
  tone: 'success' | 'warning' | 'danger' | 'neutral';
}

interface AppContextValue {
  db: AppDatabase;
  mutate: (fn: (draft: AppDatabase) => void) => void;
  replaceDb: (next: AppDatabase) => void;
  module: ModuleName;
  setModule: (m: ModuleName) => void;
  company: string;
  setCompany: (c: string) => void;
  year: number;
  setYear: (y: number) => void;
  pid: number | null;
  setPid: (id: number | null) => void;
  selectPeriod: (y: number, periodId: number | null) => void;
  statusMessage: string;
  saveStatus: string;
  notify: (msg: string) => void;
  toast: (text: string, tone?: ToastItem['tone']) => void;
  toasts: ToastItem[];
  confirm: (opts: ConfirmState) => void;
  confirmState: ConfirmState | null;
  closeConfirm: () => void;
  alertError: (title: string, err: unknown) => void;
  errorModal: { title: string; message: string } | null;
  closeErrorModal: () => void;
  recentTrash: { table: 'pagos' | 'asistencia' | 'ajustes' | 'documentos' | 'periodos'; id: string }[];
  setRecentTrash: React.Dispatch<
    React.SetStateAction<
      { table: 'pagos' | 'asistencia' | 'ajustes' | 'documentos' | 'periodos'; id: string }[]
    >
  >;
  payrollColumns: string[];
  setPayrollColumns: (cols: string[]) => void;
  selectedPayId: string | null;
  setSelectedPayId: (id: string | null) => void;
  selectedAttendancePayId: string | null;
  setSelectedAttendancePayId: (id: string | null) => void;
  reviewPayId: string | null;
  setReviewPayId: (id: string | null) => void;
  reviewQueue: string[];
  setReviewQueue: (ids: string[]) => void;
  tourOpen: boolean;
  setTourOpen: (open: boolean) => void;
  tourStartModule: ModuleName | null;
  startTour: (focusModule?: ModuleName | null) => void;
  commandOpen: boolean;
  setCommandOpen: React.Dispatch<React.SetStateAction<boolean>>;
  newMonthModalOpen: boolean;
  setNewMonthModalOpen: (open: boolean) => void;
  helpModalOpen: boolean;
  setHelpModalOpen: (open: boolean) => void;
  shortcutsModalOpen: boolean;
  setShortcutsModalOpen: (open: boolean) => void;
  unlocked: boolean;
  setUnlocked: (u: boolean) => void;
  holidaysLoading: boolean;
  refreshHolidays: (showFeedback?: boolean) => Promise<void>;
  authPrompt: {
    actionLabel: string;
    onAuthorized: (reason?: string) => void | Promise<void>;
    options?: {
      requireReason?: boolean;
      reasonLabel?: string;
      reasonPlaceholder?: string;
    };
  } | null;
  closeAuthPrompt: () => void;
  requestWorkerAuth: (
    actionLabel: string,
    onAuthorized: (reason?: string) => void | Promise<void>,
    options?: {
      requireReason?: boolean;
      reasonLabel?: string;
      reasonPlaceholder?: string;
    }
  ) => void;
  recordWorkerLog: (params: {
    accion: string;
    trabajador: string;
    personaId?: string;
    categoria?: WorkerLogCategory;
    motivo?: string;
    empresa?: string;
    detalle: string;
  }) => Promise<WorkerSecurityLogEntry>;
  konamiModalOpen: boolean;
  setKonamiModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const DEFAULT_PAYROLL_COLUMNS = [
  'Apellidos',
  'Nombres',
  'Empresa',
  'Régimen',
  'A pagar',
  'Estado',
  'Validación',
];

export const ALL_PAYROLL_COLUMNS = [
  'Apellidos',
  'Nombres',
  'Empresa',
  'Régimen',
  'Proyecto',
  'Sueldo',
  'Descuento',
  'Adicional',
  'A pagar',
  'Estado',
  'Validación',
  'Periodo',
  'Cargo',
  'Estado laboral',
  'DNI',
];

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [db, setDb] = useState<AppDatabase>(() => loadDatabase());
  const [module, setModuleState] = useState<ModuleName>('Inicio');
  const [company, setCompany] = useState<string>('Todas');

  const [year, setYear] = useState<number>(() => {
    const active = db.periods.filter((p) => !p.eliminado);
    const nov = active.find((p) => p.anio === 2026 && p.mes === 'Noviembre');
    if (nov) return nov.anio;
    return active[active.length - 1]?.anio ?? 2026;
  });

  const [pid, setPid] = useState<number | null>(() => {
    const active = db.periods.filter((p) => !p.eliminado);
    const nov = active.find((p) => p.anio === 2026 && p.mes === 'Noviembre');
    if (nov) return nov.id;
    return active[active.length - 1]?.id ?? null;
  });

  const [saveStatus,setSaveStatus] = useState('Guardado pendiente');
  const [statusMessage, setStatusMessage] = useState<string>('Listo');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [errorModal, setErrorModal] = useState<{ title: string; message: string } | null>(null);
  const [recentTrash, setRecentTrash] = useState<
    { table: 'pagos' | 'asistencia' | 'ajustes' | 'documentos' | 'periodos'; id: string }[]
  >([]);
  const [payrollColumns, setPayrollColumns] = useState<string[]>(DEFAULT_PAYROLL_COLUMNS);
  const [selectedPayId, setSelectedPayId] = useState<string | null>(null);
  const [selectedAttendancePayId, setSelectedAttendancePayId] = useState<string | null>(null);
  const [reviewPayId, setReviewPayId] = useState<string | null>(null);
  const [reviewQueue, setReviewQueue] = useState<string[]>([]);
  const [tourOpen, setTourOpen] = useState<boolean>(false);
  const [tourStartModule, setTourStartModule] = useState<ModuleName | null>(null);
  const [commandOpen, setCommandOpen] = useState<boolean>(false);
  const [newMonthModalOpen, setNewMonthModalOpen] = useState<boolean>(false);
  const [helpModalOpen, setHelpModalOpen] = useState<boolean>(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState<boolean>(false);
  const [authPrompt, setAuthPrompt] = useState<{
    actionLabel: string;
    onAuthorized: (reason?: string) => void | Promise<void>;
    options?: {
      requireReason?: boolean;
      reasonLabel?: string;
      reasonPlaceholder?: string;
    };
  } | null>(null);
  const [konamiModalOpen, setKonamiModalOpen] = useState<boolean>(false);
  const setModule = useCallback((next: ModuleName) => {
    setKonamiModalOpen(false);
    setModuleState(next === 'Reportes' ? 'Inicio' : next);
  }, []);
  const [unlocked, setUnlockedState] = useState<boolean>(() => {
    if (!db.settings.passwordHash) return true;
    return false;
  });

  const setUnlocked = useCallback((nextUnlocked: boolean) => {
    if (!nextUnlocked) {
      setKonamiModalOpen(false);
      setAuthPrompt(null);
    }
    setUnlockedState(nextUnlocked);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', db.settings.theme);
    document.documentElement.setAttribute('data-corporate', db.settings.corporateTheme || 'unified');
    document.documentElement.toggleAttribute('data-reduce-motion', !!db.settings.reduceMotion);
    const corporate = db.settings.corporateTheme;
    if (window.electronWindow?.saveAppearance) {
      void window.electronWindow.saveAppearance({
        theme: db.settings.theme === 'light' ? 'light' : 'dark',
        corporate: corporate === 'gpi' || corporate === 'ercon' || corporate === 'gps' ? corporate : 'unified',
        reduceMotion: !!db.settings.reduceMotion,
      }).catch(() => { /* Optional visual preferences never interrupt administrative work. */ });
    }
    if (db.settings.theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [db.settings.theme, db.settings.corporateTheme, db.settings.reduceMotion]);

  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const saveRevision = useRef(0);
  const dirty = useRef(false);
  useEffect(() => {
    const revision=++saveRevision.current;
    dirty.current=true; setSaveStatus('Guardando cambios…');
    const persist = async () => {
      const raw=JSON.stringify(db);
      const bridge=window.electronWindow?.database;
      if (bridge) { if(!(await bridge.save(raw))) throw new Error('Guardado no confirmado'); }
      else localStorage.setItem(STORAGE_KEY,raw);
    };
    const task=saveQueue.current.catch(()=>{}).then(persist);
    saveQueue.current=task;
    void task.then(()=>{if(saveRevision.current===revision){dirty.current=false;setSaveStatus('Cambios guardados');}},()=>{if(saveRevision.current===revision)setSaveStatus('ERROR: cambios sin guardar');});
  },[db]);
  useEffect(()=>{
    const protect=(e:BeforeUnloadEvent)=>{if(dirty.current){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',protect);return()=>window.removeEventListener('beforeunload',protect);
  },[]);

  useEffect(() => {
    if (!unlocked || !db.settings.passwordHash || !db.settings.idleMinutes) return;
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => { clearTimeout(timer); timer = setTimeout(() => setUnlocked(false), (db.settings.idleMinutes || 15) * 60000); };
    const events = ['pointerdown','keydown','pointermove'];
    events.forEach(e => window.addEventListener(e, reset, {passive:true})); reset();
    return () => { clearTimeout(timer); events.forEach(e => window.removeEventListener(e, reset)); };
  }, [unlocked, db.settings.passwordHash, db.settings.idleMinutes, setUnlocked]);

  const [holidaysLoading, setHolidaysLoading] = useState<boolean>(false);

  const dbRef = useRef<AppDatabase>(db);
  dbRef.current = db;

  const mutate = useCallback((fn: (draft: AppDatabase) => void) => {
    const draft: AppDatabase = JSON.parse(JSON.stringify(dbRef.current));
    fn(draft);
    dirty.current=true;
    dbRef.current = draft;
    setDb(draft);
  }, []);

  const replaceDb = useCallback((nextRaw: AppDatabase) => {
    const next = normalizeDatabase(validateDatabase(nextRaw));
    dirty.current=true;
    dbRef.current = next;
    setDb(next);
    setUnlocked(!next.settings.passwordHash);
    const active = next.periods.filter((p) => !p.eliminado);
    active.sort(
      (a, b) =>
        a.anio - b.anio ||
        MONTHS.indexOf(a.mes as (typeof MONTHS)[number]) -
          MONTHS.indexOf(b.mes as (typeof MONTHS)[number])
    );
    const last = active[active.length - 1] || null;
    setPid(last ? last.id : null);
    setYear(last ? last.anio : next.years[0] ?? 2026);
  }, []);

  const selectPeriod = useCallback((y: number, periodId: number | null) => {
    setYear(y);
    setPid(periodId);
    setSelectedPayId(null);
  }, []);

  const startTour = useCallback((focusModule: ModuleName | null = null) => {
    setTourStartModule(focusModule);
    setTourOpen(true);
  }, []);

  const toast = useCallback((text: string, tone: ToastItem['tone'] = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  useEffect(()=>{
    let active=true;
    const check=window.electronWindow?.checkUpdates;
    if(check)void check().then(result=>{if(active&&result.state==='available')toast(`Nueva versión ${result.latest} disponible. Consulta Configuración → Actualizaciones.`, 'neutral');},()=>{});
    return()=>{active=false;};
  },[toast]);

  const confirm = useCallback((opts: ConfirmState) => {
    setConfirmState(opts);
  }, []);

  const closeConfirm = useCallback(() => {
    setConfirmState(null);
  }, []);

  const alertError = useCallback((title: string, err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    setErrorModal({ title, message: msg });
  }, []);

  const closeErrorModal = useCallback(() => {
    setErrorModal(null);
  }, []);

  const refreshHolidays = useCallback(
    async (showFeedback = false) => {
      setHolidaysLoading(true);
      try {
        const nowY = new Date().getFullYear();
        const targetYears = Array.from(
          new Set([nowY, nowY + 1, ...dbRef.current.years])
        );
        const res = await syncOfficialHolidays(targetYears);
        if (res.holidays.length > 0) {
          mutate((d) => {
            d.settings.holidays = res.holidays;
            d.settings.holidaysSyncedAt = res.syncedAt;
            d.settings.holidaysSource = res.source;
          });
          if (showFeedback) {
            toast(`Feriados actualizados (${res.source})`);
          }
        }
      } catch {
        if (showFeedback) {
          toast('No se pudo conectar con gob.pe', 'warning');
        }
      } finally {
        setHolidaysLoading(false);
      }
    },
    [mutate, toast]
  );

  const closeAuthPrompt = useCallback(() => {
    setAuthPrompt(null);
  }, []);

  const requestWorkerAuth = useCallback(
    (
      actionLabel: string,
      onAuthorized: (reason?: string) => void | Promise<void>,
      options?: {
        requireReason?: boolean;
        reasonLabel?: string;
        reasonPlaceholder?: string;
      }
    ) => {
      setAuthPrompt({ actionLabel, onAuthorized, options });
    },
    []
  );

  const logLockRef = useRef<Promise<void>>(Promise.resolve());

  const recordWorkerLog = useCallback(
    async (params: {
      accion: string;
      trabajador: string;
      personaId?: string;
      categoria?: WorkerLogCategory;
      motivo?: string;
      empresa?: string;
      detalle: string;
    }): Promise<WorkerSecurityLogEntry> => {
      let created!: WorkerSecurityLogEntry;
      const run = logLockRef.current.then(async () => {
        const now = new Date();
        const localTs = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
          now.getDate()
        ).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(
          now.getMinutes()
        ).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
        const currentLogs = dbRef.current.workerSecurityLogs || [];
        created = await buildChainedLogEntry(currentLogs, {
          id: uid(),
          fecha: localTs,
          ...params,
        });
        mutate((d) => {
          d.workerSecurityLogs = [created, ...(d.workerSecurityLogs || [])].slice(0, 2000);
        });
        await persistVaultLogEntry(created);
        await appendProtectedTxtEntry(created);
      });
      logLockRef.current = run.catch(() => {});
      await run;
      return created;
    },
    [mutate]
  );

  useEffect(() => {
    let active = true;
    void readVaultLogs().then((vaultEntries) => {
      if (!active || vaultEntries.length === 0) return;
      const currentLogs = dbRef.current.workerSecurityLogs || [];
      const existingIds = new Set(currentLogs.map((e) => e.id));
      const missing = vaultEntries.filter((e) => !existingIds.has(e.id));
      if (missing.length > 0) {
        mutate((d) => {
          const merged = [...(d.workerSecurityLogs || []), ...missing].sort((a, b) =>
            b.fecha.localeCompare(a.fecha)
          );
          d.workerSecurityLogs = merged.slice(0, 2000);
        });
      }
    });
    return () => {
      active = false;
    };
  }, [mutate]);

  useEffect(() => {
    void refreshHolidays(false);
  }, [refreshHolidays]);

  return (
    <AppContext.Provider
      value={{
        db,
        mutate,
        replaceDb,
        module,
        setModule,
        company,
        setCompany,
        year,
        setYear,
        pid,
        setPid,
        selectPeriod,
        statusMessage,
        saveStatus,
        notify: setStatusMessage,
        toast,
        toasts,
        confirm,
        confirmState,
        closeConfirm,
        alertError,
        errorModal,
        closeErrorModal,
        recentTrash,
        setRecentTrash,
        payrollColumns,
        setPayrollColumns,
        selectedPayId,
        setSelectedPayId,
        selectedAttendancePayId,
        setSelectedAttendancePayId,
        reviewPayId,
        setReviewPayId,
        reviewQueue,
        setReviewQueue,
        tourOpen,
        setTourOpen,
        tourStartModule,
        startTour,
        commandOpen,
        setCommandOpen,
        newMonthModalOpen,
        setNewMonthModalOpen,
        helpModalOpen,
        setHelpModalOpen,
        shortcutsModalOpen,
        setShortcutsModalOpen,
        unlocked,
        setUnlocked,
        holidaysLoading,
        refreshHolidays,
        authPrompt,
        closeAuthPrompt,
        requestWorkerAuth,
        recordWorkerLog,
        konamiModalOpen,
        setKonamiModalOpen,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
