import React, { useEffect, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Compass, X } from 'lucide-react';
import type { ModuleName } from '../types';
import { useApp } from '../store';
import { Button } from './UI';

interface TourStep {
  module: ModuleName;
  target: string;
  title: string;
  body: string;
  tip: string;
}

const STEPS: TourStep[] = [
  {
    module: 'Inicio',
    target: 'header-context',
    title: 'Contexto de trabajo',
    body: 'Aquí eliges la Empresa, el Año y el Mes activo. Toda la aplicación se filtra automáticamente según esta barra superior.',
    tip: 'Usa las flechas junto al mes para moverte rápido o pulsa + Mes para abrir uno nuevo.',
  },
  {
    module: 'Inicio',
    target: 'header-command',
    title: 'Buscador rápido (Ctrl + K)',
    body: 'Encuentra a cualquier trabajador, salta entre módulos o ejecuta acciones frecuentes sin recorrer menús.',
    tip: 'Pulsa Ctrl + K en cualquier pantalla para abrirlo al instante.',
  },
  {
    module: 'Inicio',
    target: 'inicio-next-action',
    title: 'Siguiente paso recomendado',
    body: 'El sistema analiza el mes seleccionado y te muestra exactamente qué tarea conviene hacer primero.',
    tip: 'Haz clic en el botón principal para ir directo a los registros pendientes.',
  },
  {
    module: 'Inicio',
    target: 'inicio-flow',
    title: 'Flujo del mes en 6 etapas',
    body: 'Visualiza el progreso completo desde Importar hasta Cerrar el periodo. Cada bloque muestra su estado real.',
    tip: 'Haz clic en cualquier etapa para abrir la pantalla correspondiente.',
  },
  {
    module: 'Sueldos',
    target: 'sueldos-filters',
    title: 'Filtros instantáneos por estado',
    body: 'En lugar de buscar entre menús, filtra con un clic por Por revisar, Listos para pagar, Pagados o Sin importe.',
    tip: 'También puedes buscar por apellido, DNI, proyecto o cargo en tiempo real.',
  },
  {
    module: 'Sueldos',
    target: 'sueldos-inspector',
    title: 'Inspector de acciones directas',
    body: 'Al seleccionar un trabajador ves el desglose completo y los botones principales (Revisar, Calcular, Validar o Pagar) en un solo lugar.',
    tip: 'Si editas sueldo, proyecto o cargo, el importe pasa a Por revisar por seguridad.',
  },
  {
    module: 'Personal',
    target: 'personal-actions',
    title: 'Una sola ficha por persona',
    body: 'Guarda los datos permanentes una vez. Un mismo trabajador puede tener varios vínculos en el mes (Planilla y RH) sin duplicarse.',
    tip: 'Haz doble clic sobre cualquier fila para abrir su ficha completa.',
  },
  {
    module: 'Lectura de documentos',
    target: 'docs-upload',
    title: 'Carga y revisión biométrica',
    body: 'Arrastra capturas o PDF, asócialos al vínculo y abre Revisar / OCR para validar marcas antes de enviarlas a Asistencia.',
    tip: 'Nada se descuenta automáticamente hasta que apruebes las jornadas en Asistencia.',
  },
  {
    module: 'Asistencia',
    target: 'asistencia-grid',
    title: 'Calendario visual con plantillas',
    body: 'Pulsa cualquier día del calendario para registrar marcas con plantillas de 8h o 4h y cálculo en vivo de minutos.',
    tip: 'Usa "Aprobar completas" para validar en lote todas las jornadas listas.',
  },
  {
    module: 'Configuración',
    target: 'config-panel',
    title: 'Apariencia, respaldo y cierre',
    body: 'Alterna entre modo Claro y Oscuro, exporta respaldos JSON, configura contraseña local o cierra el mes terminado.',
    tip: 'Puedes volver a abrir esta guía en cualquier momento con F1.',
  },
];

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function GuidedTour() {
  const { tourOpen, setTourOpen, tourStartModule, setModule } = useApp();
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [viewport, setViewport] = useState(() => ({
    vw: typeof window !== 'undefined' ? document.documentElement.clientWidth || window.innerWidth : 1280,
    vh: typeof window !== 'undefined' ? document.documentElement.clientHeight || window.innerHeight : 800,
  }));
  const [cardHeight, setCardHeight] = useState(268);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!tourOpen) return;
    const startIdx = tourStartModule
      ? Math.max(0, STEPS.findIndex((s) => s.module === tourStartModule))
      : 0;
    setIndex(startIdx);
    setModule(STEPS[startIdx].module);
  }, [tourOpen, tourStartModule, setModule]);

  const measure = useCallback(() => {
    if (!tourOpen) return;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    setViewport({ vw, vh });
    if (cardRef.current) {
      const h = cardRef.current.offsetHeight;
      if (h > 0) setCardHeight(h);
    }
    const step = STEPS[index];
    if (!step) return;
    const el = document.querySelector(`[data-tour="${step.target}"]`) as HTMLElement | null;
    if (!el) {
      setRect(null);
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) {
      setRect(null);
      return;
    }
    setRect({
      top: r.top,
      left: r.left,
      width: r.width,
      height: r.height,
    });
  }, [tourOpen, index]);

  useEffect(() => {
    if (!tourOpen) return;
    measure();
    const t1 = window.setTimeout(measure, 70);
    const t2 = window.setTimeout(measure, 250);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [tourOpen, index, measure]);

  const go = useCallback(
    (nextIndex: number) => {
      if (nextIndex >= STEPS.length) {
        setTourOpen(false);
        return;
      }
      if (nextIndex < 0) return;
      setIndex(nextIndex);
      setModule(STEPS[nextIndex].module);
    },
    [setModule, setTourOpen]
  );

  useEffect(() => {
    if (!tourOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setTourOpen(false);
      } else if (e.key === 'ArrowRight') {
        go(index + 1);
      } else if (e.key === 'ArrowLeft') {
        go(index - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tourOpen, index, go, setTourOpen]);

  if (!tourOpen) return null;

  const step = STEPS[index];
  const pad = 6;
  const margin = 16;
  const { vw, vh } = viewport;
  const cardW = Math.min(368, Math.max(240, vw - margin * 2));
  const estH = Math.min(cardHeight || 268, vh - margin * 2);

  const clampX = (x: number) => Math.max(margin, Math.min(x, vw - cardW - margin));
  const clampY = (y: number) => Math.max(margin, Math.min(y, vh - estH - margin));

  // Smart popover placement guaranteed inside viewport bounds
  let cardTop = Math.round((vh - estH) / 2);
  let cardLeft = Math.round((vw - cardW) / 2);

  if (rect) {
    const spaceBelow = vh - (rect.top + rect.height + pad);
    const spaceAbove = rect.top - pad;
    const spaceRight = vw - (rect.left + rect.width + pad);
    const spaceLeft = rect.left - pad;
    const targetRightAlignedLeft = rect.left + rect.width - cardW;

    if (spaceBelow >= estH + 14) {
      cardTop = clampY(rect.top + rect.height + pad + 10);
      cardLeft =
        rect.left + cardW > vw - margin
          ? clampX(targetRightAlignedLeft)
          : clampX(rect.left);
    } else if (spaceAbove >= estH + 14) {
      cardTop = clampY(rect.top - pad - estH - 10);
      cardLeft =
        rect.left + cardW > vw - margin
          ? clampX(targetRightAlignedLeft)
          : clampX(rect.left);
    } else if (spaceRight >= cardW + 18) {
      cardTop = clampY(rect.top);
      cardLeft = clampX(rect.left + rect.width + pad + 12);
    } else if (spaceLeft >= cardW + 18) {
      cardTop = clampY(rect.top);
      cardLeft = clampX(rect.left - pad - cardW - 12);
    } else {
      cardTop = clampY((vh - estH) / 2);
      cardLeft = clampX((vw - cardW) / 2);
    }
  }

  const content = (
    <div className="fixed inset-0 z-[75] pointer-events-auto anim-fade">
      {/* SVG Spotlight Overlay */}
      <svg
        className="fixed inset-0 w-full h-full pointer-events-auto"
        onClick={() => setTourOpen(false)}
      >
        <defs>
          <mask id="app-tour-mask">
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {rect && (
              <rect
                x={Math.max(0, rect.left - pad)}
                y={Math.max(0, rect.top - pad)}
                width={Math.min(vw, rect.width + pad * 2)}
                height={Math.min(vh, rect.height + pad * 2)}
                rx="8"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(15, 23, 42, 0.48)"
          mask="url(#app-tour-mask)"
        />
      </svg>

      {/* Spotlight Focus Ring */}
      {rect && (
        <div
          style={{
            top: Math.max(2, rect.top - pad),
            left: Math.max(2, rect.left - pad),
            width: Math.min(vw - 4, rect.width + pad * 2),
            height: Math.min(vh - 4, rect.height + pad * 2),
          }}
          className="fixed rounded-[8px] border-2 border-[var(--primary)] pointer-events-none transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
        />
      )}

      {/* Anchored Guide Card */}
      <div
        ref={cardRef}
        style={{ top: cardTop, left: cardLeft, width: cardW, maxWidth: 'calc(100vw - 32px)' }}
        onClick={(e) => e.stopPropagation()}
        className="fixed transition-[top,left] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
      >
        <div className="bg-[var(--surface)] text-[var(--text)] border border-[var(--border-strong)] rounded-[8px] shadow-2xl p-4 anim-modal">
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--primary)]">
            <Compass className="w-3.5 h-3.5" />
            <span>Guía interactiva</span>
            <span className="text-[var(--muted)] font-normal">·</span>
            <span className="text-[var(--muted)] font-mono tabular-nums">
              {String(index + 1).padStart(2, '0')} / {String(STEPS.length).padStart(2, '0')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTourOpen(false)}
            className="p-1 text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] rounded-[4px] cursor-pointer"
            aria-label="Cerrar guía"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Clickable step segments */}
        <div className="grid grid-cols-10 gap-1 mb-3">
          {STEPS.map((s, i) => (
            <button
              key={s.target}
              type="button"
              onClick={() => go(i)}
              title={`${i + 1}. ${s.title}`}
              className={`h-1.5 rounded-[2px] cursor-pointer transition-colors ${
                i <= index ? 'bg-[var(--primary)]' : 'bg-[var(--button)] hover:bg-[var(--border-strong)]'
              }`}
            />
          ))}
        </div>

        <div className="text-[11.5px] text-[var(--muted)] mb-0.5">
          Pantalla: <span className="font-medium text-[var(--text)]">{step.module}</span>
        </div>
        <h3 className="text-[15.5px] font-semibold tracking-tight mb-1.5">{step.title}</h3>
        <p className="text-[13px] leading-relaxed text-[var(--text)] mb-2">{step.body}</p>
        <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[6px] px-2.5 py-2 text-[12px] text-[var(--muted)] mb-3.5">
          {step.tip}
        </div>

        <div className="flex items-center justify-between pt-1">
          <Button size="sm" kind="ghost" onClick={() => setTourOpen(false)}>
            Cerrar
          </Button>
          <div className="flex items-center gap-1.5">
            <Button size="sm" disabled={index === 0} onClick={() => go(index - 1)}>
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Anterior</span>
            </Button>
            <Button size="sm" kind="primary" onClick={() => go(index + 1)}>
              <span>{index === STEPS.length - 1 ? 'Finalizar' : 'Siguiente'}</span>
              {index < STEPS.length - 1 && <ChevronRight className="w-3.5 h-3.5" />}
            </Button>
          </div>
        </div>
        </div>
      </div>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
