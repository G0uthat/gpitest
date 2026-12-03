"""Phase 3: contextual payroll presentation; existing business actions are reused."""
from ui.kit import trace_for_widget
import tkinter as tk
from tkinter import ttk, messagebox
from decimal import InvalidOperation

from motor import dec, money
from storage import audit
import services as svc
from ui.kit import FlowBar, button, status_label, Toast

COLUMNS = ('Apellidos', 'Nombres', 'Empresa', 'Régimen', 'Proyecto', 'Sueldo',
           'Descuento', 'Adicional', 'A pagar', 'Estado', 'Validación', 'Periodo',
           'Cargo', 'Estado laboral', 'DNI')
DEFAULT_COLUMNS = ('Apellidos', 'Nombres', 'Empresa', 'Régimen', 'A pagar', 'Estado', 'Validación')
WIDTHS = (88, 115, 70, 78, 115, 90, 90, 90, 88, 92, 100, 110, 150, 110, 100)


def payment_actions(rows, opened, period):
    """Presentation eligibility only. Services still enforce all write checks."""
    single = len(rows) == 1
    current = bool(rows) and opened and all(r['periodo'] == period for r in rows)
    unpaid = current and all((r['estado'] or '').upper() != 'PAGADO' for r in rows)
    editable = single and unpaid
    amount = single and rows[0]['monto'] not in ('', None)
    return {
        'Ficha': single, 'Detalle de cálculo': single, 'Revisar': single,
        'Editar': editable, 'Calcular': editable, 'Pago combinado': editable,
        'Validar histórico': editable and amount and not rows[0]['importe_validado'],
        'Marcar pagado': unpaid and all(r['importe_validado'] and r['monto'] not in ('', None) for r in rows),
        'Reabrir pago': single and current and (rows[0]['estado'] or '').upper() == 'PAGADO',
        'Papelera': current,
    }


def payment_tone(row):
    if row['monto'] in ('', None):
        return 'neutral'
    if (row['estado'] or '').upper() == 'PAGADO' and row['importe_validado']:
        return 'success'
    if not row['importe_validado']:
        return 'warning'
    return 'pending'


def display_money(value):
    return 'Sin dato' if value in ('', None) else f'S/ {money(value):,.2f}'


