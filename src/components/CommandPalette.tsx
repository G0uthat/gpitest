import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Calendar,
  Clock,
  Compass,
  FileScan,
  FileSpreadsheet,
  History,
  Home,
  Moon,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import type { ModuleName } from '../types';
import { useApp } from '../store';

interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
}

export function CommandPalette() {
  const {
    db,
    mutate,
    pid,
    commandOpen,
    setCommandOpen,
    setModule,
    setSelectedPayId,
    setNewMonthModalOpen,
    startTour,
  } = useApp();

  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((o) => !o);
      } else if (e.key === 'Escape' && commandOpen) {
        setCommandOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commandOpen, setCommandOpen]);

  useEffect(() => {
    if (commandOpen) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [commandOpen]);

  const items = useMemo<CommandItem[]>(() => {
    const navItems: { module: ModuleName; label: string; hint: string; icon: React.ComponentType<{ className?: string }> }[] = [
      { module: 'Inicio', label: 'Ir a Inicio', hint: 'Resumen y flujo del mes', icon: Home },
      { module: 'Sueldos', label: 'Ir a Sueldos', hint: 'Liquidar, validar y pagar', icon: Wallet },
      { module: 'Personal', label: 'Ir a Personal', hint: 'Fichas permanentes', icon: Users },
      { module: 'Asistencia', label: 'Ir a Asistencia', hint: 'Calendario y aprobación', icon: Clock },
      { module: 'Lectura de documentos', label: 'Ir a Documentos', hint: 'Capturas y OCR', icon: FileScan },
      { module: 'Descuentos y horas extras', label: 'Ir a Descuentos y extras', hint: 'Faltas, adelantos y horas', icon: SlidersHorizontal },
      { module: 'Calendario de oficina', label: 'Ir a Calendario de oficina', hint: 'Eventos y cumpleaños', icon: Calendar },
      { module: 'Historial', label: 'Ir a Historial', hint: 'Todos los periodos', icon: History },
      { module: 'Reportes', label: 'Ir a Reportes', hint: 'Exportar XLSX, CSV y PDF', icon: FileSpreadsheet },
      { module: 'Papelera', label: 'Ir a Papelera', hint: 'Recuperar eliminados', icon: Trash2 },
      { module: 'Configuración', label: 'Ir a Configuración', hint: 'Tema, cierres y respaldos', icon: Settings },
    ];

    const actions: CommandItem[] = [
      {
        id: 'act-tour',
        group: 'Acciones rápidas',
        label: 'Abrir guía interactiva',
        hint: 'Recorrido paso a paso',
        icon: Compass,
        run: () => startTour(null),
      },
      {
        id: 'act-new-month',
        group: 'Acciones rápidas',
        label: 'Crear nuevo mes',
        hint: 'Abrir carpeta mensual o copiar vínculos',
        icon: Plus,
        run: () => setNewMonthModalOpen(true),
      },
      {
        id: 'act-theme',
        group: 'Acciones rápidas',
        label:
          db.settings.theme === 'dark'
            ? 'Cambiar a tema Claro'
            : 'Cambiar a tema Oscuro',
        hint: 'Apariencia inmediata',
        icon: db.settings.theme === 'dark' ? Sun : Moon,
        run: () =>
          mutate((d) => {
            d.settings.theme = d.settings.theme === 'dark' ? 'light' : 'dark';
          }),
      },
      ...navItems.map((n) => ({
        id: `nav-${n.module}`,
        group: 'Pantallas',
        label: n.label,
        hint: n.hint,
        icon: n.icon,
        run: () => setModule(n.module),
      })),
    ];

    const periodPays = db.pays.filter((p) => !p.eliminado && p.periodo === pid);
    for (const p of periodPays) {
      const person = db.people.find((t) => t.id === p.persona);
      if (!person) continue;
      actions.push({
        id: `pay-${p.id}`,
        group: 'Trabajadores del mes',
        label: `${person.apellidos} ${person.nombres}`,
        hint: `${p.empresa} · ${p.regimen} · ${p.estado}`,
        icon: Users,
        run: () => {
          setSelectedPayId(p.id);
          setModule('Sueldos');
        },
      });
    }

    const q = query.trim().toLowerCase();
    if (!q) return actions.slice(0, 14);
    return actions
      .filter(
        (it) =>
          it.label.toLowerCase().includes(q) ||
          it.hint.toLowerCase().includes(q) ||
          it.group.toLowerCase().includes(q)
      )
      .slice(0, 14);
  }, [db, pid, query, mutate, setModule, setNewMonthModalOpen, setSelectedPayId, startTour]);

  if (!commandOpen) return null;

  const execute = (item: CommandItem) => {
    setCommandOpen(false);
    item.run();
  };

  const content = (
    <div
      className="fixed inset-0 z-[65] flex items-start justify-center bg-black/45 pt-[12vh] p-4 anim-fade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setCommandOpen(false);
      }}
    >
      <div className="w-full max-w-xl bg-[var(--surface)] border border-[var(--border-strong)] rounded-[8px] shadow-2xl overflow-hidden anim-modal">
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 border-b border-[var(--border)]">
          <Search className="w-4 h-4 text-[var(--muted)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && items[activeIdx]) {
                e.preventDefault();
                execute(items[activeIdx]);
              }
            }}
            placeholder="Buscar trabajador, ir a módulo o ejecutar acción..."
            className="w-full bg-transparent text-[13.5px] text-[var(--text)] outline-none placeholder:text-[var(--muted)]"
          />
          <span className="font-mono text-[11px] text-[var(--muted)] border border-[var(--border)] rounded-[4px] px-1.5 py-0.5 shrink-0">
            Esc
          </span>
        </div>

        <div className="max-h-[360px] overflow-y-auto py-1.5">
          {items.length === 0 ? (
            <div className="px-4 py-6 text-center text-[13px] text-[var(--muted)]">
              Sin resultados para "{query}".
            </div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const selected = idx === activeIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => execute(item)}
                  className={`w-full flex items-center justify-between gap-3 px-3.5 py-2 text-left cursor-pointer ${
                    selected ? 'bg-[var(--selected)]' : 'hover:bg-[var(--hover)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 text-[var(--muted)] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium truncate">{item.label}</div>
                      <div className="text-[11.5px] text-[var(--muted)] truncate">
                        {item.group} · {item.hint}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
