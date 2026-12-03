"""Monthly attendance calendar and selection-based batch approval."""
import calendar
import datetime as dt
import json
import tkinter as tk
from tkinter import ttk, messagebox
from ui.kit import button, restore_grab
import services as svc
from motor import jornada_min


def attendance_tone(row):
    if row is None:
        return 'neutral'
    if not row['aprobado'] or row['esperados'] is None or row['minutos'] is None:
        return 'warning'
    if row['estado'] == 'Inasistencia' or row['minutos'] < row['esperados']:
        return 'danger'
    return 'success'


def approve_rows(connection, records):
    """Use the existing service, atomically; no inferred hours or status changes."""
    with connection:
        for row in records:
            if row['eliminado'] or row['esperados'] is None or row['minutos'] is None or row['estado'] == 'Pendiente':
                raise ValueError('Completa y revisa las jornadas seleccionadas antes de aprobarlas.')
            marks = json.loads(row['marcas'] or '[]')
            if row['estado'] == 'Marcado' and jornada_min(marks, row['refrigerio'], bool(row['nocturno'])) != row['minutos']:
                raise ValueError('Las horas registradas no coinciden con las marcaciones. Revisa la jornada.')
            svc.save_att(connection, row['pago'], row['fecha'], marks,
                         row['refrigerio'], row['esperados'], row['estado'], True,
                         bool(row['nocturno']), row['minutos'], row['nota'], row['documento'], True)


