import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Clock, Compass, HelpCircle, Minus, X } from 'lucide-react';
import type { ModuleName } from '../types';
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
    'gpi-button inline-flex items-center justify-center gap-1.5 font-medium rounded-[6px] transition-all duration-180 ease-out active:scale-[0.98] cursor-pointer select-none disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]';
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

export function PageHelpButton({
  moduleName,
  className = '',
}: {
  moduleName: ModuleName;
  className?: string;
}) {
  const { startTour } = useApp();
  return (
    <button
      type="button"
      onClick={() => startTour(moduleName)}
      title={`Abrir guía detallada de ${moduleName}`}
      aria-label={`Ayuda y guía detallada de ${moduleName}`}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--hover)] hover:border-[var(--primary)] text-[11.5px] font-medium text-[var(--muted)] hover:text-[var(--primary)] transition-colors cursor-pointer select-none whitespace-nowrap shrink-0 ${className}`}
    >
      <HelpCircle className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
      <span>Guía</span>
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
  hidden = false,
  onSuspend,
  dismissOnBackdrop = true,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: string;
  hidden?: boolean;
  onSuspend?: () => void;
  dismissOnBackdrop?: boolean;
}) {
  useEffect(() => {
    if (!open || hidden) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [open, hidden, onClose]);

  if (!open) return null;
  const content = (
    <div
      className={`fixed inset-0 z-50 ${hidden ? 'hidden' : 'flex'} items-center justify-center bg-black/45 p-4 anim-fade`}
      aria-hidden={hidden || undefined}
      onMouseDown={(e) => {
        if (dismissOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`gpi-dialog w-full ${maxWidth} max-h-[90vh] flex flex-col bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] rounded-[8px] shadow-xl overflow-hidden anim-modal`}
      >
        <div className="flex items-start justify-between px-5 py-3.5 border-b border-[var(--border)]">
          <div>
            <h2 className="text-[16px] font-semibold leading-snug">{title}</h2>
            {subtitle && (
              <div className="text-[12.5px] text-[var(--muted)] mt-0.5">{subtitle}</div>
            )}
          </div>
          <div className="flex items-center gap-1">
          {onSuspend && <button type="button" onClick={onSuspend} title="Ir a otra pantalla sin cerrar la importación" className="p-1.5 text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] rounded-[6px] cursor-pointer" aria-label="Ir a otra pantalla sin cerrar"><Minus className="w-4 h-4" /></button>}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] rounded-[6px] cursor-pointer"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
          </div>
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
      'La tarjeta "Siguiente paso recomendado" te indica qué toca hacer ahora mismo y te lleva directo; debajo verás avisos de cumpleaños próximos (hasta 3 días).',
      'El flujo de 6 etapas resume Importar, Asistencia, Calcular, Validar, Pagar y Cerrar.',
    ],
    Sueldos: [
      'Usa las pestañas superiores (Todos, Por revisar, Listos para pagar, Pagados, Sin importe) y filtros por proyecto o régimen para ubicarte rápido.',
      'Haz clic en cualquier trabajador para abrir el inspector lateral con Revisar, Calcular, Validar, Adelantos, Comprobante y Marcar como pagado.',
      'Si editas sueldo, proyecto o cargo manualmente, el importe pasa a "Por revisar" por seguridad y los retiros solicitan contraseña y motivo.',
    ],
    Personal: [
      'Cada persona tiene una ficha única permanente con foto, DNI, cumpleaños y vistas Por cuadros, Solo nombres o Tabla.',
      'En Sueldos (Planilla / RH) puedes configurar Planilla permanente y RH con duración en paralelo; quitar cualquiera registra motivo y clave.',
      'En Documentos de la ficha guardas el legajo protegido (DNI, CV, PDF) y cargas capturas o PDF para lectura OCR del mes.',
    ],
    Asistencia: [
      'Alterna entre Calendario mensual por trabajador y Lista completa con botón directo Aprobar junto a cada registro pendiente.',
      'Usa Leer asistencia (OCR), Importar Excel/CSV (fechas DD/MM/AAAA y hojas por persona), + Registrar jornada con plantillas o la barra opcional Google Drive / QR.',
      'Solo las jornadas aprobadas se descuentan o compensan al calcular sueldos.',
    ],
    'Calendario de oficina': [
      'Reúne feriados oficiales de gob.pe (pago doble si se laboran), cumpleaños leídos de Personal, eventos de oficina y justificaciones.',
      'Muestra un aviso destacado cuando hay cumpleaños hoy o dentro de los próximos 3 días.',
      'Pulsa cualquier día para ver el detalle o crear y editar eventos.',
    ],
    'Lectura de documentos': [
      'La subida de capturas OCR y archivos de legajo se realiza desde Personal → Ficha → Documentos; usa el selector superior para abrir la ficha directo.',
      'Aquí revisas la bandeja del mes, asocias archivos al vínculo correcto y abres Revisar / OCR con zoom, recorte manual y detección automática.',
      'Al pulsar Terminar revisión puedes enviar automáticamente las filas detectadas a Asistencia.',
    ],
    'Descuentos y horas extras': [
      'Registra adelantos, descuentos fijos, ingresos fijos, horas faltantes, horas extra y días faltantes con cálculo estimado en vivo.',
      'Usa los accesos rápidos (+ Falta, + Hora extra, + Adelanto) o exporta la tabla a XLSX y PDF.',
      'Evita duplicar faltas que ya estén aprobadas en Asistencia.',
    ],
    Historial: [
      'Compara todos los periodos históricos, el historial de pagos por trabajador y los cálculos de liquidación guardados.',
      'La pestaña Retiros Planilla / RH / Pagos muestra cada baja o retiro junto con el motivo ("¿Por qué?") registrado.',
    ],
    Reportes: [
      'Consulta la bitácora protegida (.gpitxt) con fecha y hora exactas, intentos de clave incorrecta, motivo "¿Por qué?" y detalle específico.',
      'Filtra por empresa, categoría, rango de fechas, solo clave incorrecta o solo con motivo, y exporta a Excel, CSV, PDF o Plantilla V3.',
    ],
    Papelera: [
      'Recupera periodos, vínculos salariales, asistencias, ajustes o documentos retirados lógicamente.',
      'Restaurar vínculos/periodos o eliminar definitivamente requiere contraseña local.',
    ],
    Configuración: [
      'Cambia entre tema Claro y Oscuro, activa ayudas al pasar el cursor, cierra o reabre periodos y gestiona respaldos JSON.',
      'Configura o quita la contraseña local y consulta el respaldo automático previo a importaciones.',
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
