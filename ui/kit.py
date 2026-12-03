"""Reusable visual components; no business rules or database access.

Both palettes are used by the desktop UI.
"""
import calendar
import datetime as dt
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
import tkinter as tk
from tkinter import ttk
from tkinter import font as tkfont

FONT = 'Segoe UI'
SPACE = {'xs': 4, 'sm': 8, 'md': 12, 'lg': 16, 'xl': 24}


@dataclass(frozen=True)
class Palette:
    background: str
    surface: str
    text: str
    muted: str
    primary: str
    primary_text: str
    border: str
    button: str
    hover: str
    selected: str
    disabled: str
    danger: str
    danger_bg: str
    success: str
    success_bg: str
    warning: str
    warning_bg: str


LIGHT = Palette(
    '#f5f6f8', '#ffffff', '#202b38', '#596675', '#263d55', '#ffffff',
    '#dce1e7', '#edf0f4', '#e4e9ef', '#dfe7f0', '#84909d',
    '#a12d34', '#fae9eb', '#23613d', '#e5f1e9', '#805613', '#fff1d9',
)
DARK = Palette(
    '#171b21', '#20252d', '#e8edf3', '#aab5c2', '#39556f', '#ffffff',
    '#363f49', '#2a3039', '#353f4b', '#35475a', '#87929f',
    '#ffc3c6', '#512e35', '#bce5ca', '#254a36', '#ffdb93', '#4c3b25',
)


def configure(style, mode='light'):
    palette = DARK if mode == 'dark' else LIGHT
    style.theme_use('clam')
    for name in ('TkDefaultFont', 'TkTextFont', 'TkMenuFont', 'TkHeadingFont'):
        tkfont.nametofont(name, root=style.master).configure(family=FONT, size=10)
    style.configure('.', font=(FONT, 10), background=palette.background,
                    foreground=palette.text)
    style.configure('TButton', width=0, padding=(10, 7), relief='flat',
                    background=palette.button, foreground=palette.text,
                    borderwidth=0, focusthickness=1, focuscolor=palette.primary)
    style.map('TButton', background=[('disabled', palette.background),
                                    ('pressed', palette.selected), ('active', palette.hover)],
              foreground=[('disabled', palette.disabled)])
    for name, background, foreground, hover in (
        ('Primary', palette.primary, palette.primary_text, '#31546b' if mode == 'light' else '#43647e'),
        ('Secondary', palette.button, palette.text, palette.hover),
        ('Danger', palette.danger_bg, palette.danger, palette.hover),
    ):
        style.configure(f'{name}.TButton', background=background, foreground=foreground)
        style.map(f'{name}.TButton', background=[('disabled', palette.background),
                                                  ('pressed', palette.selected), ('active', hover)],
                  foreground=[('disabled', palette.disabled)])
    style.configure('TEntry', fieldbackground=palette.surface, foreground=palette.text,
                    bordercolor=palette.border, lightcolor=palette.surface,
                    darkcolor=palette.surface, padding=4)
    style.configure('TCombobox', fieldbackground=palette.surface, background=palette.button,
                    foreground=palette.text, bordercolor=palette.border, arrowcolor=palette.text,
                    lightcolor=palette.surface, darkcolor=palette.surface, arrowsize=13, padding=4)
    style.configure('TMenubutton', background=palette.button, foreground=palette.text,
                    arrowcolor=palette.text, bordercolor=palette.button,
                    lightcolor=palette.button, darkcolor=palette.button, relief='flat', borderwidth=0, padding=(8, 5))
    style.map('TMenubutton', background=[('active', palette.hover), ('pressed', palette.selected)])
    style.map('TCombobox', fieldbackground=[('readonly', palette.surface)],
              selectbackground=[('readonly', palette.surface)],
              selectforeground=[('readonly', palette.text)])
    style.configure('TCheckbutton', indicatorcolor=palette.surface, foreground=palette.text)
    style.map('TCheckbutton', indicatorcolor=[('selected', palette.primary)], background=[('active', palette.hover)])
    style.configure('TRadiobutton', indicatorcolor=palette.surface, foreground=palette.text)
    style.map('TRadiobutton', indicatorcolor=[('selected', palette.primary)], background=[('active', palette.hover)])
    style.configure('Guide.Horizontal.TProgressbar', background=palette.primary,
                    troughcolor=palette.button, bordercolor=palette.border,
                    lightcolor=palette.primary, darkcolor=palette.primary,
                    thickness=7)
    style.configure('TNotebook', background=palette.background, bordercolor=palette.border)
    style.configure('TNotebook.Tab', background=palette.button, foreground=palette.text)
    style.map('TNotebook.Tab', background=[('selected', palette.surface)], foreground=[('selected', palette.text)])
    style.configure('Treeview', borderwidth=0, relief='flat', rowheight=31,
                    bordercolor=palette.border, lightcolor=palette.surface, darkcolor=palette.surface,
                    background=palette.surface, fieldbackground=palette.surface,
                    foreground=palette.text, font=(FONT, 10))
    style.configure('Treeview.Heading', borderwidth=0, relief='flat', padding=6,
                    background=palette.button, foreground=palette.text, font=(FONT, 10, 'bold'))
    style.map('Treeview', background=[('selected', palette.selected)],
              foreground=[('selected', palette.text)])
    for direction in ('Vertical', 'Horizontal'):
        name = f'{direction}.TScrollbar'
        style.configure(name, background=palette.border, troughcolor=palette.background,
                        bordercolor=palette.border, lightcolor=palette.border,
                        darkcolor=palette.border, arrowcolor=palette.text, borderwidth=0, arrowsize=12)
        style.map(name, background=[('active', palette.hover), ('pressed', palette.selected)])
    for name, bg, fg in (
        ('Success', palette.success_bg, palette.success),
        ('Warning', palette.warning_bg, palette.warning),
        ('Danger', palette.danger_bg, palette.danger),
        ('Neutral', palette.button, palette.muted),
    ):
        style.configure(f'{name}.Status.TLabel', background=bg, foreground=fg,
                        padding=(8, 3), font=(FONT, 9, 'bold'))
    style.configure('Error.TLabel', foreground=palette.danger, font=(FONT, 9))
    style.configure('Muted.TLabel', foreground=palette.muted)
    style.configure('Title.TLabel', foreground=palette.text, font=(FONT, 23, 'bold'))
    return palette


