import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Clock, Compass, Minus, X } from 'lucide-react';
import type { Tone } from '../services';
import { useApp } from '../store';

export function Button({
  children,
  onClick,
  kind = 'secondary',
  size = 'md',
  disabled = false,
  title,
  className = '',
  type = 'button',
  id,
  dataTour,
}: {
  children: React.ReactNode;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  kind?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  disabled?: boolean;
  title?: string;
  className?: string;
  type?: 'button' | 'submit';
  id?: string;
  dataTour?: string;
}) {
  const { db } = useApp();
  const sizing = size === 'sm' ? 'px-2.5 py-1 text-[12px]' : 'px-3.5 py-1.5 text-[13px]';
  const base =
    'inline-flex items-center justify-center gap-1.5 font-medium rounded-[6px] transition-all duration-180 ease-out active:scale-[0.98] cursor-pointer select-none disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]';
  const styleMap = {
    primary:
      'bg-[var(--primary)] text-[var(--primary-text)] hover:bg-[var(--primary-hover)] border border-transparent',
    secondary:
      'bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--hover)] border border-[var(--border)]',
    ghost:
      'bg-transparent text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)] border border-transparent',
    danger:
      'bg-[var(--danger-bg)] text-[var(--danger)] hover:brightness-95 border border-[var(--border)]',
  };

  return (
    <button
      id={id}
      data-tour={dataTour}
      type={type}
      disabled={disabled}
      onClick={onClick}
      title={db.settings.hoverHelp ? title : undefined}
      className={`${base} ${sizing} ${styleMap[kind]} ${className}`}
    >
      {children}
    </button>
  );
}

