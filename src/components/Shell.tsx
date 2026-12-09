import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Cake,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  Compass,
  FileScan,
  FileSpreadsheet,
  Folder,
  HelpCircle,
  History,
  Home,
  Keyboard,
  Minus,
  Moon,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Square,
  Sun,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { ModuleName } from '../types';
import { MONTHS } from '../types';
import { useApp } from '../store';
import {
  computeMonthOverview,
  deleteOrRestoreItem,
  deleteYearFolder,
  getUpcomingBirthdays,
  purgeItem,
} from '../services';
import { Button, Modal, StatusBadge } from './UI';
import { CompanyBrandGroup, CompanyLogo, normalizeCompanyKey } from './CompanyLogo';

const GROUPS: {
  title: string;
  items: { name: ModuleName; label: string; icon: React.ComponentType<{ className?: string }> }[];
}[] = [
  {title:'General',items:[{name:'Inicio',label:'Inicio',icon:Home},{name:'Personal',label:'Personal',icon:Users}]},
  {title:'Gestión mensual',items:[{name:'Asistencia',label:'Asistencia',icon:Clock},{name:'Sueldos',label:'Sueldos',icon:Wallet},{name:'Calendario de oficina',label:'Calendario',icon:Calendar},{name:'Lectura de documentos',label:'Documentos',icon:FileScan}]},
  {title:'Consultas',items:[{name:'Historial',label:'Historial',icon:History},{name:'Reportes',label:'Reportes',icon:FileSpreadsheet}]},
  {title:'Sistema',items:[{name:'Configuración',label:'Configuración',icon:Settings}]},
];

const ALL_MODULES = GROUPS.flatMap((g) => g.items.map((i) => i.name));