def button(parent, text, command, kind='secondary', **kwargs):
    styles = {'primary': 'Primary.TButton', 'secondary': 'Secondary.TButton',
              'danger': 'Danger.TButton'}
    return ttk.Button(parent, text=text, command=command, style=styles[kind], **kwargs)


def status_label(parent, text, tone='neutral', **kwargs):
    styles = {'success': 'Success', 'warning': 'Warning', 'danger': 'Danger',
              'neutral': 'Neutral'}
    return ttk.Label(parent, text=text, style=f'{styles[tone]}.Status.TLabel', **kwargs)


def empty_state(parent, title, description, action=None, action_text='Continuar'):
    frame = ttk.Frame(parent, padding=SPACE['xl'])
    ttk.Label(frame, text=title, font=(FONT, 14, 'bold')).pack(pady=(0, 8))
    ttk.Label(frame, text=description, style='Muted.TLabel', wraplength=440,
              justify='center').pack(pady=(0, 12))
    if action:
        button(frame, action_text, action, 'primary').pack()
    return frame


class Toast:
    """An inline, non-blocking acknowledgement, dismissed automatically."""

    def __init__(self, parent):
        self.parent = parent
        self.label = None
        self.timer = None

    def show(self, text, tone='success', duration=3000):
        self.dismiss()
        self.label = status_label(self.parent, text, tone, wraplength=max(220, min(600, self.parent.winfo_width() - 50)), justify='left')
        self.label.place(relx=1, rely=1, x=-18, y=-18, anchor='se')
        self.label.lift()
        self.timer = self.parent.after(duration, self.dismiss)

    def dismiss(self):
        if self.timer is not None:
            self.parent.after_cancel(self.timer)
            self.timer = None
        if self.label is not None:
            self.label.destroy()
            self.label = None


@dataclass(frozen=True)
class FieldSpec:
    key: str
    value: str = ''
    label: str = ''
    kind: str = 'text'
    choices: tuple = ()
    required: bool = False
    help: str = ''