export function StatusBadge({
  text,
  tone = 'neutral',
}: {
  text: string;
  tone?: Tone;
}) {
  const toneStyles: Record<Tone, { color: string; Icon: React.ComponentType<{ className?: string }> }> = {
    success: { color: 'text-[var(--success)]', Icon: CheckCircle2 },
    warning: { color: 'text-[var(--warning)]', Icon: Clock },
    danger: { color: 'text-[var(--danger)]', Icon: AlertTriangle },
    neutral: { color: 'text-[var(--muted)]', Icon: Minus },
  };
  const { color, Icon } = toneStyles[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 text-[12px] font-medium whitespace-nowrap ${color}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{text}</span>
    </span>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxWidth = 'max-w-2xl',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  if (!open) return null;
  const content = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 anim-fade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidth} max-h-[90vh] flex flex-col bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] rounded-[8px] shadow-xl overflow-hidden anim-modal`}
      >
        <div className="flex items-start justify-between px-5 py-3.5 border-b border-[var(--border)]">
          <div>
            <h2 className="text-[16px] font-semibold leading-snug">{title}</h2>
            {subtitle && (
              <div className="text-[12.5px] text-[var(--muted)] mt-0.5">{subtitle}</div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] rounded-[6px] cursor-pointer"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
        {footer && (
          <div className="px-5 py-3 bg-[var(--bg)] border-t border-[var(--border)] flex items-center justify-between gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}

export function GlobalModals() {
  const {
    confirmState,
    closeConfirm,
    errorModal,
    closeErrorModal,
    toasts,
    shortcutsModalOpen,
    setShortcutsModalOpen,
    helpModalOpen,
    setHelpModalOpen,
    module,
    startTour,
  } = useApp();

  const helpText: Record<string, string[]> = {
    Inicio: [
      'En la parte superior eliges Empresa, Año y Mes. Todo el programa responde a esa selección.',
      'La tarjeta "Siguiente paso recomendado" te indica qué toca hacer ahora mismo y te lleva directo.',
      'El flujo de 6 etapas resume Importar, Asistencia, Calcular, Validar, Pagar y Cerrar.',
    ],
    Sueldos: [
      'Usa las pestañas superiores (Todos, Por revisar, Listos para pagar, Pagados) para filtrar en un clic.',
      'Haz clic en cualquier trabajador para abrir el panel lateral con acciones directas: Revisar, Calcular, Validar o Marcar pagado.',
      'Si editas un dato salarial manualmente, el importe pasa a "Por revisar" para evitar pagos desactualizados.',
    ],
    Personal: [
      'Cada persona tiene una ficha única permanente con su DNI y cumpleaños.',
      'Desde la ficha puedes agregar varios vínculos en el mismo mes (por ejemplo Planilla y RH) sin duplicar la persona.',
    ],
    Asistencia: [
      'Haz clic en cualquier día del calendario para registrar marcaciones con plantillas rápidas de 8h o 4h.',
      'El formulario calcula en vivo los minutos efectivos y la diferencia antes de guardar.',
      'Usa "Aprobar completas" para aprobar en un clic todas las jornadas válidas pendientes.',
    ],
    'Calendario de oficina': [
      'Reúne cumpleaños (de Personal), justificaciones y eventos de oficina por mes.',
      'Pulsa cualquier día para consultar o crear eventos.',
    ],
    'Lectura de documentos': [
      'Arrastra capturas biométricas o PDF, asócialas al trabajador y ejecuta la lectura en Revisar / OCR.',
      'Revisa o corrige las filas detectadas y pulsa Terminar revisión para marcar el documento como revisado.',
    ],
    'Descuentos y horas extras': [
      'Registra faltas, horas extra, adelantos o ingresos fijos con cálculo estimado en vivo.',
      'Evita duplicar descuentos que ya estén reflejados en Asistencia.',
    ],
    Historial: [
      'Consulta los vínculos de todos los periodos registrados sin modificar datos históricos.',
    ],
    Reportes: [
      'Exporta la tabla filtrada directamente a Excel (.xlsx), CSV, PDF o Plantilla V3.',
    ],
    Papelera: [
      'Recupera periodos, vínculos, asistencias, ajustes o documentos retirados lógicamente.',
    ],
    Configuración: [
      'Cambia entre tema Claro y Oscuro, cierra o reabre periodos y exporta respaldos JSON.',
    ],
  };

  return (
    <>
      <Modal
        open={Boolean(confirmState)}
        onClose={closeConfirm}
        title={confirmState?.title || 'Confirmar'}
        maxWidth="max-w-md"
        footer={
          <>
            <Button onClick={closeConfirm}>
              {confirmState?.cancelLabel || 'Cancelar'}
            </Button>
            <Button
              kind={confirmState?.danger ? 'danger' : 'primary'}
              onClick={() => {
                const fn = confirmState?.onConfirm;
                closeConfirm();
                fn?.();
              }}
            >
              {confirmState?.confirmLabel || 'Confirmar'}
            </Button>
          </>
        }
      >
        <p className="text-[13.5px] whitespace-pre-line">{confirmState?.message}</p>
      </Modal>

      <Modal
        open={Boolean(errorModal)}
        onClose={closeErrorModal}
        title={errorModal?.title || 'Aviso'}
        maxWidth="max-w-md"
        footer={
          <div className="ml-auto">
            <Button kind="primary" onClick={closeErrorModal}>
              Entendido
            </Button>
          </div>
        }
      >
        <div className="p-3 rounded-[6px] bg-[var(--danger-bg)] text-[var(--danger)] text-[13px] border border-[var(--border)]">
          {errorModal?.message}
        </div>
      </Modal>

      <Modal
        open={shortcutsModalOpen}
        onClose={() => setShortcutsModalOpen(false)}
        title="Atajos de teclado"
        maxWidth="max-w-md"
        footer={
          <div className="ml-auto">
            <Button kind="primary" onClick={() => setShortcutsModalOpen(false)}>
              Cerrar
            </Button>
          </div>
        }
      >
        <div className="space-y-2 text-[13px]">
          {[
            ['Ctrl + K', 'Abrir buscador rápido y acciones'],
            ['Ctrl + 1 .. 9', 'Cambiar de módulo rápidamente'],
            ['F1', 'Ayuda contextual y guía interactiva'],
            ['Esc', 'Cerrar ventana, buscador o guía activa'],
          ].map(([k, desc]) => (
            <div
              key={k}
              className="flex items-center justify-between py-1.5 border-b border-[var(--border)] last:border-0"
            >
              <span className="font-semibold font-mono text-[12px] bg-[var(--surface-subtle)] border border-[var(--border)] px-2 py-0.5 rounded-[4px]">
                {k}
              </span>
              <span className="text-[var(--muted)]">{desc}</span>
            </div>
          ))}
        </div>
      </Modal>

      <Modal
        open={helpModalOpen}
        onClose={() => setHelpModalOpen(false)}
        title={`Ayuda · ${module}`}
        subtitle="Guía contextual y recorrido paso a paso"
        maxWidth="max-w-lg"
        footer={
          <>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  setHelpModalOpen(false);
                  startTour(module);
                }}
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Guiar esta pantalla</span>
              </Button>
              <Button
                onClick={() => {
                  setHelpModalOpen(false);
                  startTour(null);
                }}
              >
                Recorrido completo
              </Button>
            </div>
            <Button kind="primary" onClick={() => setHelpModalOpen(false)}>
              Cerrar
            </Button>
          </>
        }
      >
        <ul className="space-y-2.5 text-[13.5px] list-disc pl-5">
          {(helpText[module] || []).map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      </Modal>

      {/* Non-blocking Toasts */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed bottom-12 right-5 z-[80] flex flex-col gap-2 pointer-events-none">
            {toasts.map((t) => (
              <div
                key={t.id}
                className="pointer-events-auto bg-[var(--surface)] border border-[var(--border)] rounded-[6px] px-3 py-2 shadow-lg anim-toast"
              >
                <StatusBadge text={t.text} tone={t.tone} />
              </div>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}
