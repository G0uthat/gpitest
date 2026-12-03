"""Unified, read-only review with explicit existing validation and calculation flows."""
import io
import tkinter as tk
from tkinter import ttk
from PIL import Image, ImageTk
from ui.kit import button, status_label, restore_grab
from ui.ayudas import hint
from ui.revision_datos import review_data, next_pending, read_json
from ui.sueldos_vista import display_money, payment_actions


def duration(minutes):
    if minutes is None:
        return 'Sin dato'
    h, m = divmod(minutes, 60)
    return f'{h} h {m:02d} min'


def table(parent, columns, widths, rows, empty, height=5):
    if not rows:
        ttk.Label(parent, text=empty, style='Muted.TLabel', wraplength=620).pack(anchor='w', pady=6)
        return None
    frame = ttk.Frame(parent)
    frame.pack(fill='both', expand=True, pady=(2, 5))
    tree = ttk.Treeview(frame, columns=columns, show='headings', height=height, selectmode='browse')
    for name, width in zip(columns, widths):
        tree.heading(name, text=name)
        tree.column(name, width=width, minwidth=45, stretch=True)
    sy = ttk.Scrollbar(frame, orient='vertical', command=tree.yview)
    sx = ttk.Scrollbar(frame, orient='horizontal', command=tree.xview)
    tree.configure(yscrollcommand=sy.set, xscrollcommand=sx.set)
    sy.pack(side='right', fill='y')
    sx.pack(side='bottom', fill='x')
    tree.pack(fill='both', expand=True)
    for item in rows:
        tree.insert('', 'end', values=item)
    return tree