def validate_field(field, value):
    """Validate representation only; payroll rules stay in the existing motor."""
    if not value.strip():
        return 'Completa este campo.' if field.required else ''
    if field.kind == 'choice' and value not in field.choices:
        return 'Selecciona una opción de la lista.'
    if field.kind == 'boolean' and value not in ('si', 'no'):
        return 'Selecciona Sí o No.'
    if field.kind == 'date':
        try:
            if dt.date.fromisoformat(value).isoformat() != value:
                raise ValueError
        except ValueError:
            return 'Selecciona una fecha válida.'
    if field.kind in ('decimal', 'integer'):
        try:
            number = Decimal(value)
            if not number.is_finite() or (field.kind == 'integer' and number != number.to_integral_value()):
                raise InvalidOperation
        except (InvalidOperation, ValueError):
            return 'Introduce un número entero.' if field.kind == 'integer' else 'Introduce un número válido.'
    return ''


class DatePicker(ttk.Frame):
    """Readonly ISO date field with a native Tk month picker; no new dependency."""

    MONTHS = ('Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio',
              'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre')

    def __init__(self, parent, variable, required=False):
        super().__init__(parent)
        self.variable = variable
        self.required = required
        self.popup = None
        self.previous_grab = None
        self.entry = ttk.Entry(self, textvariable=variable, state='readonly', width=19)
        self.entry.pack(side='left', fill='x', expand=True)
        button(self, 'Elegir fecha', self.open).pack(side='left', padx=(4, 0))

    def open(self):
        if self.popup and self.popup.winfo_exists():
            self.popup.lift()
            return
        try:
            start = dt.date.fromisoformat(self.variable.get())
        except ValueError:
            start = dt.date.today()
        self.month = start.replace(day=1)
        self.previous_grab = self.grab_current()
        self.popup = tk.Toplevel(self)
        self.popup.withdraw()
        self.popup.title('Seleccionar fecha')
        self.popup.transient(self.winfo_toplevel())
        self.popup.resizable(False, False)
        self.popup.bind('<Escape>', lambda event: self.close())
        self.popup.protocol('WM_DELETE_WINDOW', self.close)
        self.panel = ttk.Frame(self.popup, padding=12)
        self.panel.pack(fill='both', expand=True)
        self.render()
        self.popup.deiconify()
        self.popup.wait_visibility()
        self.popup.grab_set()
        self.popup.focus_set()

    def navigate(self, amount):
        index = self.month.year * 12 + self.month.month - 1 + amount
        year, month = divmod(index, 12)
        if 1 <= year <= 9999:
            self.month = dt.date(year, month + 1, 1)
            self.render()

    def choose(self, value):
        self.variable.set(value)
        self.close()

    def close(self):
        if self.popup and self.popup.winfo_exists():
            self.popup.destroy()
        self.popup = None
        restore_grab(self.previous_grab)
        self.previous_grab = None

    def render(self):
        for child in self.panel.winfo_children():
            child.destroy()
        nav = ttk.Frame(self.panel)
        nav.grid(row=0, column=0, columnspan=7, sticky='ew', pady=(0, 8))
        for text, offset in (('« Año', -12), ('‹ Mes', -1)):
            button(nav, text, lambda step=offset: self.navigate(step)).pack(side='left')
        month = ttk.Combobox(nav, values=self.MONTHS, width=10, state='readonly')
        month.current(self.month.month - 1)
        month.pack(side='left', padx=(4, 0))
        year = ttk.Spinbox(nav, from_=1, to=9999, width=5)
        year.set(str(self.month.year))
        year.pack(side='left', padx=4)
        def jump(event=None):
            try:
                self.month = dt.date(int(year.get()), month.current() + 1, 1)
            except ValueError:
                return
            self.render()
        month.bind('<<ComboboxSelected>>', jump)
        year.configure(command=jump)
        year.bind('<Return>', jump)
        button(nav, 'Ir', jump).pack(side='left')
        for text, offset in (('Mes ›', 1), ('Año »', 12)):
            button(nav, text, lambda step=offset: self.navigate(step)).pack(side='left')
        for col, name in enumerate(('Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom')):
            ttk.Label(self.panel, text=name, anchor='center').grid(row=1, column=col, sticky='ew')
            self.panel.columnconfigure(col, weight=1)
        for row, week in enumerate(calendar.monthcalendar(self.month.year, self.month.month), 2):
            for col, day in enumerate(week):
                if day:
                    date = self.month.replace(day=day).isoformat()
                    kind = 'primary' if date == self.variable.get() else 'secondary'
                    button(self.panel, str(day), lambda value=date: self.choose(value), kind).grid(row=row, column=col, padx=2, pady=2, sticky='ew')
        footer = ttk.Frame(self.panel)
        footer.grid(row=8, column=0, columnspan=7, sticky='ew', pady=(8, 0))
        if not self.required:
            button(footer, 'Sin fecha', lambda: self.choose('')).pack(side='left')
        button(footer, 'Hoy', lambda: self.choose(dt.date.today().isoformat())).pack(side='right')