export function Shell({ children }: { children: React.ReactNode }) {
  const {
    db,
    mutate,
    module,
    setModule,
    company,
    setCompany,
    year,
    pid,
    selectPeriod,
    statusMessage,
    saveStatus,
    notify,
    setNewMonthModalOpen,
    setHelpModalOpen,
    setShortcutsModalOpen,
    setCommandOpen,
    startTour,
    toast,
    confirm,
    alertError,
    setRecentTrash,
  } = useApp();

  const [collapsed, setCollapsed] = useState(false);
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [newYearOpen, setNewYearOpen] = useState(false);
  const [yearInput, setYearInput] = useState(String(year + 1));
  const [deleteMonthTarget, setDeleteMonthTarget] = useState<{
    id: number;
    anio: number;
    mes: string;
    cerrado: number;
  } | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);
  const folderRef = useRef<HTMLDivElement>(null);

  const isElectron = typeof window !== 'undefined' && Boolean(window.electronWindow?.isElectron);

  useEffect(() => {
    const api = window.electronWindow;
    if (!api) return;
    api.isMaximized().then(setIsMaximized).catch(() => {});
    return api.onMaximizedChange(setIsMaximized);
  }, []);

  const activePeriods = useMemo(
    () =>
      db.periods
        .filter((p) => !p.eliminado)
        .sort(
          (a, b) =>
            a.anio - b.anio ||
            MONTHS.indexOf(a.mes as (typeof MONTHS)[number]) -
              MONTHS.indexOf(b.mes as (typeof MONTHS)[number])
        ),
    [db.periods]
  );
  const currentPeriod = activePeriods.find((p) => p.id === pid) || null;
  const currentIdx = currentPeriod ? activePeriods.findIndex((p) => p.id === currentPeriod.id) : -1;

  const companies = useMemo(
    () =>
      Array.from(
        new Set([
          'GPI',
          'ERCON',
          'GPS',
          ...db.pays.filter((p) => !p.eliminado && p.empresa).map((p) => p.empresa),
        ])
      ).sort(),
    [db.pays]
  );

  const years = useMemo(() => {
    const list = Array.from(new Set([...db.years, ...activePeriods.map((p) => p.anio)]));
    if (list.length === 0) list.push(year);
    return list.sort((a, b) => a - b);
  }, [db.years, activePeriods, year]);
  const yearMonths = activePeriods.filter((p) => p.anio === year);

  const overview = useMemo(() => computeMonthOverview(db, pid, company), [db, pid, company]);
  const upcomingBirthdays = useMemo(() => getUpcomingBirthdays(db, new Date(), 3), [db]);

  useEffect(() => {
    if (upcomingBirthdays.length === 0) return;
    const now = new Date();
    const dayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    const storageKey = `gpi_bday_alert_${dayKey}`;
    try {
      if (sessionStorage.getItem(storageKey)) return;
      sessionStorage.setItem(storageKey, '1');
    } catch {
      // Ignore storage error
    }
    const summary = upcomingBirthdays
      .slice(0, 3)
      .map((b) =>
        b.daysLeft === 0
          ? `${b.fullName} (HOY)`
          : b.daysLeft === 1
            ? `${b.fullName} (mañana)`
            : `${b.fullName} (en ${b.daysLeft} días)`
      )
      .join(' · ');
    const msg = `Cumpleaños próximo(s): ${summary}`;
    toast(msg);
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification('Cumpleaños próximo · GPI & ERCON', { body: msg });
      } catch {
        // Ignore browser notification denial
      }
    }
  }, [upcomingBirthdays, toast]);

  const badgeCount = (name: ModuleName): number => {
    if (name === 'Sueldos') return overview.invalid.length;
    if (name === 'Asistencia') return overview.attendancePending.length;
    if (name === 'Lectura de documentos') return overview.documentsPending.length;
    if (name === 'Calendario de oficina') return upcomingBirthdays.length;
    return 0;
  };

  const handleDeleteYear = (targetYear: number) => {
    const ms = activePeriods.filter((p) => p.anio === targetYear);
    if (ms.some((p) => p.cerrado)) {
      alertError(
        'Eliminar año',
        `El año ${targetYear} tiene meses cerrados. Reábrelos antes de eliminar la carpeta.`
      );
      return;
    }
    setFoldersOpen(false);
    confirm({
      title: `Eliminar año ${targetYear}`,
      message:
        ms.length > 0
          ? `¿Eliminar el año ${targetYear} junto con ${ms.length} mes(es) y todos sus registros? Esta acción no se puede deshacer.`
          : `¿Eliminar la carpeta vacía del año ${targetYear}?`,
      danger: true,
      onConfirm: () => {
        try {
          mutate((d) => {
            deleteYearFolder(d, targetYear);
          });
          if (year === targetYear || (currentPeriod && currentPeriod.anio === targetYear)) {
            const remainingPeriods = activePeriods.filter((p) => p.anio !== targetYear);
            const remainingYears = years.filter((y) => y !== targetYear);
            if (remainingPeriods.length > 0) {
              const latest = remainingPeriods[remainingPeriods.length - 1];
              selectPeriod(latest.anio, latest.id);
            } else if (remainingYears.length > 0) {
              selectPeriod(remainingYears[remainingYears.length - 1], null);
            } else {
              selectPeriod(new Date().getFullYear(), null);
            }
          }
          toast(`Año ${targetYear} eliminado`);
        } catch (err) {
          alertError('Eliminar año', err);
        }
      },
    });
  };

  const switchAfterRemovingMonth = (removedId: number, removedYear: number) => {
    if (pid !== removedId) return;
    const remaining = activePeriods.filter((p) => p.id !== removedId);
    const sameYear = remaining.find((p) => p.anio === removedYear);
    if (sameYear) {
      selectPeriod(sameYear.anio, sameYear.id);
    } else if (remaining.length > 0) {
      const latest = remaining[remaining.length - 1];
      selectPeriod(latest.anio, latest.id);
    } else {
      selectPeriod(removedYear, null);
    }
  };

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (folderRef.current && !folderRef.current.contains(e.target as Node)) {
        setFoldersOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    const periodLabel = currentPeriod ? `${currentPeriod.mes} ${currentPeriod.anio}` : `${year} · Sin mes`;
    if (module === 'Historial') {
      notify(`Historial · ${company} · Todos los periodos`);
    } else if (module === 'Personal') {
      notify(`Personal · Fichas permanentes · ${periodLabel}`);
    } else if (module === 'Papelera') {
      notify('Papelera · Registros retirados de todos los periodos');
    } else {
      notify(`${module} · ${company} · ${periodLabel}`);
    }
  }, [module, company, currentPeriod, year, notify]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault();
        setHelpModalOpen(true);
      } else if (e.ctrlKey && e.key >= '1' && e.key <= '9') {
        const idx = Number(e.key) - 1;
        if (ALL_MODULES[idx]) {
          e.preventDefault();
          setModule(ALL_MODULES[idx]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setHelpModalOpen, setModule]);

  const badgeInfo: { text: string; tone: 'neutral' | 'success' } = !currentPeriod
    ? { text: 'Sin mes', tone: 'neutral' }
    : currentPeriod.cerrado
      ? { text: 'Cerrado', tone: 'neutral' }
      : { text: 'Abierto', tone: 'success' };

  return (
    <div className="gpi-workspace flex h-screen w-screen overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      {/* Sidebar */}
      <aside
        style={{ width: collapsed ? 68 : 244 }}
        className="gpi-rail shrink-0 flex flex-col bg-[var(--surface)] border-r border-[var(--border)] select-none transition-[width] duration-250 ease-[cubic-bezier(0.16,1,0.3,1)]"
      >
        <div
          className={`min-h-[76px] px-3 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2 ${
            isElectron ? 'app-drag' : ''
          }`}
        >
          {!collapsed ? (
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {normalizeCompanyKey(company) ? (
                <CompanyLogo company={company} size="sidebar" />
              ) : (
                <CompanyBrandGroup size="sidebar" />
              )}
            </div>
          ) : normalizeCompanyKey(company) ? (
            <CompanyLogo company={company} size="sm" className="mx-auto" />
          ) : (
            <CompanyLogo company="GPI" size="sm" className="mx-auto" />
          )}
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              title="Contraer barra lateral"
              className="app-no-drag p-1 text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] rounded-[5px] cursor-pointer shrink-0"
            >
              <ChevronsLeft className="w-4 h-4" />
            </button>
          )}
        </div>

        {collapsed && (
          <div className="px-2 pt-2">
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              title="Expandir barra lateral"
              className="w-full flex items-center justify-center py-1.5 text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] rounded-[6px] cursor-pointer"
            >
              <ChevronsRight className="w-4 h-4" />
            </button>
          </div>
        )}

        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
          {GROUPS.map((group) => (
            <div key={group.title}>
              {!collapsed && (
                <div className="px-2.5 pb-1.5 text-[11px] font-medium text-[var(--muted)]">
                  {group.title}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = module === item.name || (module === 'Descuentos y horas extras' && item.name === 'Sueldos') || (module === 'Papelera' && item.name === 'Configuración');
                  const count = badgeCount(item.name);
                  return (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() => setModule(item.name)}
                      title={item.name}
                      aria-current={module === item.name ? 'page' : undefined}
                      className={`gpi-nav-item w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[6px] text-[13px] cursor-pointer transition-colors duration-150 ${
                        active
                          ? 'bg-[var(--primary-soft)] text-[var(--primary)] font-semibold'
                          : 'text-[var(--text)] hover:bg-[var(--hover)] font-medium'
                      } ${collapsed ? 'justify-center px-0' : ''}`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
                          }`}
                        />
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </span>
                      {!collapsed && count > 0 && (
                        <span
                          className={`inline-flex items-center gap-1 font-mono tabular-nums text-[11px] font-semibold shrink-0 ${
                            item.name === 'Calendario de oficina' ? 'text-amber-400' : 'text-[var(--warning)]'
                          }`}
                          title={
                            item.name === 'Calendario de oficina'
                              ? 'Cumpleaños en los próximos 3 días'
                              : undefined
                          }
                        >
                          {item.name === 'Calendario de oficina' && <Cake className="w-3 h-3" />}
                          <span>{count}</span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Sidebar Utility Footer */}
        <div className="p-2.5 border-t border-[var(--border)] space-y-1">
          <button
            type="button"
            onClick={() => startTour(null)}
            title="Abrir guía interactiva"
            className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-[6px] text-[12.5px] font-medium text-[var(--primary)] hover:bg-[var(--primary-soft)] cursor-pointer ${
              collapsed ? 'justify-center px-0' : ''
            }`}
          >
            <Compass className="w-4 h-4 shrink-0" />
            {!collapsed && <span className="truncate">Guía interactiva</span>}
          </button>
          <button
            type="button"
            onClick={() =>
              mutate((d) => {
                d.settings.theme = d.settings.theme === 'dark' ? 'light' : 'dark';
              })
            }
            title="Cambiar entre modo Claro y Oscuro"
            className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-[6px] text-[12.5px] font-medium text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] cursor-pointer ${
              collapsed ? 'justify-center px-0' : ''
            }`}
          >
            {db.settings.theme === 'dark' ? (
              <Sun className="w-4 h-4 shrink-0" />
            ) : (
              <Moon className="w-4 h-4 shrink-0" />
            )}
            {!collapsed && (
              <span className="truncate">
                {db.settings.theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}
              </span>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Clean Single-Row Top Bar */}
        <header
          id="app-header"
          className={`gpi-header shrink-0 h-12 bg-[var(--surface)] border-b border-[var(--border)] px-4 flex items-center justify-between gap-4 ${
            isElectron ? 'app-drag' : ''
          }`}
        >
          {/* Context Zone */}
          <div data-tour="header-context" className="app-no-drag flex items-center gap-2 min-w-0">
            <select
              aria-label="Empresa"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              title={
                db.settings.hoverHelp
                  ? 'Filtra todo el programa por empresa.'
                  : undefined
              }
              className="bg-[var(--surface-subtle)] text-[var(--text)] border border-[var(--border)] rounded-[6px] px-2.5 py-1 text-[12.5px] font-medium outline-none focus:border-[var(--primary)] cursor-pointer"
            >
              <option value="Todas">Todas las empresas</option>
              {companies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <span className="text-[var(--border-strong)] select-none">/</span>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={currentIdx <= 0}
                onClick={() => {
                  const prev = activePeriods[currentIdx - 1];
                  if (prev) selectPeriod(prev.anio, prev.id);
                }}
                title="Mes anterior"
                className="p-1 rounded-[5px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] disabled:opacity-35 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>

              <select
                aria-label="Año"
                value={String(year)}
                onChange={(e) => {
                  const nextYear = Number(e.target.value);
                  const firstOfYear = activePeriods.find((p) => p.anio === nextYear);
                  selectPeriod(nextYear, firstOfYear ? firstOfYear.id : null);
                }}
                className="bg-[var(--surface-subtle)] text-[var(--text)] border border-[var(--border)] rounded-[6px] px-2 py-1 text-[12.5px] font-mono tabular-nums outline-none focus:border-[var(--primary)] cursor-pointer"
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>

              <select
                aria-label="Mes"
                value={currentPeriod ? currentPeriod.mes : 'Sin mes'}
                onChange={(e) => {
                  const chosen = activePeriods.find(
                    (p) => p.anio === year && p.mes === e.target.value
                  );
                  selectPeriod(year, chosen ? chosen.id : null);
                }}
                className="bg-[var(--surface-subtle)] text-[var(--text)] border border-[var(--border)] rounded-[6px] px-2.5 py-1 text-[12.5px] font-medium outline-none focus:border-[var(--primary)] cursor-pointer"
              >
                <option value="Sin mes">Sin mes</option>
                {yearMonths.map((p) => (
                  <option key={p.id} value={p.mes}>
                    {p.mes}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={currentIdx < 0 || currentIdx >= activePeriods.length - 1}
                onClick={() => {
                  const next = activePeriods[currentIdx + 1];
                  if (next) selectPeriod(next.anio, next.id);
                }}
                title="Mes siguiente"
                className="p-1 rounded-[5px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] disabled:opacity-35 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="hidden sm:flex items-center pl-1">
              <StatusBadge text={badgeInfo.text} tone={badgeInfo.tone} />
            </div>

            {/* Carpetas Dropdown */}
            <div className="relative hidden md:block" ref={folderRef}>
              <Button size="sm" onClick={() => setFoldersOpen((o) => !o)}>
                <Folder className="w-3.5 h-3.5" />
                <span>Carpetas</span>
                <ChevronDown className="w-3 h-3" />
              </Button>
              {foldersOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-60 bg-[var(--surface)] border border-[var(--border-strong)] rounded-[8px] shadow-xl z-40 py-1.5 text-[12.5px]">
                  <button
                    type="button"
                    onClick={() => {
                      setFoldersOpen(false);
                      setYearInput(String(year + 1));
                      setNewYearOpen(true);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[var(--hover)] cursor-pointer font-medium"
                  >
                    + Crear carpeta de año...
                  </button>
                  <div className="my-1 border-t border-[var(--border)]" />
                  <div className="max-h-64 overflow-y-auto px-1">
                    {years.map((y) => {
                      const ms = activePeriods.filter((p) => p.anio === y);
                      return (
                        <div key={y} className="py-0.5">
                          <div className="flex items-center gap-1 px-1 rounded-[4px] hover:bg-[var(--hover)] group">
                            <button
                              type="button"
                              onClick={() => {
                                selectPeriod(y, ms[0]?.id ?? null);
                                setFoldersOpen(false);
                              }}
                              className="flex-1 text-left px-1 py-1 font-semibold font-mono text-[11.5px] text-[var(--muted)] cursor-pointer"
                            >
                              {y}
                            </button>
                            <button
                              type="button"
                              title={`Eliminar año ${y}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteYear(y);
                              }}
                              className="p-1 text-[var(--muted)] hover:text-[var(--danger)] rounded-[4px] cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                          {ms.map((p) => (
                            <div
                              key={p.id}
                              className={`flex items-center gap-1 rounded-[4px] hover:bg-[var(--hover)] pr-1 ${
                                p.id === pid ? 'bg-[var(--primary-soft)] text-[var(--primary)] font-semibold' : ''
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  selectPeriod(y, p.id);
                                  setFoldersOpen(false);
                                }}
                                className="flex-1 text-left pl-4 pr-1 py-1 cursor-pointer flex items-center justify-between min-w-0"
                              >
                                <span className="truncate">{p.mes}</span>
                                {Boolean(p.cerrado) && (
                                  <span className="text-[11px] text-[var(--muted)] shrink-0 ml-1">
                                    Cerrado
                                  </span>
                                )}
                              </button>
                              <button
                                type="button"
                                title={`Eliminar ${p.mes} ${y}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setFoldersOpen(false);
                                  setDeleteMonthTarget({
                                    id: p.id,
                                    anio: y,
                                    mes: p.mes,
                                    cerrado: p.cerrado,
                                  });
                                }}
                                className="p-1 text-[var(--muted)] hover:text-[var(--danger)] rounded-[4px] cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <Button size="sm" onClick={() => setNewMonthModalOpen(true)}>
              <Plus className="w-3.5 h-3.5" />
              <span>Mes</span>
            </Button>
          </div>

          {/* Right Action & Window Controls */}
          <div className="app-no-drag flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-tour="header-command"
              onClick={() => setCommandOpen(true)}
              className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1 bg-[var(--surface-subtle)] hover:bg-[var(--hover)] border border-[var(--border)] rounded-[6px] text-[12px] text-[var(--muted)] cursor-pointer transition-colors"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Buscar o ir...</span>
              <span className="font-mono text-[11px] border border-[var(--border)] bg-[var(--surface)] px-1 rounded-[3px]">
                Ctrl+K
              </span>
            </button>

            <Button size="sm" kind="ghost" onClick={() => setHelpModalOpen(true)} title="Ayuda (F1)">
              <HelpCircle className="w-4 h-4" />
              <span className="hidden lg:inline">Ayuda</span>
            </Button>

            {isElectron && (
              <div className="flex items-center gap-0.5 pl-2 ml-1 border-l border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => window.electronWindow?.minimize()}
                  title="Minimizar"
                  className="p-1.5 rounded-[5px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => window.electronWindow?.maximizeToggle()}
                  title={isMaximized ? 'Restaurar' : 'Maximizar'}
                  className="p-1.5 rounded-[5px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] cursor-pointer"
                >
                  <Square className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => window.electronWindow?.close()}
                  title="Cerrar"
                  className="p-1.5 rounded-[5px] text-[var(--muted)] hover:text-white hover:bg-[#dc2626] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Workspace Body */}
        <main className="flex-1 overflow-y-auto px-5 py-4 flex flex-col min-h-0">
          <div
            key={module}
            className="w-full max-w-[1380px] mx-auto flex-1 flex flex-col min-h-0 anim-view"
          >
            {children}
          </div>
        </main>

        {/* Quiet Footer */}
        <footer className="shrink-0 bg-[var(--surface)] border-t border-[var(--border)] px-4 py-1.5 flex items-center justify-between text-[12px] text-[var(--muted)]">
          <div className="truncate pr-4">{statusMessage} · <span className={saveStatus.startsWith('ERROR') ? 'text-[var(--danger)]' : 'text-[var(--muted)]'} role="status">{saveStatus}</span></div>
          <div className="flex items-center gap-2 shrink-0">
            <Button size="sm" kind="ghost" onClick={() => setShortcutsModalOpen(true)}>
              <Keyboard className="w-3.5 h-3.5" />
              <span>Atajos</span>
            </Button>
          </div>
        </footer>
      </div>

      {/* Create Year Modal */}
      <Modal
        open={newYearOpen}
        onClose={() => setNewYearOpen(false)}
        title="Nueva carpeta de año"
        maxWidth="max-w-xs"
        footer={
          <>
            <Button onClick={() => setNewYearOpen(false)}>Cancelar</Button>
            <Button
              kind="primary"
              onClick={() => {
                const y = Number(yearInput);
                if (!Number.isInteger(y) || y < 1900 || y > 9999) {
                  alertError('Nuevo año', 'Ingresa un año válido (1900–9999)');
                  return;
                }
                mutate((d) => {
                  if (!d.years.includes(y)) d.years.push(y);
                });
                selectPeriod(y, null);
                setNewYearOpen(false);
                toast(`Año ${y} creado correctamente`);
              }}
            >
              Crear año
            </Button>
          </>
        }
      >
        <input
          type="number"
          min={1900}
          max={9999}
          value={yearInput}
          onChange={(e) => setYearInput(e.target.value)}
          className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 text-[13px] font-mono"
        />
      </Modal>

      {/* Delete Month Modal */}
      <Modal
        open={Boolean(deleteMonthTarget)}
        onClose={() => setDeleteMonthTarget(null)}
        title={
          deleteMonthTarget
            ? `Eliminar ${deleteMonthTarget.mes} ${deleteMonthTarget.anio}`
            : 'Eliminar mes'
        }
        maxWidth="max-w-md"
        footer={
          deleteMonthTarget ? (
            <>
              <Button onClick={() => setDeleteMonthTarget(null)}>Cancelar</Button>
              <Button
                disabled={Boolean(deleteMonthTarget.cerrado)}
                onClick={() => {
                  const target = deleteMonthTarget;
                  try {
                    mutate((d) => {
                      deleteOrRestoreItem(d, 'periodos', String(target.id), false);
                    });
                    setRecentTrash([{ table: 'periodos', id: String(target.id) }]);
                    switchAfterRemovingMonth(target.id, target.anio);
                    setDeleteMonthTarget(null);
                    toast(`${target.mes} ${target.anio} enviado a Papelera`);
                  } catch (err) {
                    alertError('Archivar mes', err);
                  }
                }}
              >
                Enviar a Papelera
              </Button>
              <Button
                kind="danger"
                disabled={Boolean(deleteMonthTarget.cerrado)}
                onClick={() => {
                  const target = deleteMonthTarget;
                  try {
                    mutate((d) => {
                      purgeItem(d, 'periodos', String(target.id));
                    });
                    switchAfterRemovingMonth(target.id, target.anio);
                    setDeleteMonthTarget(null);
                    toast(`${target.mes} ${target.anio} eliminado definitivamente`);
                  } catch (err) {
                    alertError('Eliminar mes', err);
                  }
                }}
              >
                Eliminar definitivamente
              </Button>
            </>
          ) : null
        }
      >
        {deleteMonthTarget && (
          <div className="space-y-2.5 text-[13px]">
            <p className="text-[var(--muted)]">
              Este mes contiene{' '}
              <strong className="text-[var(--text)]">
                {db.pays.filter((x) => x.periodo === deleteMonthTarget.id && !x.eliminado).length}
              </strong>{' '}
              vínculos de sueldo y{' '}
              <strong className="text-[var(--text)]">
                {db.documents.filter((x) => x.periodo === deleteMonthTarget.id && !x.eliminado).length}
              </strong>{' '}
              documentos activos.
            </p>
            {deleteMonthTarget.cerrado ? (
              <p className="text-[var(--warning)] text-[12.5px]">
                El mes está cerrado. Reábrelo primero desde Configuración si deseas archivarlo o eliminarlo.
              </p>
            ) : (
              <p className="text-[var(--muted)] text-[12px]">
                Puedes enviarlo a Papelera para poder restaurarlo más adelante, o eliminarlo de forma permanente.
              </p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
