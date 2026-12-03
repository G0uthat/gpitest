"""Reopenable guided tour of the real application screens, without writing data."""
from dataclasses import dataclass
import sys
import tkinter as tk
from tkinter import ttk
from ui.kit import button


@dataclass(frozen=True)
class Step:
    module: str
    title: str
    body: str
    action: str


STEPS = (
    Step('Inicio', 'Tu espacio de trabajo',
         'Usa Empresa, Año y Mes en la parte superior. Las carpetas organizan los meses dentro de cada año.',
         'Abre Carpetas para crear un año o + Mes para empezar. Inicio reúne los pendientes del periodo.'),
    Step('Sueldos', 'Importa y organiza el mes',
         'Importa tu Excel o usa la plantilla compatible. La tabla muestra los vínculos del periodo y permite filtrar, ordenar y seleccionar columnas.',
         'Pulsa Importar Excel para revisar la carga. Un clic en una fila muestra sus importes y las acciones disponibles.'),
    Step('Personal', 'Una ficha por persona',
         'La ficha reúne datos personales, cumpleaños, vínculos, asistencia, documentos y justificaciones. Planilla y RH pueden coexistir.',
         'Selecciona una persona y abre su ficha. Agrega un vínculo al mes si corresponde; evita duplicar la persona.'),
    Step('Lectura de documentos', 'Lee una captura biométrica',
         'Carga la imagen o PDF, asóciala al trabajador y abre Revisar / OCR. El reconocimiento local no necesita internet.',
         'Compara la imagen con la tabla, corrige las horas y crea asistencia pendiente. No se aplican descuentos todavía.'),
    Step('Asistencia', 'Revisa las jornadas',
         'Elige el vínculo y pulsa un día del calendario. Comprueba marcaciones, refrigerio y minutos esperados. Un día vacío no es una falta.',
         'Aprueba solo los registros verificados. Puedes usar Elegir días para aprobar varias jornadas completas.'),
    Step('Descuentos y horas extras', 'Registra ajustes autorizados',
         'Usa Falta, Hora extra o Adelanto para iniciar un ajuste. Las cantidades pueden estar en horas, días o soles según el tipo.',
         'Comprueba la unidad y la tarifa; no dupliques ajustes que ya se incluyeron en la asistencia.'),
    Step('Sueldos', 'Calcula, valida y registra pagos',
         'Selecciona un vínculo y pulsa Revisar. Comprueba sus importes, asistencia y evidencias; utiliza Calcular si necesitas una nueva liquidación.',
         'Marca pagado únicamente cuando el importe esté validado y el pago se haya realizado fuera del programa.'),
    Step('Calendario de oficina', 'Organiza el calendario',
         'Consulta cumpleaños, reuniones y justificaciones. Los cumpleaños provienen de las fichas permanentes.',
         'Pulsa un día para ver sus eventos o agregar uno nuevo. Los eventos no cambian los sueldos automáticamente.'),
    Step('Historial', 'Consulta meses anteriores',
         'Revisa los importes y vínculos de periodos pasados. Cambiar los filtros no altera los registros.',
         'Usa Reportes para exportar la información que necesitas y protege los archivos confidenciales.'),
    Step('Reportes', 'Exporta información útil',
         'Elige la empresa y el mes antes de exportar. Excel, CSV y PDF sirven para distintos usos administrativos.',
         'Exporta solo los datos necesarios y guarda los archivos confidenciales en una ubicación protegida.'),
    Step('Papelera', 'Recupera registros',
         'Los elementos retirados se muestran con su descripción y periodo. Recuperar está sujeto a las reglas del mes.',
         'Si acabas de retirar un registro, usa Deshacer cuando esté disponible.'),
    Step('Configuración', 'Protege y cierra el mes',
         'Configura respaldos y apariencia. Revisa los pendientes en Inicio antes de cerrar un periodo.',
         'Puedes volver a abrir esta guía desde Configuración o F1. Las ayudas al pasar el cursor se pueden desactivar.'),
)


# Real widgets, not screenshots or recreated administrative controls.
TARGETS = (
    ('header',), ('Importar Excel',), ('Nueva ficha',), ('Revisar / OCR',),
    ('attendance', 'Registrar jornada'), ('Hora extra',), ('Revisar',),
    ('Nuevo evento',), ('table',), ('Excel',), ('Recuperar',), ('Abrir guía interactiva',),
)


def intersection(a, b):
    x0, y0 = max(a[0], b[0]), max(a[1], b[1])
    x1, y1 = min(a[2], b[2]), min(a[3], b[3])
    return (x0, y0, x1, y1) if x1 > x0 and y1 > y0 else None