def restore_grab(widget):
    if widget is not None:
        try:
            if widget.winfo_exists() and widget.winfo_viewable():
                widget.grab_set()
        except tk.TclError:
            pass


def trace_for_widget(owner, variable, callback):
    """Remove Tcl traces when their UI owner is destroyed, including Cancel."""
    token = variable.trace_add('write', callback)

    def dispose(event):
        if event.widget is owner:
            try:
                variable.trace_remove('write', token)
            except tk.TclError:
                pass
    owner.bind('<Destroy>', dispose, add='+')
    return token


class FormDialog:
    """Typed form builder. Legacy callers can still request untyped text fields."""

    def __init__(self, parent, title, fields):
        self.parent = parent
        self.previous_grab = parent.grab_current()
        self.fields = tuple(fields)
        self.result = None
        self.values = {}
        self.errors = {}
        self.window = tk.Toplevel(parent)
        self.window.withdraw()
        self.window.title(title)
        self.window.transient(self.previous_grab or parent)
        self.window.protocol('WM_DELETE_WINDOW', self.window.destroy)
        self.window.bind('<Escape>', lambda event: self.window.destroy())
        outer = ttk.Frame(self.window, padding=SPACE['lg'])
        outer.pack(fill='both', expand=True)
        canvas = tk.Canvas(outer, highlightthickness=0, background=parent.palette.background if hasattr(parent, 'palette') else LIGHT.background)
        scroll = ttk.Scrollbar(outer, orient='vertical', command=canvas.yview)
        canvas.configure(yscrollcommand=scroll.set)
        panel = ttk.Frame(canvas)
        item = canvas.create_window(0, 0, window=panel, anchor='nw')
        panel.bind('<Configure>', lambda e: canvas.configure(scrollregion=canvas.bbox('all')))
        canvas.bind('<Configure>', lambda e: canvas.itemconfigure(item, width=e.width))
        panel.columnconfigure(1, weight=1)
        first = None
        for row, field in enumerate(self.fields):
            label = ttk.Label(panel, text=field.label or field.key, wraplength=250)
            label.grid(row=row, column=0, sticky='nw', padx=(0, 12), pady=4)
            cell = ttk.Frame(panel)
            cell.grid(row=row, column=1, sticky='ew', pady=4)
            value = tk.StringVar(self.window, value='' if field.value is None else field.value)
            self.values[field.key] = value
            if field.kind == 'choice':
                control = ttk.Combobox(cell, textvariable=value, values=field.choices, state='readonly', width=35)
            elif field.kind == 'boolean':
                control = ttk.Checkbutton(cell, text='Sí', variable=value, onvalue='si', offvalue='no')
            elif field.kind == 'date':
                control = DatePicker(cell, value, field.required)
            else:
                control = ttk.Entry(cell, textvariable=value, width=38)
            control.pack(fill='x')
            from ui.ayudas import hint, field_hint
            explanation = field_hint(field)
            hint(label, explanation)
            hint(control, explanation)
            if isinstance(control, DatePicker):
                for child in control.winfo_children():
                    hint(child, explanation or 'Abre el calendario para seleccionar la fecha.')
            if first is None:
                first = control.entry if isinstance(control, DatePicker) else control
            if field.help:
                ttk.Label(cell, text=field.help, style='Muted.TLabel', wraplength=350).pack(anchor='w')
            self.errors[field.key] = ttk.Label(cell, text='', style='Error.TLabel', wraplength=350)
            trace_for_widget(self.window, value, lambda *_args, spec=field: self.refresh_error(spec))
        actions = ttk.Frame(outer)
        actions.pack(side='bottom', anchor='e', pady=(12, 0))
        button(actions, 'Cancelar', self.window.destroy).pack(side='left', padx=(0, 8))
        button(actions, 'Confirmar', self.save, 'primary').pack(side='left')
        self.window.update_idletasks()
        width = max(460, min(panel.winfo_reqwidth() + 20, parent.winfo_screenwidth() - 80))
        height = max(140, min(panel.winfo_reqheight() + 40, parent.winfo_screenheight() - 150, max(300, parent.winfo_height() - 105)))
        canvas.configure(width=width, height=height)
        scroll.pack(side='right', fill='y')
        canvas.pack(side='left', fill='both', expand=True)
        def reveal(event):
            canvas.update_idletasks()
            y = event.widget.winfo_rooty() - panel.winfo_rooty()
            top = canvas.canvasy(0)
            bottom = y + event.widget.winfo_height()
            extent = max(1, panel.winfo_height())
            if y < top:
                canvas.yview_moveto(y / extent)
            elif bottom > top + canvas.winfo_height():
                canvas.yview_moveto((bottom - canvas.winfo_height() + 6) / extent)
        def bind_controls(widget):
            for child in widget.winfo_children():
                child.bind('<FocusIn>', reveal, add='+')
                child.bind('<MouseWheel>', lambda e: canvas.yview_scroll(-1 if e.delta > 0 else 1, 'units'), add='+')
                child.bind('<Button-4>', lambda e: canvas.yview_scroll(-1, 'units'), add='+')
                child.bind('<Button-5>', lambda e: canvas.yview_scroll(1, 'units'), add='+')
                bind_controls(child)
        bind_controls(panel)
        self.window.deiconify()
        self.window.wait_visibility()
        self.window.grab_set()
        if first:
            first.focus_set()

    def refresh_error(self, field):
        label = self.errors[field.key]
        if not label.winfo_manager():
            return
        error = validate_field(field, self.values[field.key].get())
        if error:
            label.configure(text=error)
        else:
            label.pack_forget()

    def save(self):
        result = {key: value.get() for key, value in self.values.items()}
        valid = True
        for field in self.fields:
            error = validate_field(field, result[field.key])
            label = self.errors[field.key]
            if error:
                label.configure(text=error)
                label.pack(anchor='w')
                valid = False
            else:
                label.pack_forget()
        if valid:
            self.result = result
            self.window.destroy()

    def run(self):
        try:
            if self.window.winfo_exists():
                self.parent.wait_window(self.window)
            return self.result
        finally:
            restore_grab(self.previous_grab)