class PayrollView:
    def __init__(self, app):
        self.app = app
        self.actions = {}
        self.menu_entries = {}
        self.opened = bool(app.c.execute(
            'SELECT 1 FROM periodos WHERE id=? AND eliminado=0 AND cerrado=0',
            (app.pid,)).fetchone())
        self.build_toolbar()
        app._payroll_filters('Sueldos')
        self.build_table()
        self.build_detail()
        trace_for_widget(app.tree, app.search, lambda *_: app.schedule_search())
        app.payroll_view = self
        app.fill_pay()
        app.tree.bind('<<TreeviewSelect>>', self.refresh_selection)
        app.tree.bind('<Double-1>', self.open_row)
        app.tree.bind('<Button-3>', self.context_menu)
        self.refresh_selection()

    def build_toolbar(self):
        app = self.app
        flow = app.bar._flow = FlowBar(app.bar)
        flow.pack(fill='x')
        for label, fn in [('Importar Excel', app.import_file), ('Nuevo vínculo', app.add_record)]:
            control = button(flow, label, fn, 'primary' if label == 'Importar Excel' else 'secondary')
            flow.add_widget(control)
            if not self.opened:
                control.state(['disabled'])
        self.review_button = button(flow, 'Revisar', app.open_review, 'primary')
        flow.add_widget(self.review_button)
        self.calc_button = button(flow, 'Calcular', app.calc)
        flow.add_widget(self.calc_button)
        self.pay_button = button(flow, 'Marcar pagado', app.mark)
        flow.add_widget(self.pay_button)
        self.actions = {
            'Ficha': app.person_detail, 'Editar': app.edit, 'Calcular': app.calc, 'Revisar': app.open_review,
            'Marcar pagado': app.mark, 'Detalle de cálculo': app.detail,
            'Pago combinado': app.combined, 'Validar histórico': app.validate_historical,
            'Reabrir pago': app.reopen_pay, 'Papelera': app.trash_pay,
        }
        more = self.menu_button(flow, 'Más acciones')
        for label in ('Ficha', 'Editar', 'Detalle de cálculo', 'Pago combinado',
                      'Validar histórico', 'Reabrir pago', 'Papelera'):
            if label == 'Papelera':
                more.add_separator()
            self.add_action(more, label)
        export = self.menu_button(flow, 'Exportar')
        for label, fn in [('Excel', lambda: app.export(True)), ('CSV', app.export),
                          ('PDF', app.export_pdf), ('Plantilla', app.export_template)]:
            export.add_command(label=label, command=fn)
        columns = self.menu_button(flow, 'Columnas')
        self.column_menu = columns
        self.column_vars = {}
        chosen = getattr(app, '_payroll_columns', DEFAULT_COLUMNS)
        for col in COLUMNS:
            var = tk.BooleanVar(value=col in chosen)
            self.column_vars[col] = var
            columns.add_checkbutton(label=col, variable=var, command=self.apply_columns)
        columns.add_separator()
        columns.add_command(label='Restablecer vista', command=self.reset_columns)
        self.undo_button = button(flow, 'Deshacer', app.undo_trash)
        if getattr(app, '_recent_trash', None):
            flow.add_widget(self.undo_button)
        app.total = ttk.Label(app.body, style='Muted.TLabel')
        app.total.pack(anchor='w', pady=(0, 7))
        self.empty_label = ttk.Label(app.body, style='Muted.TLabel', wraplength=580)

    def menu_button(self, flow, label):
        menu_button = ttk.Menubutton(flow, text=label, width=0, padding=(8, 5))
        menu = tk.Menu(menu_button, tearoff=False)
        menu_button.configure(menu=menu)
        flow.add_widget(menu_button)
        return menu

    def add_action(self, menu, label):
        menu.add_command(label=label, command=self.actions[label])
        self.menu_entries.setdefault(label, []).append((menu, menu.index('end')))

    def build_table(self):
        app = self.app
        self.region = ttk.Frame(app.body)
        self.region.pack(fill='both', expand=True)
        # Reuse the exact original table/columns to preserve export formats.
        body = app.body
        app.body = self.region
        try:
            app.table(COLUMNS, WIDTHS)
        finally:
            app.body = body
        self.table_frame = app.tree.master
        self.table_frame.pack_forget()
        self.table_frame.grid(row=0, column=0, sticky='nsew')
        self.region.columnconfigure(0, weight=1)
        self.region.rowconfigure(0, weight=1)
        for col in ('Sueldo', 'Descuento', 'Adicional', 'A pagar'):
            app.tree.column(col, anchor='e')
        app.tree.tag_configure('success', foreground=app.palette.success)
        app.tree.tag_configure('warning', foreground=app.palette.warning)
        app.tree.tag_configure('neutral', foreground=app.palette.muted)
        self.apply_columns()
        self.region.bind('<Configure>', self.layout_detail)
        self.context = tk.Menu(app.tree, tearoff=False)
        for label in ('Revisar', 'Ficha', 'Editar', 'Calcular', 'Detalle de cálculo',
                      'Validar histórico', 'Marcar pagado', 'Reabrir pago', 'Papelera'):
            self.add_action(self.context, label)

    def apply_columns(self):
        selected = tuple(col for col in COLUMNS if self.column_vars[col].get())
        if not selected:
            self.column_vars['Nombres'].set(True)
            selected = ('Nombres',)
        self.app._payroll_columns = selected
        self.app.tree.configure(displaycolumns=selected)

    def reset_columns(self):
        for col, var in self.column_vars.items():
            var.set(col in DEFAULT_COLUMNS)
        self.apply_columns()

    def build_detail(self):
        self.detail = ttk.Frame(self.region, padding=(12, 8))
        self.detail_title = ttk.Label(self.detail, text='Detalle del vínculo', font=('Segoe UI', 12, 'bold'))
        self.detail_title.pack(anchor='w')
        self.person = ttk.Label(self.detail, wraplength=230, font=('Segoe UI', 10, 'bold'))
        self.person.pack(anchor='w', pady=(4, 2))
        self.meta = ttk.Label(self.detail, wraplength=230, style='Muted.TLabel')
        self.meta.pack(anchor='w')
        self.badges = ttk.Frame(self.detail)
        self.badges.pack(anchor='w', pady=5)
        self.pay_badge = status_label(self.badges, '', 'neutral')
        self.pay_badge.pack(side='left', padx=(0, 5))
        self.valid_badge = status_label(self.badges, '', 'neutral')
        self.valid_badge.pack(side='left')
        self.amounts = ttk.Frame(self.detail)
        self.amounts.pack(fill='x')
        self.values = {}
        for index, (label, key) in enumerate((('Sueldo', 'sueldo'), ('Descuentos', 'descuento'),
                                              ('Adicionales', 'extra'), ('A pagar', 'monto'))):
            ttk.Label(self.amounts, text=label).grid(row=index, column=0, sticky='w', pady=2)
            val = ttk.Label(self.amounts, font=('Segoe UI', 10, 'bold' if key == 'monto' else 'normal'))
            val.grid(row=index, column=1, sticky='e', padx=(8, 0))
            self.values[key] = val
        self.amounts.columnconfigure(1, weight=1)
        self.quick = ttk.Frame(self.detail)
        self.quick.pack(fill='x', pady=(8, 0))
        ttk.Label(self.quick, text='Edición rápida', font=('Segoe UI', 10, 'bold')).pack(anchor='w')
        self.field = tk.StringVar(value='Proyecto')
        self.field_combo = ttk.Combobox(self.quick, textvariable=self.field, values=('Proyecto', 'Cargo', 'Sueldo'),
                                        state='readonly', width=13)
        self.field_combo.pack(fill='x', pady=(4, 2))
        self.field_combo.bind('<<ComboboxSelected>>', lambda _: self.load_quick())
        self.value = tk.StringVar()
        from ui.ayudas import hint
        hint(self.field_combo, 'Elige qué campo del vínculo modificar sin abrir el formulario completo.')
        self.entry = ttk.Entry(self.quick, textvariable=self.value, width=18)
        hint(self.entry, 'Introduce el nuevo valor del campo elegido. El importe quedará pendiente de validación.')
        self.entry.pack(fill='x')
        self.quick_error = ttk.Label(self.quick, style='Error.TLabel', wraplength=230)
        self.quick_error.pack(anchor='w')
        self.save = button(self.quick, 'Guardar cambio', self.save_quick)
        self.save.pack(anchor='w', pady=3)
        self.more_detail = button(self.detail, 'Ver importes y editar', self.toggle_compact)
        self.compact_expanded = False
        self.selected_id = None
        self.selected_row = None

    def layout_detail(self, event=None):
        if not hasattr(self, 'detail'):
            return
        selected = bool(self.app.tree.selection())
        wide = self.region.winfo_width() >= 870
        mode = ('wide' if wide else 'expanded' if self.compact_expanded else 'compact') if selected else 'hidden'
        if getattr(self, 'mode', None) == mode:
            return
        self.mode = mode
        self.detail.grid_forget()
        self.region.columnconfigure(1, weight=0)
        for widget in self.detail.winfo_children():
            widget.pack_forget()
            widget.grid_forget()
        self.detail.columnconfigure(0, weight=1)
        self.detail.columnconfigure(1, weight=0)
        if mode == 'wide':
            self.detail.grid(row=0, column=1, sticky='ns', padx=(6, 0))
            for row, widget in enumerate((self.detail_title, self.person, self.meta,
                                           self.badges, self.amounts, self.quick)):
                widget.grid(row=row, column=0, sticky='ew', pady=(2, 5))
        elif mode == 'compact':
            self.detail.grid(row=1, column=0, sticky='ew')
            self.person.grid(row=0, column=0, sticky='w')
            self.meta.grid(row=1, column=0, sticky='w')
            self.badges.grid(row=2, column=0, sticky='w')
            self.more_detail.configure(text='Ver importes y editar')
            self.more_detail.grid(row=0, column=1, rowspan=3, sticky='e', padx=8)
        elif mode == 'expanded':
            self.table_frame.grid_remove()
            self.detail.grid(row=0, column=0, sticky='nsew')
            self.detail.columnconfigure(1, weight=1)
            self.person.grid(row=0, column=0, sticky='w')
            self.meta.grid(row=1, column=0, sticky='w')
            self.badges.grid(row=0, column=1, rowspan=2, sticky='e')
            self.amounts.grid(row=2, column=0, sticky='new', padx=(0, 15), pady=8)
            self.quick.grid(row=2, column=1, sticky='new', pady=8)
            self.more_detail.configure(text='Volver a la tabla')
            self.more_detail.grid(row=3, column=0, sticky='w')
        else:
            self.detail.grid_forget()
        if mode != 'expanded':
            self.table_frame.grid()

    def toggle_compact(self):
        self.compact_expanded = not self.compact_expanded
        self.layout_detail()

    def refresh_selection(self, event=None):
        app = self.app
        ids = app.tree.selection()
        lookup = {r['id']: r for r in app.visible}
        rows = [lookup[i] for i in ids if i in lookup]
        enabled = payment_actions(rows, self.opened, app.pid)
        self.enabled = enabled
        for label, entries in self.menu_entries.items():
            for menu, index in entries:
                menu.entryconfigure(index, state='normal' if enabled[label] else 'disabled')
        from ui.ayudas import BUTTONS, normalize
        for label, control in [('Revisar', self.review_button), ('Calcular', self.calc_button), ('Marcar pagado', self.pay_button)]:
            control.state(['!disabled' if enabled[label] else 'disabled'])
            explanation = BUTTONS[normalize(label)]
            if not enabled[label]:
                if label == 'Revisar':
                    explanation = 'Selecciona un solo vínculo para revisar todos sus datos.'
                elif not self.opened:
                    explanation = 'Selecciona un periodo abierto para realizar esta operación.'
                elif not rows:
                    explanation = 'Selecciona un vínculo de la tabla para continuar.'
                elif label == 'Calcular' and len(rows) != 1:
                    explanation = 'Selecciona un solo vínculo para calcular su sueldo.'
                elif any((r['estado'] or '').upper() == 'PAGADO' for r in rows):
                    explanation = 'Hay un pago confirmado en la selección. Reabre el pago antes de modificarlo.'
                elif label == 'Marcar pagado':
                    explanation = 'Valida los importes de todos los vínculos seleccionados antes de marcar el pago.'
            control._gpi_hint = explanation
        self.selected_row = rows[0] if len(rows) == 1 else None
        if self.selected_row is not None:
            row = self.selected_row
            self.person.configure(text=f"{row['apellidos']} {row['nombres']}")
            self.meta.configure(text=f"{row['empresa']} · {row['regimen']} · {row['proyecto'] or 'Sin proyecto'}")
            paid = (row['estado'] or '').upper() == 'PAGADO'
            self.pay_badge.configure(text=row['estado'] or 'Sin dato', style=f"{'Success' if paid else 'Warning' if row['estado'] else 'Neutral'}.Status.TLabel")
            valid = bool(row['importe_validado']) and row['monto'] not in ('', None)
            tone = 'Success' if valid else 'Neutral' if row['monto'] in ('', None) else 'Warning'
            self.valid_badge.configure(text='Validado' if valid else 'Sin importe' if row['monto'] in ('', None) else 'Por revisar', style=f'{tone}.Status.TLabel')
            for key, label in self.values.items():
                label.configure(text=display_money(row[key]), foreground=app.palette.danger if key == 'descuento' and dec(row[key]) > 0 else app.palette.text)
            if self.selected_id != row['id']:
                self.selected_id = row['id']
                self.load_quick()
        else:
            self.selected_id = None
            self.compact_expanded = False
            self.person.configure(text=f'{len(rows)} vínculos seleccionados')
            self.meta.configure(text='Selecciona un solo vínculo para editar sus datos.')
            self.pay_badge.configure(text='Selección múltiple', style='Neutral.Status.TLabel')
            self.valid_badge.configure(text='', style='Neutral.Status.TLabel')
            for label in self.values.values():
                label.configure(text='—')
        for control in (self.entry, self.save, self.field_combo):
            control.state(['!disabled' if enabled['Editar'] else 'disabled'])
        self.layout_detail()
        if rows:
            app.navigation.notify(f'{len(rows)} vínculo(s) seleccionado(s)')

    def load_quick(self):
        if self.selected_row is not None:
            self.value.set(self.selected_row[self.field.get().lower()] or '')
        self.quick_error.configure(text='')

    def save_quick(self):
        app = self.app
        row = self.selected_row
        if row is None or not self.enabled['Editar']:
            return
        field = self.field.get().lower()
        if field not in ('proyecto', 'cargo', 'sueldo'):
            return
        value = self.value.get()
        try:
            if field == 'sueldo' and (not value or dec(value) < 0):
                raise ValueError()
        except (ValueError, InvalidOperation):
            self.quick_error.configure(text='Escribe un sueldo válido, mayor o igual a cero.')
            return
        if value == (row[field] or ''):
            return
        if not messagebox.askyesno('Guardar cambio', 'El importe quedará por validar, igual que al editar el vínculo. ¿Continuar?', parent=app):
            return
        try:
            current = svc.writable(app.c, row['id'])
            if current['periodo'] != app.pid:
                raise ValueError()
            with app.c:
                app.c.execute(f'UPDATE pagos SET {field}=?,importe_validado=0 WHERE id=?', (value, row['id']))
                audit(app.c, 'Editar vínculo', row['id'])
        except Exception:
            self.quick_error.configure(text='No se pudo guardar. Comprueba que el periodo esté abierto y el pago no esté confirmado.')
            return
        key = row['id']
        app.show('Sueldos')
        if app.tree.exists(key):
            app.tree.selection_set(key)
            app.tree.see(key)
        app.notice('Sueldos', 'Cambio guardado. Importe por validar.')
        Toast(app).show('Cambio guardado')

    def update_rows(self):
        tree = self.app.tree
        if hasattr(tree, "_sort_state"):
            col, descending = tree._sort_state
            tree._sort_state = (col, not descending)
            self.app.sort(col)
        for row in self.app.visible:
            tone = payment_tone(row)
            tags = tuple(tree.item(row['id'], 'tags')) + (tone,)
            tree.item(row['id'], tags=tags)
        if self.app.visible:
            self.empty_label.pack_forget()
        else:
            text = ('No hay coincidencias. Cambia la búsqueda o los filtros.' if self.app.rows() else
                    'Aún no hay registros. Selecciona un mes abierto y pulsa Importar Excel.')
            self.empty_label.configure(text=text)
            self.empty_label.pack(before=self.region, anchor='w', pady=(4, 8))
        self.refresh_selection()

    def open_row(self, event):
        row = self.app.tree.identify_row(event.y)
        if row:
            self.app.tree.selection_set(row)
            self.app.person_detail()

    def context_menu(self, event):
        row = self.app.tree.identify_row(event.y)
        if not row:
            return
        if row not in self.app.tree.selection():
            self.app.tree.selection_set(row)
        self.app.tree.focus(row)
        self.refresh_selection()
        try:
            self.context.tk_popup(event.x_root, event.y_root)
        finally:
            self.context.grab_release()

    def invoke(self, label):
        if label in self.actions and self.enabled.get(label):
            self.actions[label]()
            return True
        return False
