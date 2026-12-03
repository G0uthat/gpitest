"""One-screen month creation using existing import and copy services."""
from ui.kit import trace_for_widget
import datetime as dt
import tkinter as tk
from tkinter import ttk, filedialog
from ui.kit import button, restore_grab
from storage import audit
import services as svc

MODES = (
    ('empty', 'Mes vacío', 'Sin vínculos ni asistencias.'),
    ('import', 'Importar Excel', 'Crear el mes y abrir la revisión de importación.'),
    ('all', 'Copiar estructura', 'Todos los vínculos del mes de origen y sus condiciones.'),
    ('active', 'Copiar solo activos', 'Solo los vínculos activos y sus condiciones.'),
)


def new_month(app):
    year = app.year
    win = tk.Toplevel(app)
    win.title(f'Nuevo mes · {year}')
    win.transient(app)
    prior = app.grab_current()
    win.grab_set()
    panel = ttk.Frame(win, padding=16)
    panel.pack(fill='both', expand=True)
    ttk.Label(panel, text=f'Crear un mes en {year}', font=('Segoe UI', 16, 'bold')).pack(anchor='w')
    month = tk.StringVar(value=svc.MONTHS[dt.date.today().month - 1])
    from ui.ayudas import hint
    choice = ttk.Combobox(panel, textvariable=month, values=svc.MONTHS, state='readonly')
    hint(choice, 'Elige el mes que vas a crear dentro del año indicado.')
    choice.pack(fill='x', pady=8)
    mode = tk.StringVar(value='empty')
    for value, label, description in MODES:
        ttk.Radiobutton(panel, text=label, variable=mode, value=value).pack(anchor='w', pady=(4, 0))
        ttk.Label(panel, text=description, style='Muted.TLabel', wraplength=430).pack(anchor='w', padx=22)
    source_rows = [r for r in app.periods if not r['eliminado']]
    labels = [f"{r['anio']} / {r['mes']}" for r in source_rows]
    ttk.Label(panel, text='Mes de origen (solo para copiar)').pack(anchor='w', pady=(10, 0))
    source = ttk.Combobox(panel, state='disabled', values=labels)
    hint(source, 'Elige el mes del que copiarás las condiciones laborales. Solo se usa en las opciones de copia.')
    source.pack(fill='x', pady=4)
    index = next((i for i, r in enumerate(source_rows) if r['id'] == app.pid), None)
    if index is not None:
        source.current(index)
    def mode_changed(*_):
        source.configure(state='readonly' if mode.get() in ('all', 'active') else 'disabled')
    trace_for_widget(win, mode, mode_changed)
    ttk.Label(panel, text='No se copian pagos, descuentos, horas extras ni asistencia.', wraplength=430).pack(anchor='w', pady=5)
    error = ttk.Label(panel, text='', style='Error.TLabel', wraplength=430)
    error.pack(anchor='w')
    def close():
        win.destroy()
        restore_grab(prior)
    def save():
        selected = mode.get()
        if app.c.execute('SELECT 1 FROM periodos WHERE anio=? AND mes=?', (year, month.get())).fetchone():
            error.configure(text='Ese mes ya existe. Selecciónalo o recupéralo desde Papelera.')
            return
        if selected in ('all', 'active') and source.current() < 0:
            error.configure(text='Selecciona el mes de origen.')
            return
        path = None
        if selected == 'import':
            path = filedialog.askopenfilename(parent=win, filetypes=[('Excel', '*.xlsx')])
            if not path:
                return
        def work():
            with app.c:
                new = app.c.execute('INSERT INTO periodos(anio,mes) VALUES(?,?)', (year, month.get())).lastrowid
                if selected in ('all', 'active'):
                    svc.copy_period(app.c, source_rows[source.current()]['id'], new, selected == 'active')
                audit(app.c, 'Crear mes', new)
            app.pid = new
            close()
            app.refresh_periods()
            app.show(app.module)
            app.notice('Periodo', 'Mes creado correctamente.')
            if path:
                app.import_file(path)
        app.safe(work)
    footer = ttk.Frame(panel)
    footer.pack(fill='x', pady=(10, 0))
    button(footer, 'Cancelar', close).pack(side='left')
    button(footer, 'Crear mes', save, 'primary').pack(side='right')
    win.protocol('WM_DELETE_WINDOW', close)
    win.bind('<Escape>', lambda e: close())