def legacy_form(parent, title, fields):
    return FormDialog(parent, title, [FieldSpec(k, v) for k, v in fields]).run()


class FlowBar(ttk.Frame):

    def __init__(self, master):
        super().__init__(master, height=34)
        self.buttons = []
        self.job = None
        self.layout = None
        self.pack_propagate(False)
        self.bind('<Configure>', self.schedule)
        self.bind('<Destroy>', self.cancel)

    def cancel(self, event=None):
        if self.job:
            self.after_cancel(self.job)
            self.job = None

    def schedule(self, event=None):
        if self.job:
            self.after_cancel(self.job)
        self.job = self.after_idle(self.reflow)

    def add(self, label, fn):
        button = ttk.Button(self, text=label, command=fn)
        return self.add_widget(button)

    def add_widget(self, widget):
        """Wrap any child control, including a label + input group."""
        self.buttons.append(widget)
        self.schedule()
        return widget

    def reflow(self):
        self.job = None
        if not self.winfo_exists():
            return
        width = max(1, self.winfo_width())
        x = y = 0
        positions = []
        height = max((b.winfo_reqheight() for b in self.buttons), default=30) + 4
        for b in self.buttons:
            w = min(width, b.winfo_reqwidth())
            if x and x + w > width:
                y += height
                x = 0
            positions.append((x, y, w))
            x += w + 5
        if positions == self.layout:
            return
        self.layout = positions
        self.configure(height=y + height)
        for b, (x, y, w) in zip(self.buttons, positions):
            b.place(x=x, y=y, width=w, height=height - 4)
