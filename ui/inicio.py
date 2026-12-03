"""Inicio: guided monthly work, using existing administrative actions."""
import tkinter as tk
from tkinter import ttk

from ui.inicio_datos import overview, stages
from ui.kit import FONT, button, status_label


class DashboardScroll(tk.Frame):
    """A single scrollable dashboard; no global mouse wheel bindings."""
    def __init__(self, parent, palette):
        super().__init__(parent, bg=palette.background)
        self.canvas = tk.Canvas(self, bg=palette.background, highlightthickness=0)
        scroll = ttk.Scrollbar(self, orient='vertical', command=self.canvas.yview)
        self.canvas.configure(yscrollcommand=scroll.set)
        scroll.pack(side='right', fill='y')
        self.canvas.pack(side='left', fill='both', expand=True)
        self.content = tk.Frame(self.canvas, bg=palette.background)
        self.item = self.canvas.create_window(0, 0, window=self.content, anchor='nw')
        self.content.bind('<Configure>', self.update_region)
        self.canvas.bind('<Configure>', self.resize)

    def update_region(self, _event=None):
        self.canvas.configure(scrollregion=self.canvas.bbox('all'))

    def resize(self, event):
        self.canvas.itemconfigure(self.item, width=event.width)
        self.update_region()

    def wheel(self, event):
        direction = -1 if event.num == 4 or event.delta > 0 else 1
        self.canvas.yview_scroll(direction * 3, 'units')
        return 'break'

    def bind_children(self, widget):
        # Tab to an off-screen action scrolls it into view.
        for sequence in ('<MouseWheel>', '<Button-4>', '<Button-5>'):
            widget.bind(sequence, self.wheel, add='+')
        if isinstance(widget, ttk.Button):
            widget.bind('<FocusIn>', lambda e: self.reveal(e.widget), add='+')
        for child in widget.winfo_children():
            self.bind_children(child)

    def reveal(self, widget):
        self.update_idletasks()
        y = widget.winfo_rooty() - self.content.winfo_rooty()
        bottom = y + widget.winfo_height()
        top_visible = self.canvas.canvasy(0)
        height = self.canvas.winfo_height()
        extent = max(1, self.content.winfo_height())
        if y < top_visible:
            self.canvas.yview_moveto(y / extent)
        elif bottom > top_visible + height:
            self.canvas.yview_moveto((bottom - height + 8) / extent)