class ReviewWindow:
    def __init__(self, app, key, queue=None):
        self.app, self.key = app, key
        self.data = review_data(app.c, key)
        if self.data is None or self.data['periodo'] != app.pid:
            app.warn('Revisión', 'El vínculo no pertenece al periodo seleccionado.')
            return
        self.queue = tuple(queue if queue is not None else app.tree.get_children())
        self.previous = app.grab_current()
        self.win = tk.Toplevel(app)
        self.win.title('Revisar sueldo')
        self.win.transient(app)
        width = min(1050, max(780, app.winfo_width() - 40), app.winfo_screenwidth() - 30)
        height = min(700, max(540, app.winfo_height() - 40), app.winfo_screenheight() - 80)
        self.win.geometry(f'{width}x{height}')
        self.win.minsize(680, 500)
        self.win.protocol('WM_DELETE_WINDOW', self.close)
        self.win.bind('<Escape>', lambda _: self.close())
        self.win.grab_set()
        self.build()

    def close(self):
        if self.win.winfo_exists():
            self.win.destroy()
        self.photo = None
        restore_grab(self.previous)

    def build(self):
        d = self.data
        root = ttk.Frame(self.win, padding=14)
        root.pack(fill='both', expand=True)
        ttk.Label(root, text=f"{d['apellidos']} {d['nombres']}", font=('Segoe UI', 16, 'bold')).pack(anchor='w')
        ttk.Label(root, text=f"{d['empresa']} · {d['regimen']} · {d['mes']} {d['anio']} · {'Cerrado' if d['cerrado'] else 'Abierto'}",
                  style='Muted.TLabel').pack(anchor='w', pady=(2, 6))
        status = 'Validado' if d['importe_validado'] and d['monto'] not in (None, '') else 'Por revisar'
        status_label(root, f"{status} · {d['estado'] or 'Sin estado'}", 'warning' if status == 'Por revisar' else 'success').pack(anchor='w')
        self.footer = ttk.Frame(root)
        self.footer.pack(side='bottom', fill='x', pady=(8, 0))
        self.tabs = ttk.Notebook(root)
        self.tabs.pack(fill='both', expand=True, pady=(8, 0))
        self.summary(self.page('Importes'))
        self.attendance(self.page('Asistencia'))
        self.adjustments(self.page('Justificaciones y ajustes'))
        self.documents(self.page('Documentos'))
        self.trace(self.page('Origen del cálculo'))
        enabled = payment_actions([d], not d['cerrado'], d['periodo'])
        button(self.footer, 'Cerrar', self.close).pack(side='left')
        self.next_button = button(self.footer, 'Siguiente pendiente', self.skip)
        self.next_button.pack(side='left', padx=5)
        if not next_pending(self.app.c, self.queue, self.key, d['periodo']):
            self.next_button.state(['disabled'])
        self.validate = button(self.footer, 'Validar y revisar siguiente', lambda: self.action('validate'), 'primary')
        self.validate.pack(side='right')
        self.calculate = button(self.footer, 'Calcular', lambda: self.action('calc'))
        self.calculate.pack(side='right', padx=5)
        if not enabled['Validar histórico']:
            self.validate.state(['disabled'])
        if not enabled['Calcular']:
            self.calculate.state(['disabled'])
        hint(self.validate, 'Confirma el importe actual sin recalcular, solo si lo verificaste. Después abre el siguiente pendiente de la vista.')
        hint(self.calculate, 'Abre el asistente original. Revisa la vista previa antes de guardar; no se registra ningún pago.')
        hint(self.next_button, 'Avanza al siguiente vínculo pendiente de la selección filtrada, sin cambiar el importe actual.')

    def page(self, title):
        frame = ttk.Frame(self.tabs, padding=10)
        self.tabs.add(frame, text=title)
        return frame

    def summary(self, parent):
        d = self.data
        ttk.Label(parent, text='Comparación de importes (S/)', font=('Segoe UI', 12, 'bold')).pack(anchor='w')
        historic = d['historical']
        calc = d['calculated']
        rows = []
        for key, label, calc_key in (('sueldo','Sueldo base / del periodo','base'), ('descuento','Descuentos','descuento'),
                                     ('extra','Horas extras (importe)','extra'), ('monto','Total a pagar','pago')):
            # The stored total discount/extra can include other adjustments; show the full
            # calculation breakdown separately instead of inferring equivalent values.
            last = calc.get(calc_key) if key in ('sueldo', 'monto') else None
            rows.append((label, display_money(historic.get(key)), display_money(d[key]), ('Ver desglose' if calc and key in ('descuento','extra') else display_money(last))))
        table(parent, ('Concepto','Excel original','Actual','Último cálculo*'), (190,130,130,135), rows, '', 4)
        ttk.Label(parent, text='* Cálculo guardado, no una vista previa nueva. Ver desglose en Origen del cálculo. Sin dato no equivale a cero.',
                  style='Muted.TLabel', wraplength=730).pack(anchor='w', pady=(2, 4))
        if d['attendance']:
            msg = f"{len(d['attendance'])} jornadas registradas · {d['pending_attendance']} por revisar"
        else:
            msg = 'No hay asistencias registradas. Esto no significa una falta.'
        ttk.Label(parent, text=msg, wraplength=650).pack(anchor='w')
        minutes_summary = (f"Jornadas aprobadas: faltantes {duration(d['missing_minutes'])} · adicionales {duration(d['extra_minutes'])}"
                           if len(d['attendance']) > d['pending_attendance'] else 'No hay jornadas aprobadas y completas para comparar horas.')
        ttk.Label(parent, text=minutes_summary, wraplength=650).pack(anchor='w', pady=2)
        ttk.Label(parent, text=f"{len(d['justifications'])} justificaciones · {len(d['adjustments'])} ajustes · {len(d['documents'])} documentos vinculados", wraplength=650).pack(anchor='w', pady=3)
        if d['pending_attendance'] or any(not doc['confirmado'] for doc in d['documents']):
            status_label(parent, 'Hay evidencia por revisar antes de confirmar.', 'warning', wraplength=650).pack(anchor='w', pady=4)
        ttk.Label(parent, text='Validar conserva el importe actual. Calcular abre una nueva vista previa. No se transfiere dinero.',
                  style='Muted.TLabel', wraplength=730).pack(anchor='w', pady=2)

    def attendance(self, parent):
        rows = []
        for a in self.data['attendance']:
            marks = read_json(a['marcas'], []) or [x for x in (a['entrada'], a['salida']) if x]
            complete = a['aprobado'] and a['minutos'] is not None and a['esperados'] is not None
            rows.append((a['fecha'], ' '.join(map(str, marks)), duration(a['minutos']), duration(a['esperados']),
                         a['estado'], 'Aprobada' if complete else 'Por revisar', a['nota'] or ''))
        table(parent, ('Fecha','Marcaciones','Efectivas','Esperadas','Estado','Revisión','Nota'),
              (90,150,85,85,80,90,160), rows, 'Sin asistencia registrada para este vínculo.', 9)
        ttk.Label(parent, text='Solo se suman diferencias de jornadas aprobadas y completas. Las justificaciones no se aplican automáticamente.',
                  style='Muted.TLabel', wraplength=650).pack(anchor='w')

    def adjustments(self, parent):
        ttk.Label(parent, text='Justificaciones', font=('Segoe UI', 11, 'bold')).pack(anchor='w')
        table(parent, ('Fecha','Tipo','Motivo','Estado'), (90,105,250,100),
              [(j['fecha'],j['tipo'],j['motivo'],j['estado']) for j in self.data['justifications']], 'Sin justificaciones registradas.', 4)
        ttk.Label(parent, text='Ajustes salariales', font=('Segoe UI', 11, 'bold')).pack(anchor='w')
        table(parent, ('Fecha','Tipo','Concepto','Cantidad','Tarifa','Factor'), (90,105,150,75,75,65),
              [(a['fecha'],a['tipo'],a['concepto'],a['cantidad'],a['tarifa'] or 'Según regla',a['factor']) for a in self.data['adjustments']], 'Sin ajustes registrados.', 4)
        ttk.Label(parent, text='La cantidad puede representar horas, días o soles según el tipo de ajuste.', style='Muted.TLabel').pack(anchor='w')

    def documents(self, parent):
        docs = self.data['documents']
        if self.data['unassigned']:
            ttk.Label(parent, text=f"Documentos del mes sin asignar: {self.data['unassigned']}. Asócialos en Documentos antes de usarlos.", style='Muted.TLabel', wraplength=650).pack(anchor='w')
        if not docs:
            ttk.Label(parent, text='No hay evidencia vinculada a este registro.', style='Muted.TLabel').pack(anchor='w', pady=8)
            return
        self.doc_choice = ttk.Combobox(parent, state='readonly', values=[f"{d['nombre']} · {'Revisado' if d['confirmado'] else 'Por revisar'}" for d in docs])
        self.doc_choice.pack(fill='x', pady=(4, 8))
        self.doc_choice.bind('<<ComboboxSelected>>', lambda _: self.preview_document())
        self.doc_preview = ttk.Label(parent, anchor='center', text='Selecciona un documento para ver la imagen.')
        self.doc_preview.pack(fill='both', expand=True)
        button(parent, 'Ver documento completo / OCR', self.open_document).pack(anchor='w', pady=4)
        self.doc_choice.current(0)
        # Decode only on demand; never preload all document BLOBs.
        self.tabs.bind('<<NotebookTabChanged>>', self.on_tab)

    def on_tab(self, _event):
        if self.tabs.tab(self.tabs.select(), 'text') == 'Documentos' and not getattr(self, 'preview_loaded', False):
            self.preview_document()

    def preview_document(self):
        self.preview_loaded = True
        selected = self.doc_choice.current()
        if selected < 0:
            return
        doc = self.data['documents'][selected]
        self.doc_preview.configure(image='', text='Sin vista previa.')
        self.photo = None
        try:
            row = self.app.c.execute('SELECT contenido,nombre FROM documentos WHERE id=? AND pago=? AND eliminado=0', (doc['id'],self.key)).fetchone()
            if not row:
                return
            if row['nombre'].lower().endswith('.pdf'):
                import fitz
                with fitz.open(stream=row['contenido'], filetype='pdf') as pdf:
                    page = pdf[0]
                    scale = min(1, 660 / max(1, page.rect.width), 230 / max(1, page.rect.height))
                    pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False)
                    image = Image.frombytes('RGB', (pix.width,pix.height), pix.samples)
            else:
                with Image.open(io.BytesIO(row['contenido'])) as source:
                    source.thumbnail((660, 230))
                    image = source.convert('RGB')
            self.photo = ImageTk.PhotoImage(image, master=self.win)
            self.doc_preview.configure(image=self.photo, text='')
        except Exception:
            self.doc_preview.configure(text='No se pudo mostrar la miniatura. Usa la revisión documental completa.')

    def open_document(self):
        index = self.doc_choice.current()
        if index >= 0:
            key = self.data['documents'][index]['id']
            self.close()
            self.app.review_doc(key)

    def trace(self, parent):
        d = self.data
        rows = [(label, display_money(d['calculated'].get(key))) for key,label in (
            ('base','Sueldo del periodo'),('descuento','Descuento por asistencia'),('otros','Otros descuentos'),
            ('extra','Horas extra de asistencia'),('adicionales','Otros ingresos'),('pago','Total calculado'))] if d['calculated'] else []
        table(parent, ('Concepto del último cálculo','Importe'), (290,140), rows, 'No existe un cálculo guardado para este vínculo.', 6)
        formulas = d['formulas']
        if isinstance(formulas, dict) and formulas:
            ttk.Label(parent, text='Fórmulas conservadas del Excel original (referencia)', font=('Segoe UI', 10, 'bold')).pack(anchor='w')
            table(parent, ('Columna','Fórmula'), (80,480), list(formulas.items()), '', 3)
        elif not rows:
            ttk.Label(parent, text='No hay fórmula de origen disponible. No se inventará una regla.', style='Muted.TLabel').pack(anchor='w')
        ttk.Label(parent, text='Detalle de cálculo conserva la trazabilidad completa en Más acciones.', style='Muted.TLabel').pack(anchor='w')

    def select(self, key):
        if self.app.module == 'Sueldos' and self.app.tree.exists(key):
            self.app.tree.selection_set(key)
            self.app.tree.see(key)
            return True
        return False

    def skip(self):
        key = next_pending(self.app.c, self.queue, self.key, self.data['periodo'])
        if key:
            self.close()
            self.select(key)
            ReviewWindow(self.app, key, self.queue)

    def action(self, kind):
        app = self.app
        current = review_data(app.c, self.key)
        if not current or app.pid != current['periodo'] or not self.select(self.key):
            return
        actions = payment_actions([current], not current['cerrado'], app.pid)
        if not actions['Validar histórico' if kind == 'validate' else 'Calcular']:
            return
        # Existing operations manage their own dialogs, confirmations and audit.
        filters = {k: v.get() for k,v in app.filters.items()}
        search = app.search.get()
        self.close()
        if kind == 'validate':
            app.validate_historical()
        else:
            app.calc()
        updated = review_data(app.c, self.key)
        if app.module != 'Sueldos' or app.pid != self.data['periodo'] or updated is None:
            return
        for k, value in filters.items():
            if k in app.filters:
                app.filters[k].set(value)
        if app.search.get() != search:
            app.search.set(search)
        app.cancel_ui_search()
        app.fill_pay()
        validated = not current['importe_validado'] and updated['importe_validado'] and updated['monto'] not in (None,'')
        if kind == 'validate' and validated:
            target = next_pending(app.c, self.queue, self.key, app.pid)
            if target and self.select(target):
                ReviewWindow(app, target, self.queue)
            else:
                self.select(self.key)
                app.notice('Revisión', 'Importe validado. No quedan otros pendientes en esta vista.')
        elif self.select(self.key):
            ReviewWindow(app, self.key, self.queue)
