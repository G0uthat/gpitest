"""Phase 1: navigation, period context and keyboard routing, without business rules."""
import tkinter as tk
from tkinter import ttk, simpledialog
from tkinter import font as tkfont
from ui.icons import icon
from ui.kit import FlowBar

GROUPS = (
    ('Diario', ('Inicio', 'Sueldos', 'Personal', 'Asistencia', 'Calendario de oficina')),
    ('Control', ('Lectura de documentos', 'Descuentos y horas extras', 'Historial', 'Reportes')),
    ('Administración', ('Papelera', 'Configuración')),
)
MODULES = tuple(name for _, names in GROUPS for name in names)
NEW_ACTIONS = {
    'Sueldos': 'Nuevo vínculo', 'Personal': 'Nueva ficha',
    'Asistencia': 'Registrar jornada', 'Calendario de oficina': 'Nuevo evento',
    'Lectura de documentos': 'Cargar documentos', 'Descuentos y horas extras': 'Nuevo ajuste',
}
OPEN_ACTIONS = {
    'Personal': 'Abrir ficha', 'Asistencia': 'Editar / aprobar',
    'Lectura de documentos': 'Revisar / OCR',
}




class Navigation:
    def __init__(self, app):
        self.app = app
        self.collapsed = False
        self.buttons = {}
        self.groups = []
        self.menu_signature = None
        self.year_menus = []
        self.icon_size = max(16, round(13 * app.winfo_fpixels('1p')))
        self.images = [icon(i, self.icon_size, app.palette.muted) for i in range(len(MODULES))]
        self.build_sidebar()
        self.main = tk.Frame(app, bg=app.palette.background)
        self.main.pack(side='left', fill='both', expand=True)
        self.configure_shell_styles()
        self.build_header()
        self.build_footer()
        self.install_shortcuts()

    def configure_shell_styles(self):
        palette = self.app.palette
        for name in ('Header', 'Footer'):
            self.app.style.configure(f'{name}.TFrame', background=palette.surface)
            self.app.style.configure(f'{name}.TLabel', background=palette.surface,
                                     foreground=palette.muted)

    def build_sidebar(self):
        font = tkfont.Font(root=self.app, family='Segoe UI', size=9, weight='bold')
        self.expanded_width = max(206, max(font.measure(self.display_name(n))
                                           for n in MODULES) + self.icon_size + 36)
        self.collapsed_width = max(55, self.icon_size + 32)
        p = self.app.palette
        self.side = tk.Frame(self.app, bg=p.background, width=self.expanded_width)
        self.side.pack(side='left', fill='y')
        self.side.pack_propagate(False)
        self.brand = tk.Label(self.side, text='Área de trabajo', bg=p.background, fg=p.text,
                              font=('Segoe UI', 12, 'bold'), anchor='w')
        self.brand.pack(fill='x', padx=14, pady=(9, 3))
        self.toggle = tk.Button(self.side, text='Contraer menú  «', command=self.collapse,
                                bg=p.button, fg=p.muted, activebackground=p.hover,
                                activeforeground=p.text, bd=0, pady=2, cursor='hand2',
                                relief='flat', highlightthickness=1,
                                highlightbackground=p.background, highlightcolor=p.primary,
                                takefocus=True)
        self.toggle.pack(fill='x', padx=8, pady=(0, 4))
        for group, names in GROUPS:
            label = tk.Label(self.side, text=group.upper(), bg=p.background, fg=p.muted,
                             font=('Segoe UI', 8, 'bold'), anchor='w')
            label.pack(fill='x', padx=13, pady=(5, 1))
            self.groups.append(label)
            for name in names:
                self.build_module_button(name)

    @staticmethod
    def display_name(name):
        return {'Lectura de documentos': 'Documentos',
                'Descuentos y horas extras': 'Descuentos y extras'}.get(name, name)

    def build_module_button(self, name):
        p = self.app.palette
        button = tk.Button(self.side, text=self.display_name(name),
                           image=self.images[MODULES.index(name)], compound='left',
                           anchor='w', padx=10, pady=2, bd=0, bg=p.background, fg=p.text,
                           height=self.icon_size + 4, relief='flat', highlightthickness=1,
                           highlightbackground=p.background, highlightcolor=p.primary,
                           activebackground=p.hover, activeforeground=p.text,
                           font=('Segoe UI', 9), cursor='hand2', takefocus=True,
                           command=lambda: self.app.show(name))
        button.pack(fill='x', padx=8, pady=1)
        button.bind('<Enter>', lambda event: self.hover(name))
        button.bind('<Leave>', lambda event: self.leave(name))
        button.bind('<FocusIn>', lambda event: self.hover(name))
        button.bind('<FocusOut>', lambda event: self.leave(name))
        self.buttons[name] = button

    def build_header(self):
        self.header = ttk.Frame(self.main, padding=(12, 8), style='Header.TFrame')
        self.header.pack(fill='x')
        self.context = FlowBar(self.header)
        self.context.configure(style='Header.TFrame')
        self.context.pack(fill='x')
        self.emp = self.combo('Empresa', 8, ['Todas', 'GPI', 'ERCON'])
        from ui.ayudas import hint
        hint(self.emp, 'Filtra la información por empresa. Todas muestra ambas empresas.')
        self.emp.set('Todas')
        self.emp.bind('<<ComboboxSelected>>', lambda event: self.app.show(self.app.module))
        self.year = self.combo('Año', 5)
        hint(self.year, 'Selecciona el año. Los meses se muestran dentro del año elegido.')
        self.year.bind('<<ComboboxSelected>>', self.choose_year)
        self.month = self.combo('Mes', 10)
        hint(self.month, 'Selecciona el mes que quieres consultar o editar.')
        hint(self.toggle, 'Contrae o expande el menú lateral para ganar espacio de trabajo.')
        self.month.bind('<<ComboboxSelected>>', self.choose_month)
        self.badge = ttk.Label(self.context, text='Sin mes', style='Neutral.Status.TLabel')
        hint(self.badge, 'Abierto permite editar; Cerrado protege los datos del periodo.')
        self.context.add_widget(self.badge)
        self.period_button = ttk.Menubutton(self.context, text='Carpetas', width=0, padding=(8, 5))
        self.period_menu = tk.Menu(self.period_button, tearoff=False)
        self.period_button.configure(menu=self.period_menu)
        self.context.add_widget(self.period_button)
        self.new_button = ttk.Button(self.context, text='+ Mes', command=self.app.new_period)
        self.context.add_widget(self.new_button)
        # Exports and existing dialogs continue using the original period string.
        # This unmapped control is not a second visible period selector.
        self.period = ttk.Combobox(self.header, state='readonly', takefocus=False)
        # Color contrast separates header and workspace without a heavy outline.

    def build_footer(self):
        footer = ttk.Frame(self.main, padding=(12, 4), style='Footer.TFrame')
        footer.pack(side='bottom', fill='x')
        if self.app.tk.call('tk', 'windowingsystem') == 'x11':
            ttk.Sizegrip(footer).pack(side='right', padx=(3, 0))
        ttk.Button(footer, text='Ayuda (F1)', command=self.app.contextual_help).pack(side='right', padx=(4, 0))
        ttk.Button(footer, text='Atajos', command=self.show_shortcuts).pack(side='right')
        ttk.Label(footer, text='Datos locales', style='Footer.TLabel').pack(side='right', padx=10)
        self.status = ttk.Label(footer, text='Listo', style='Footer.TLabel', anchor='w')
        self.status.pack(side='left', fill='x', expand=True)
        # No redundant outline around the status bar.

    def combo(self, title, width, values=()):
        group = ttk.Frame(self.context, style='Header.TFrame')
        ttk.Label(group, text=title, style='Header.TLabel').pack(side='left', padx=(0, 4))
        combo = ttk.Combobox(group, width=width, values=values, state='readonly')
        combo.pack(side='left')
        self.context.add_widget(group)
        return combo

    def collapse(self):
        self.collapsed = not self.collapsed
        self.side.configure(width=self.collapsed_width if self.collapsed else self.expanded_width)
        self.brand.configure(text='G/E' if self.collapsed else 'Área de trabajo',
                             font=('Segoe UI', 10 if self.collapsed else 12, 'bold'),
                             anchor='center' if self.collapsed else 'w')
        self.brand.pack_configure(padx=3 if self.collapsed else 14)
        self.toggle.configure(text='»' if self.collapsed else 'Contraer menú  «')
        for label, (group, _) in zip(self.groups, GROUPS):
            label.configure(text='—' if self.collapsed else group.upper())
        for name, button in self.buttons.items():
            button.configure(text='' if self.collapsed else self.display_name(name),
                             anchor='center' if self.collapsed else 'w')
        self.refresh()

    def hover(self, name):
        self.buttons[name].configure(bg=self.app.palette.hover)
        index = MODULES.index(name) + 1
        shortcut = f'  ·  Ctrl+{index}' if index <= 9 else ''
        self.status.configure(text=name + shortcut)

    def leave(self, name):
        self.paint_button(name)
        self.context_status()

    def paint_button(self, name):
        active = self.app.module == name
        p = self.app.palette
        self.buttons[name].configure(
            bg=p.selected if active else p.background,
            highlightbackground=p.selected if active else p.background,
            fg=p.text,
            font=('Segoe UI', 9, 'bold' if active else 'normal'),
        )

    def retheme_sidebar(self):
        p = self.app.palette
        self.side.configure(bg=p.background)
        self.brand.configure(bg=p.background, fg=p.text)
        self.toggle.configure(bg=p.button, fg=p.muted, activebackground=p.hover,
                              activeforeground=p.text, highlightbackground=p.background,
                              highlightcolor=p.primary)
        for label in self.groups:
            label.configure(bg=p.background, fg=p.muted)
        self.images = [icon(i, self.icon_size, p.muted) for i in range(len(MODULES))]
        for index, name in enumerate(MODULES):
            self.buttons[name].configure(image=self.images[index], activebackground=p.hover,
                                         activeforeground=p.text, highlightcolor=p.primary)
            self.paint_button(name)

    def context_status(self):
        app = self.app
        if app.module == 'Historial':
            text = f'Historial  ·  {app.emp.get()}  ·  Todos los periodos'
        elif app.module == 'Personal':
            text = f'Personal  ·  Fichas permanentes  ·  {app.period.get()}'
        elif app.module == 'Papelera':
            text = 'Papelera  ·  Registros retirados de todos los periodos'
        else:
            text = f'{app.module}  ·  {app.emp.get()}  ·  {app.period.get()}'
        self.status.configure(text=text)

    def notify(self, message):
        self.status.configure(text=message)

    def refresh(self):
        for name in self.buttons:
            self.paint_button(name)
        self.sync_period()
        self.context_status()

    def sync_period(self):
        app = self.app
        periods = getattr(app, 'periods', [])
        year = getattr(app, 'year', 2026)
        current = next((p for p in periods if p['id'] == app.pid), None)
        if current is not None:
            year = current['anio']
        years = sorted({r[0] for r in app.c.execute('SELECT anio FROM anios')} |
                       {p['anio'] for p in periods} | {year})
        self.year.configure(values=[str(y) for y in years])
        self.year.set(str(year))
        self.month.configure(values=['Sin mes'] + [p['mes'] for p in periods if p['anio'] == year])
        self.month.set(current['mes'] if current else 'Sin mes')
        text, tone = ('Sin mes', 'Neutral') if current is None else (
            ('Cerrado', 'Neutral') if current['cerrado'] else ('Abierto', 'Success'))
        self.badge.configure(text=text, style=f'{tone}.Status.TLabel')
        self.refresh_folder_menu(years, periods)

    def refresh_folder_menu(self, years, periods):
        signature = (tuple(years), tuple((p['id'], p['anio'], p['mes'], p['cerrado']) for p in periods))
        if signature == self.menu_signature:
            return
        self.menu_signature = signature
        app = self.app
        self.period_menu.delete(0, 'end')
        for menu in self.year_menus:
            menu.destroy()
        self.year_menus.clear()
        self.period_menu.add_command(label='Crear año', command=getattr(app, 'new_year', app.new_period))
        self.period_menu.add_command(label='Crear mes', command=app.new_period)
        self.period_menu.add_separator()
        for y in years:
            submenu = tk.Menu(self.period_menu, tearoff=False)
            submenu.add_command(label='Seleccionar año', command=lambda y=y: self.select(y, None))
            for period in periods:
                if period['anio'] == y:
                    label = period['mes'] + (' · Cerrado' if period['cerrado'] else '')
                    submenu.add_command(label=label, command=lambda y=y, p=period: self.select(y, p['id']))
            self.period_menu.add_cascade(label=str(y), menu=submenu)
            self.year_menus.append(submenu)

    def choose_year(self, event=None):
        self.select(int(self.year.get()), None)

    def choose_month(self, event=None):
        year = int(self.year.get())
        period = next((p for p in self.app.periods if p['anio'] == year and p['mes'] == self.month.get()), None)
        self.select(year, period['id'] if period else None)

    def select(self, year, period):
        self.app.year = year
        self.app.pid = period
        self.app.refresh_periods()
        self.app.show(self.app.module)

    def show_shortcuts(self):
        window = tk.Toplevel(self.app)
        window.title('Atajos de teclado')
        window.transient(self.app)
        window.resizable(False, False)
        content = ttk.Frame(window, padding=16)
        content.pack(fill='both', expand=True)
        ttk.Label(content, text='Navegación rápida', font=('Segoe UI', 14, 'bold')).grid(
            row=0, column=0, columnspan=2, sticky='w', pady=(0, 12))
        entries = [('Ctrl + F', 'Buscar en la vista'), ('Ctrl + N', 'Crear registro o periodo'),
                   ('Enter', 'Abrir la fila seleccionada'), ('Supr', 'Enviar a papelera (con confirmación)'),
                   ('Esc', 'Cerrar diálogo'), ('Tab', 'Siguiente control'), ('F11', 'Maximizar / restaurar')]
        entries.extend((f'Ctrl + {i}', name) for i, name in enumerate(MODULES[:9], 1))
        for row, (key, meaning) in enumerate(entries, 1):
            ttk.Label(content, text=key, font=('Segoe UI', 10, 'bold')).grid(
                row=row, column=0, sticky='w', padx=(0, 16), pady=2)
            ttk.Label(content, text=meaning).grid(row=row, column=1, sticky='w', pady=2)
        ttk.Button(content, text='Cerrar', command=window.destroy).grid(
            row=len(entries) + 1, column=1, sticky='e', pady=(12, 0))
        window.focus_set()

    def install_shortcuts(self):
        app = self.app
        for i, name in enumerate(MODULES[:9], 1):
            app.bind(f'<Control-Key-{i}>', lambda e, n=name: self.shortcut(e, lambda: app.show(n)), add='+')
        for seq, fn in (('<F1>', app.contextual_help), ('<Control-f>', self.find), ('<Control-n>', self.new),
                        ('<Return>', self.open_selected), ('<Delete>', self.delete_selected)):
            app.bind(seq, lambda e, fn=fn: self.shortcut(e, fn), add='+')
        app.bind_all('<Escape>', self.escape, add='+')

    def shortcut(self, event, action):
        if event.widget.winfo_toplevel() != self.app or self.app.grab_current():
            return None
        if event.keysym in ('Return', 'Delete') and not isinstance(event.widget, ttk.Treeview):
            return None
        action()
        return 'break'

    def escape(self, event):
        # Respect existing date-picker/form close handlers and only close real dialogs.
        try:
            window = event.widget.winfo_toplevel()
            if window is self.app and getattr(self.app, '_guided_tour', None):
                self.app._guided_tour.close()
                return 'break'
            if isinstance(window, tk.Toplevel) and window.winfo_exists():
                handler = window.protocol('WM_DELETE_WINDOW')
                if handler:
                    window.tk.eval(handler)
                else:
                    window.destroy()
                return 'break'
        except (AttributeError, tk.TclError):
            pass
        return None

    def controls(self, root):
        for child in root.winfo_children():
            yield child
            yield from self.controls(child)

    def action(self, label):
        for widget in self.controls(self.app.body):
            if isinstance(widget, ttk.Button) and widget.cget('text') == label and not widget.instate(['disabled']):
                widget.invoke()
                return True
        if self.app.module == 'Sueldos':
            view = getattr(self.app, 'payroll_view', None)
            if view and view.invoke(label):
                return True
        self.status.configure(text='Esta acción no está disponible en la vista actual.')
        return False

    def find(self):
        app = self.app
        variable = getattr(app, 'search', None)
        if variable is not None:
            for widget in self.controls(app.body):
                if isinstance(widget, ttk.Entry) and str(widget.cget('textvariable')) == str(variable):
                    widget.focus_set()
                    widget.selection_range(0, 'end')
                    return
        tree = getattr(app, 'tree', None)
        if tree is None or not tree.winfo_exists():
            self.status.configure(text='No hay una tabla en esta vista para buscar.')
            return
        text = simpledialog.askstring('Buscar en la tabla', 'Texto que deseas encontrar:', parent=app)
        if not text:
            return
        for row in tree.get_children():
            if text.casefold() in ' '.join(map(str, tree.item(row, 'values'))).casefold():
                tree.selection_set(row)
                tree.see(row)
                tree.focus(row)
                tree.focus_set()
                return
        self.status.configure(text='No se encontraron coincidencias.')

    def new(self):
        if self.app.module == 'Inicio':
            self.app.new_period()
        else:
            self.action(NEW_ACTIONS.get(self.app.module, ''))

    def open_selected(self):
        tree = getattr(self.app, 'tree', None)
        if tree is not None and tree.winfo_exists() and tree.selection():
            if self.app.module in ('Sueldos', 'Historial', 'Reportes'):
                self.app.person_detail()
            else:
                self.action(OPEN_ACTIONS.get(self.app.module, ''))
        else:
            self.status.configure(text='Selecciona una fila primero.')

    def delete_selected(self):
        if self.app.module not in ('Sueldos', 'Asistencia', 'Lectura de documentos', 'Descuentos y horas extras'):
            self.status.configure(text='La eliminación no está disponible en esta vista.')
            return
        tree = getattr(self.app, 'tree', None)
        if tree is not None and tree.winfo_exists() and tree.selection():
            self.action('Papelera')
        else:
            self.status.configure(text='Selecciona una fila primero.')