class AttendanceView:
    def __init__(self, app, table_renderer):
        self.app = app
        self.period = app.c.execute('SELECT * FROM periodos WHERE id=?', (app.pid,)).fetchone()
        self.links = app.rows()
        self.notebook = ttk.Notebook(app.body)
        self.notebook.pack(fill='both', expand=True)
        self.calendar = ttk.Frame(self.notebook, padding=8)
        self.list_page = ttk.Frame(self.notebook)
        self.notebook.add(self.calendar, text='Calendario mensual')
        self.notebook.add(self.list_page, text='Lista / exportación')
        self.notebook.select(self.calendar)
        # Keep the complete original table for export and existing actions.
        old = app.body
        try:
            app.body = self.list_page
            table_renderer()
        finally:
            app.body = old
        self.tree = app.tree
        self.tree.bind('<<TreeviewSelect>>', self.selected_row, add='+')
        self.build_calendar()

    def build_calendar(self):
        if not self.period or not self.links or self.period['mes'] not in svc.MONTHS:
            ttk.Label(self.calendar, text='Aún no hay vínculos en este mes. Importa Excel o crea un vínculo en Sueldos.',
                      wraplength=450).pack(pady=30)
            return
        head = ttk.Frame(self.calendar)
        head.pack(fill='x')
        ttk.Label(head, text='Trabajador / vínculo').pack(anchor='w')
        names = [f"{r['apellidos']} {r['nombres']} · {r['empresa']} · {r['regimen']}" for r in self.links]
        from ui.ayudas import hint
        self.combo = ttk.Combobox(head, values=names, state='readonly')
        hint(self.combo, 'Selecciona el vínculo laboral cuya asistencia quieres consultar o editar.')
        self.combo.pack(fill='x', pady=(3, 6))
        preferred = getattr(self.app, '_attendance_pay', None)
        self.combo.current(next((i for i,r in enumerate(self.links) if r['id'] == preferred), 0))
        self.combo.bind('<<ComboboxSelected>>', self.change_worker)
        bottom = ttk.Frame(self.calendar)
        bottom.pack(side='bottom', fill='x', pady=(4, 0))
        self.batch_button = button(bottom, 'Elegir días para aprobar', self.batch)
        self.batch_button.pack(side='right', padx=(6, 0))
        ttk.Label(bottom, text='Verde: aprobado · Ámbar: revisar · Rojo: faltante · Gris: sin registro',
                  style='Muted.TLabel', wraplength=370).pack(side='left', fill='x', expand=True)
        self.board = ttk.Frame(self.calendar)
        self.board.pack(fill='both', expand=True)
        self.render_days()

    def change_worker(self, event=None):
        self.tree.selection_remove(*self.tree.selection())
        self.render_days()

    def render_days(self):
        if not hasattr(self, 'combo') or self.combo.current() < 0:
            return
        self.pay = self.links[self.combo.current()]['id']
        self.app._attendance_pay = self.pay
        for child in self.board.winfo_children():
            child.destroy()
        self.year = self.period['anio']
        self.month = svc.MONTHS.index(self.period['mes']) + 1
        self.records = {r['fecha']: r for r in self.app.c.execute(
            'SELECT * FROM asistencia WHERE pago=? AND eliminado=0', (self.pay,))}
        palette = self.app.palette
        colors = {'neutral': palette.button, 'warning': palette.warning_bg,
                  'danger': palette.danger_bg, 'success': palette.success_bg}
        for col, name in enumerate(('Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom')):
            ttk.Label(self.board, text=name, anchor='center').grid(row=0, column=col, sticky='ew')
            self.board.columnconfigure(col, weight=1, uniform='day')
        self.day_buttons = {}
        for row, week in enumerate(calendar.monthcalendar(self.year, self.month), 1):
            self.board.rowconfigure(row, weight=1, uniform='week')
            for col, day in enumerate(week):
                if not day:
                    continue
                date = dt.date(self.year, self.month, day).isoformat()
                record = self.records.get(date)
                tone = attendance_tone(record)
                label = 'Sin registro' if not record else ('Revisar' if tone == 'warning' else 'Aprobado')
                if record and tone == 'danger':
                    label = 'Faltante'
                text = f'{day}\n{label}'
                control = tk.Button(self.board, text=text, font=('Segoe UI', 9), bd=0,
                                    bg=colors[tone], fg=palette.text, relief='flat',
                                    activebackground=palette.selected, padx=0, pady=0,
                                    command=lambda value=date: self.edit_day(value))
                from ui.ayudas import hint
                hint(control, f'{date} · Pulsa para revisar la jornada.' if record else f'{date} · Sin registro no significa falta. Pulsa para registrar la jornada si corresponde.')
                control.grid(row=row, column=col, sticky='nsew', padx=2, pady=2)
                self.day_buttons[date] = control

    def edit_day(self, date):
        record = self.records.get(date)
        if record:
            self.tree.selection_set(record['id'])
        else:
            self.tree.selection_remove(*self.tree.selection())
        self.app.att_form(self.pay, record, date=date)

    def selected_row(self, event=None):
        if not hasattr(self, 'combo') or not self.tree.selection():
            return
        record = self.app.c.execute('SELECT pago FROM asistencia WHERE id=?', (self.tree.selection()[0],)).fetchone()
        if record:
            idx = next((i for i,r in enumerate(self.links) if r['id'] == record['pago']), None)
            if idx is not None and idx != self.combo.current():
                self.combo.current(idx)
                self.render_days()

    def batch(self):
        app = self.app
        if not app.open_period():
            return
        records = [r for r in self.records.values() if not r['aprobado']]
        if not records:
            app.navigation.notify('No hay jornadas pendientes para este vínculo.')
            return
        win = tk.Toplevel(app)
        win.title('Aprobar jornadas seleccionadas')
        win.transient(app)
        prior = app.grab_current()
        win.grab_set()
        panel = ttk.Frame(win, padding=12)
        panel.pack(fill='both', expand=True)
        ttk.Label(panel, text='Selecciona únicamente los días que ya verificaste.', wraplength=450).pack(anchor='w')
        tree = ttk.Treeview(panel, columns=('Fecha', 'Estado', 'Efectivos', 'Esperados'), show='headings', selectmode='extended', height=12)
        for col in tree['columns']:
            tree.heading(col, text=col)
            tree.column(col, width=100)
        for r in sorted(records, key=lambda item: item['fecha']):
            tree.insert('', 'end', iid=r['id'], values=(r['fecha'], r['estado'], r['minutos'] if r['minutos'] is not None else 'Sin dato', r['esperados'] if r['esperados'] is not None else 'Sin dato'))
        tree.pack(fill='both', expand=True, pady=8)
        def close():
            win.destroy()
            restore_grab(prior)
        def save():
            selected = set(tree.selection())
            if not selected:
                return
            if not messagebox.askyesno('Confirmar aprobación', f'¿Aprobar {len(selected)} jornadas verificadas?', parent=win):
                return
            def work():
                approve_rows(app.c, [r for r in records if r['id'] in selected])
                close()
                app.show(app.module)
                app.notice('Asistencia', 'Jornadas aprobadas. El importe requiere validación.')
            app.safe(work)
        actions = ttk.Frame(panel)
        actions.pack(fill='x')
        button(actions, 'Cancelar', close).pack(side='left')
        button(actions, 'Aprobar selección', save, 'primary').pack(side='right')
        win.bind('<Escape>', lambda e: close())
        win.protocol('WM_DELETE_WINDOW', close)