def shade_rectangles(area, hole):
    x, y, r, b = area
    l, t, h, d = hole
    return ((x, y, r, t), (x, d, r, b), (x, t, l, d), (h, t, r, d))


def card_position(area, hole, width, height):
    """Prefer a position that never covers the highlighted control."""
    x, y, r, b = area
    l, t, h, d = hole
    candidates = ((l, d+14), (l, t-height-14), (h+14, t), (l-width-14, t))
    best = None
    for cx, cy in candidates:
        cx = max(x+8, min(cx, r-width-8))
        cy = max(y+8, min(cy, b-height-8))
        overlap = intersection((cx, cy, cx+width, cy+height), hole)
        cost = 0 if overlap is None else (overlap[2]-overlap[0])*(overlap[3]-overlap[1])
        if best is None or cost < best[0]:
            best = cost, cx, cy
    return best[1:]


class GuidedTour:
    """One reusable card and four focus edges. No captures or polling loop."""
    def __init__(self, app):
        self.app = app
        self.index = 0
        self.closed = False
        self._job = None
        self.target = None
        self.hole = None
        self.window = tk.Toplevel(app)
        self.window.withdraw()
        self.window.overrideredirect(True)  # only the teaching card, never the app
        self.window.transient(app)
        self.window.protocol('WM_DELETE_WINDOW', self.close)
        self.window.bind('<Escape>', lambda _e: self.close())
        self.window.bind('<Destroy>', self.card_destroyed, add='+')
        self.accent = '#78a8f5' if app.theme_mode == 'dark' else '#356bb6'
        self.window.configure(bg=self.accent)
        panel = ttk.Frame(self.window, padding=16)
        panel.pack(fill='both', expand=True, padx=1, pady=1)
        head = ttk.Frame(panel)
        head.pack(fill='x')
        ttk.Label(head, text='RECORRIDO GUIADO', style='Muted.TLabel').pack(side='left')
        button(head, '×', self.close).pack(side='right')
        self.counter = ttk.Label(panel, style='Muted.TLabel')
        self.counter.pack(anchor='w', pady=(6, 3))
        self.progress = ttk.Progressbar(panel, maximum=len(STEPS), mode='determinate', length=320, style='Guide.Horizontal.TProgressbar')
        self.progress.pack(fill='x', pady=(0, 10))
        self.title = ttk.Label(panel, font=('Segoe UI', 15, 'bold'), wraplength=320)
        self.title.pack(anchor='w')
        self.module = ttk.Label(panel, style='Muted.TLabel', wraplength=320)
        self.module.pack(anchor='w', pady=(4, 4))
        self.body = ttk.Label(panel, wraplength=320, justify='left')
        self.body.pack(anchor='w', pady=(4, 6))
        self.action = ttk.Label(panel, wraplength=320, justify='left')
        self.action.pack(anchor='w', pady=(0, 8))
        ttk.Separator(panel).pack(fill='x', pady=(2, 9))
        bar = ttk.Frame(panel)
        bar.pack(fill='x')
        self.back = button(bar, 'Anterior', lambda: self.move(-1))
        self.back.pack(side='left')
        button(bar, 'Salir', self.close).pack(side='left', padx=4)
        self.next = button(bar, 'Siguiente', lambda: self.move(1), 'primary')
        self.next.pack(side='right')
        self.edges = [tk.Frame(app, bg=self.accent, bd=0, highlightthickness=0) for _ in range(4)]
        # Windows supports per-window alpha. On X11 without a compositor,
        # use a crisp focus outline instead of an opaque black screen.
        self.shades = []
        if sys.platform == 'win32':
            for _ in range(4):
                shade = tk.Toplevel(app)
                shade.withdraw()
                shade.overrideredirect(True)
                shade.transient(app)
                shade.configure(bg='#0a101c', takefocus=False)
                try:
                    shade.attributes('-alpha', 0.65)
                except tk.TclError:
                    shade.destroy()
                    for existing in self.shades:
                        existing.destroy()
                    self.shades.clear()
                    break
                self.shades.append(shade)
        self.render()
        self.open_screen()

    def render(self):
        step = STEPS[self.index]
        self.counter.configure(text=f'Paso {self.index + 1:02d} / {len(STEPS):02d}')
        self.progress.configure(value=self.index + 1)
        self.title.configure(text=step.title)
        self.body.configure(text=step.body)
        self.module.configure(text='EN PANTALLA · ' + step.module)
        self.action.configure(text=step.action)
        self.back.state(['disabled'] if self.index == 0 else ['!disabled'])
        self.next.configure(text='Finalizar' if self.index == len(STEPS) - 1 else 'Siguiente')

    def move(self, delta):
        target = self.index + delta
        if target >= len(STEPS):
            self.close()
        elif target >= 0:
            self.index = target
            self.render()
            self.open_screen()

    def open_screen(self):
        if self.closed:
            return
        if self.app.grab_current() is not None:
            self.app.warn('Guía', 'Cierra el formulario activo antes de continuar.')
            return
        self.hide()
        self.app.show(STEPS[self.index].module)
        self.schedule()

    def screen_changed(self):
        if self.closed:
            return
        if self.app.module != STEPS[self.index].module:
            self.close()
        else:
            self.schedule()

    def app_configured(self, event):
        if event.widget is self.app:
            self.schedule()

    def real_click(self, event):
        # Clicking the actual target leaves the read-only tour before a form
        # or menu opens. The card's own buttons belong to its Toplevel.
        widget = event.widget
        if self.target is not None and (widget is self.target or
                str(widget).startswith(str(self.target) + '.')):
            self.close()

    def app_unmapped(self, event):
        if event.widget is self.app:
            self.hide()

    def schedule(self):
        if not self.closed and self._job is None:
            self._job = self.app.after(45, self.position)

    def resolve_target(self):
        app = self.app
        for key in TARGETS[self.index]:
            if key == 'header':
                widget = app.navigation.header
            elif key == 'attendance':
                widget = getattr(getattr(app, 'attendance_view', None), 'combo', None)
            elif key == 'table':
                widget = getattr(app, 'tree', None)
            else:
                widget = next((w for w in app.navigation.controls(app.body)
                               if isinstance(w, (ttk.Button, ttk.Menubutton, tk.Button))
                               and w.cget('text') == key and w.winfo_viewable()), None)
            if widget is not None and widget.winfo_exists() and widget.winfo_viewable():
                return widget
        return app.navigation.buttons[STEPS[self.index].module]

    def hide(self):
        for edge in self.edges:
            edge.place_forget()
        for shade in self.shades:
            shade.withdraw()
        self.window.withdraw()

    def position(self):
        self._job = None
        if self.closed or not self.app.winfo_viewable():
            return
        app = self.app
        if app.grab_current() is not None or (getattr(app, 'chrome', None) and app.chrome._drag is not None):
            self.hide()
            return
        self.target = target = self.resolve_target()
        ox, oy = app.winfo_rootx(), app.winfo_rooty()
        area = (0, 0, app.winfo_width(), app.winfo_height())
        if getattr(app, 'chrome', None) and app.chrome.active:
            area = (0, app.chrome.bar.winfo_height(), area[2], area[3])
        x, y = target.winfo_rootx()-ox, target.winfo_rooty()-oy
        # A large table is introduced by highlighting its actual header and
        # first rows, leaving room for the explanatory card below it.
        height = min(target.winfo_height(), 100) if isinstance(target, ttk.Treeview) else target.winfo_height()
        rect = (x-4, y-4, x+target.winfo_width()+4, y+height+4)
        hole = intersection(area, rect)
        if hole is None:
            self.hide()
            return
        self.hole = hole
        l, t, r, b = hole
        for edge, (ex, ey, ew, eh) in zip(self.edges, ((l,t,r-l,2),(l,b-2,r-l,2),(l,t,2,b-t),(r-2,t,2,b-t))):
            edge.place(x=ex, y=ey, width=max(1,ew), height=max(1,eh))
            edge.lift()
        for shade, (sx, sy, sr, sb) in zip(self.shades, shade_rectangles(area, hole)):
            if sr <= sx or sb <= sy:
                shade.withdraw()
            else:
                shade.geometry(f'{sr-sx}x{sb-sy}+{ox+sx}+{oy+sy}')
                if not shade.winfo_ismapped():
                    shade.deiconify()
                shade.lift()
        self.window.update_idletasks()
        width, height = self.window.winfo_reqwidth(), self.window.winfo_reqheight()
        cx, cy = card_position(area, hole, width, height)
        self.window.geometry(f'+{ox+cx}+{oy+cy}')
        self.window.deiconify()
        self.window.lift()

    def card_destroyed(self, event):
        if event.widget is self.window and not self.closed:
            self.close(destroy_card=False)

    def close(self, destroy_card=True):
        if self.closed:
            return
        self.closed = True
        if self._job is not None:
            self.app.after_cancel(self._job)
            self._job = None
        for widget in (*self.shades, *self.edges):
            if widget.winfo_exists():
                widget.destroy()
        if destroy_card and self.window.winfo_exists():
            self.window.destroy()
        self.app._guided_tour = None