class AdaptiveGrid(tk.Frame):
    def __init__(self, parent, palette, max_columns, minimum_width):
        super().__init__(parent, bg=palette.background)
        self.cards = []
        self.maximum = max_columns
        self.minimum = minimum_width
        self.columns = 0
        self.bind('<Configure>', self.layout)

    def add(self, card):
        self.cards.append(card)

    def layout(self, event=None):
        width = event.width if event else self.winfo_width()
        count = max(1, min(self.maximum, width // self.minimum))
        if count == 4 and self.maximum in (5, 6):
            count = 3
        if self.columns == count:
            return
        self.columns = count
        for index in range(self.maximum):
            self.columnconfigure(index, weight=1 if index < count else 0, uniform='cards' if index < count else '')
        for index, card in enumerate(self.cards):
            card.grid(row=index // count, column=index % count, sticky='nsew', padx=(0, 6), pady=(0, 6))


class BaseInicio:
    def dashboard(self):
        self.month_data = overview(self.c, self.pid, self.emp.get())
        data = self.month_data
        create = self.btn('Crear mes', self.new_period) if data.period is None else None
        if create is None:
            import_button = self.btn('Importar Excel', self.import_file)
            import_button.configure(style='Primary.TButton')
            if data.closed:
                import_button.state(['disabled'])
        else:
            create.configure(style='Primary.TButton')
        view = DashboardScroll(self.body, self.palette)
        view.pack(fill='both', expand=True)
        self.dashboard_scroll = view
        self.dashboard_root = view.content
        self.dashboard_actions = {}
        self.welcome_panel(view.content)
        if data.period is None:
            title = 'Selecciona o crea un mes para empezar.'
        elif data.closed:
            title = 'Periodo cerrado · consulta los registros históricos.'
        else:
            title = 'Organiza el trabajo del mes desde aquí.'
        self._dashboard_label(view.content, title, muted=True).pack(anchor='w', pady=(0, 8))
        self._dashboard_metrics(data)
        self._dashboard_flow(data)
        self._dashboard_pending(data)
        self._dashboard_groups(data)
        view.bind_children(view.canvas)

    def _dashboard_label(self, parent, text, muted=False, size=10, bold=False, surface=False, **kwargs):
        color = self.palette.muted if muted else self.palette.text
        bg = self.palette.surface if surface else self.palette.background
        return tk.Label(parent, text=text, fg=color, bg=bg,
                        font=(FONT, size, 'bold' if bold else 'normal'), **kwargs)

    def _dashboard_section(self, text):
        self._dashboard_label(self.dashboard_root, text, size=13, bold=True).pack(anchor='w', pady=(10, 5))

    def _dashboard_card(self, parent, padding=8):
        return tk.Frame(parent, bg=self.palette.surface, padx=padding, pady=padding,
                        bd=0, highlightthickness=0)

    def _dashboard_metrics(self, data):
        grid = AdaptiveGrid(self.dashboard_root, self.palette, 3, 150)
        grid.pack(fill='x')
        metrics = [('Total registrado', data.total), ('Pagado', data.paid),
                   ('Por pagar', data.pending)]
        for label, value in metrics:
            card = self._dashboard_card(grid)
            self._dashboard_label(card, label, muted=True, surface=True).pack(anchor='w')
            shown = f'S/ {value:,.2f}' if data.links else '—'
            self._dashboard_label(card, shown, size=15, bold=True, surface=True).pack(anchor='w', pady=(3, 0))
            grid.add(card)
        grid.layout()
        supporting = (f'Descuentos: S/ {data.discounts:,.2f}     ·     Adicionales: S/ {data.extras:,.2f}'
                      if data.links else 'Descuentos: —     ·     Adicionales: —')
        self._dashboard_label(self.dashboard_root, supporting, size=10, bold=True, anchor='w').pack(fill='x', pady=(1, 2))
        note = (f'{data.links} vínculos · {len(data.missing)} sin importe. '
                'Totales registrados, incluidos los históricos sin validar.') if data.period else 'Los importes aparecerán cuando cargues datos.'
        label = self._dashboard_label(self.dashboard_root, note, muted=True, size=9, justify='left', anchor='w')
        label.pack(fill='x', anchor='w')
        label.bind('<Configure>', lambda e: label.configure(wraplength=max(1, e.width-8)))

    def _dashboard_flow(self, data):
        self._dashboard_section('Flujo del mes')
        grid = AdaptiveGrid(self.dashboard_root, self.palette, 6, 135)
        grid.pack(fill='x')
        steps = (
            ('Importar', 'Importar Excel', self.import_file if data.period else self.new_period),
            ('Revisar asistencia', 'Asistencia', lambda: self._dashboard_go('Asistencia', data.attendance_pending)),
            ('Calcular', 'Sueldos', lambda: self._dashboard_go('Sueldos', data.to_calculate, 'Selecciona un vínculo y pulsa Calcular.')),
            ('Validar', 'Validar importes', lambda: self._dashboard_go('Sueldos', data.invalid, 'Comprueba el importe o utiliza Validar histórico.')),
            ('Pagar', 'Revisar pagos', lambda: self._dashboard_go('Sueldos', data.ready_to_pay or data.unpaid, 'Marca como pagado solo después de confirmar el pago.')),
            ('Cerrar', 'Revisar cierre', self._dashboard_close),
        )
        for index, ((label, action, command), (state, tone)) in enumerate(zip(steps, stages(data)), 1):
            card = self._dashboard_card(grid, 6)
            self._dashboard_label(card, f'{index:02d}  {label}', bold=True, size=9, surface=True).pack(anchor='w')
            status = status_label(card, state, tone)
            status.pack(anchor='w', pady=4, fill='x')
            if index == 1 and not data.period:
                action = 'Crear mes'
            if index == 6 and data.closed:
                action = 'Ver cierre'
            control = button(card, action, command)
            control.pack(fill='x')
            if (not data.period and index != 1) or (data.closed and index == 1):
                control.state(['disabled'])
            self.dashboard_actions[f'stage{index}'] = control
            grid.add(card)
        grid.layout()
        label = self._dashboard_label(self.dashboard_root,
            'Estados según los datos existentes; validar un importe histórico no equivale a recalcularlo.',
            muted=True, size=9, justify='left', anchor='w')
        label.pack(fill='x')
        label.bind('<Configure>', lambda e: label.configure(wraplength=max(1, e.width-8)))

    def _dashboard_pending(self, data):
        self._dashboard_section('Pendientes')
        panel = self._dashboard_card(self.dashboard_root, 6)
        panel.pack(fill='x')
        invalid = len(data.invalid)
        attendance = len(data.attendance_pending)
        docs = len(data.documents_pending)
        unpaid = len(data.unpaid)
        closure = 'Cerrado' if data.closed else 'Abierto · todo el mes' if data.period else 'Sin mes'
        rows = (
            ('Importes por validar', f'{invalid} · {len(data.missing)} sin importe', invalid, 'Revisar importes',
             lambda: self._dashboard_go('Sueldos', data.invalid, 'Revisa los importes pendientes.')),
            ('Asistencias por revisar', f'{attendance}' if data.attendance_count else 'Sin registros', attendance, 'Asistencia',
             lambda: self._dashboard_go('Asistencia', data.attendance_pending)),
            ('Documentos sin revisar', f'{docs}' + (f' · {data.global_documents_pending} sin mes' if data.global_documents_pending else ''), docs, 'Documentos',
             lambda: self._dashboard_go('Lectura de documentos', data.documents_pending)),
            ('Pagos pendientes', f'{unpaid} · {len(data.ready_to_pay)} validados', unpaid, 'Revisar pagos',
             lambda: self._dashboard_go('Sueldos', data.ready_to_pay or data.unpaid, 'Revisa el estado de pago de los vínculos.')),
            ('Cierre del periodo', closure, bool(data.period and not data.closed), 'Ver cierre', self._dashboard_close),
        )
        panel.columnconfigure(0, weight=1)
        panel.columnconfigure(1, weight=1)
        for index, (name, count, pending, label, action) in enumerate(rows):
            self._dashboard_label(panel, name, bold=True, size=10, surface=True, anchor='w').grid(row=index, column=0, sticky='ew', padx=4, pady=3)
            tone = 'warning' if pending else 'neutral'
            chip = status_label(panel, count, tone)
            chip.grid(row=index, column=1, sticky='w', padx=4, pady=3)
            control = button(panel, label, action)
            control.grid(row=index, column=2, sticky='e', padx=4, pady=2)
            if data.period is None:
                control.state(['disabled'])
            self.dashboard_actions[f'pending{index}'] = control
        if data.period and data.company != 'Todas':
            note = self._dashboard_label(self.dashboard_root,
                'El resumen sigue la empresa seleccionada. Los documentos sin asignar son compartidos y el cierre afecta a todas las empresas.',
                muted=True, size=9, justify='left', anchor='w')
            note.pack(fill='x', pady=(3, 0))
            note.bind('<Configure>', lambda e: note.configure(wraplength=max(1, e.width-8)))

    def _dashboard_groups(self, data):
        self._dashboard_section('Resumen por empresa y proyecto')
        if not data.groups:
            self._dashboard_label(self.dashboard_root, 'Aún no hay registros para este periodo y empresa.', muted=True).pack(anchor='w')
            return
        frame = tk.Frame(self.dashboard_root, bg=self.palette.background)
        frame.pack(fill='x', pady=(0, 6))
        columns = ('Empresa', 'Proyecto', 'Vínculos', 'Total registrado')
        tree = ttk.Treeview(frame, columns=columns, show='headings', height=min(5, len(data.groups)))
        scroll = ttk.Scrollbar(frame, orient='vertical', command=tree.yview)
        tree.configure(yscrollcommand=scroll.set)
        scroll.pack(side='right', fill='y')
        tree.pack(fill='x')
        for name, width in zip(columns, (100, 180, 65, 140)):
            tree.heading(name, text=name)
            tree.column(name, width=width, minwidth=55, anchor='e' if name in columns[2:] else 'w')
        for company, project, count, value in data.groups:
            tree.insert('', 'end', values=(company, project, count, f'S/ {value:,.2f}'))
        self.tree = tree

    def _dashboard_go(self, module, ids=(), hint=''):
        """Navigate and select the first matching row; never approve or pay."""
        self.show(module)
        tree = getattr(self, 'tree', None)
        if tree is not None and tree.winfo_exists():
            target = next((item for item in ids if tree.exists(item)), None)
            if target:
                tree.selection_set(target)
                tree.focus(target)
                tree.see(target)
                tree.focus_set()
                if module == 'Asistencia':
                    view = self.attendance_view
                    view.selected_row()
                    view.notebook.select(view.list_page)
        if hint:
            self.navigation.notify(hint)

    def _dashboard_close(self):
        """Review the full period, regardless of the company filter."""
        data = overview(self.c, self.pid)
        if not data.period:
            return
        win = tk.Toplevel(self)
        win.title('Revisión de cierre')
        win.transient(self)
        win.grab_set()
        panel = ttk.Frame(win, padding=18)
        panel.pack(fill='both', expand=True)
        ttk.Label(panel, text=f"{data.period['mes']} de {data.period['anio']}", font=(FONT, 15, 'bold')).pack(anchor='w')
        ttk.Label(panel, text='Alcance: todas las empresas. ' + ('Periodo cerrado.' if data.closed else 'Periodo abierto.'),
                  wraplength=440).pack(anchor='w', pady=(4, 12))
        for text in (f'{data.links} vínculos · {len(data.missing)} sin importe',
                     f'{len(data.invalid)} importes por validar',
                     f'{len(data.attendance_pending)} asistencias por revisar',
                     f'{len(data.documents_pending)-data.global_documents_pending} documentos del mes sin revisar',
                     f'{data.global_documents_pending} documentos sin mes (cola compartida)',
                     f'{len(data.unpaid)} vínculos sin pago confirmado'):
            ttk.Label(panel, text=text).pack(anchor='w', pady=2)
        ttk.Label(panel, text='El cierre no realiza pagos ni valida registros. Comprueba los pendientes antes de continuar.',
                  wraplength=440, style='Muted.TLabel').pack(anchor='w', pady=12)
        button(panel, 'Volver', win.destroy).pack(side='left')
        if not data.closed:
            def confirm():
                win.destroy()
                self.toggle_period()  # Existing explicit confirmation and audit.
            button(panel, 'Continuar al cierre', confirm, 'primary').pack(side='right')


class AdminInicio:
    """Preserve composition with BaseInicio; no second dashboard layer."""
    def dashboard(self):
        super().dashboard()
