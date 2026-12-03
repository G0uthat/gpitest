"""Presentación: documentos."""
import tkinter as tk
from ui.experiencia import friendly_error
from tkinter import ttk, filedialog, messagebox
import datetime as dt
import json
import io
import threading
import os
from pathlib import Path
from PIL import Image, ImageTk
from storage import audit, documento, get
import services as svc
import security


class BaseDocumentos:
    def add_doc(self):
        if not self.open_period():
            return
        i = self.choose_pay()
        if not i:
            return
        for p in filedialog.askopenfilenames(filetypes=[('Imágenes', '*.png *.jpg *.jpeg *.webp')]):
            with self.c:
                documento(self.c, i, Path(p).name, Path(p).read_bytes())
        self.show(self.module)

    def associate_doc(self):
        i = self.selected()
        if not i or not self.open_period():
            return
        r = self.c.execute('SELECT pago FROM documentos WHERE id=?', (i,)).fetchone()
        if r[0] and (not self.editable(self.pay(r[0]))):
            return
        p = self.choose_pay()
        if not p:
            return
        with self.c:
            self.c.execute('UPDATE documentos SET pago=? WHERE id=?', (p, i))
            audit(self.c, 'Asociar documento', i)
        self.show(self.module)

    def review_doc(self):
        i = self.selected()
        if not i:
            return
        r = self.c.execute('SELECT * FROM documentos WHERE id=?', (i,)).fetchone()
        win = tk.Toplevel(self)
        win.title(r['nombre'])
        win.geometry('1050x650')
        im = Image.open(io.BytesIO(r['contenido']))
        preview = im.copy()
        preview.thumbnail((530, 570))
        photo = ImageTk.PhotoImage(preview)
        left = ttk.Label(win, image=photo)
        left.image = photo
        left.pack(side='left', padx=10)
        right = ttk.Frame(win)
        right.pack(side='right', fill='both', expand=True)
        text = tk.Text(right, wrap='word')
        text.pack(fill='both', expand=True)
        text.insert('1.0', r['ocr'] or '')
        status = ttk.Label(right, text='OCR pendiente de revisión humana')
        status.pack()

        def ocr():
            status.config(text='Reconociendo…')

            def job():
                try:
                    import pytesseract, os
                    p = Path(os.getenv('ProgramFiles', 'C:/Program Files')) / 'Tesseract-OCR/tesseract.exe'
                    if p.exists():
                        pytesseract.pytesseract.tesseract_cmd = str(p)
                    result = pytesseract.image_to_string(im.convert('L'), config='--psm 6')
                    self.after(0, lambda: done(result))
                except Exception as e:
                    self.after(0, lambda msg=friendly_error(e, 'OCR'): status.config(text=msg))
            threading.Thread(target=job, daemon=True).start()

        def done(result):
            if win.winfo_exists():
                text.delete('1.0', 'end')
                text.insert('1.0', result)
                status.config(text='Revisa y corrige antes de guardar')

        def save():
            if r['pago'] and (not self.editable(self.pay(r['pago']))):
                return
            if not messagebox.askyesno('Confirmar', '¿Guardar texto revisado? No genera descuentos automáticamente.'):
                return
            with self.c:
                self.c.execute('UPDATE documentos SET ocr=?,confirmado=1 WHERE id=?', (text.get('1.0', 'end').strip(), i))
                audit(self.c, 'OCR revisado', i)
            win.destroy()
            self.show(self.module)
        ttk.Button(right, text='Ejecutar OCR local', command=ocr).pack(side='left')
        ttk.Button(right, text='Guardar revisión', command=save).pack(side='left')

    def _render_base_documentos(self):
        self.btn('Cargar imagen', self.add_doc)
        self.btn('Revisar / OCR', self.review_doc)
        self.btn('Asociar trabajador', self.associate_doc)
        self.table(['Documento', 'Persona', 'Estado'], [380, 240, 150])
        for r in self.c.execute((
            'SELECT d.*,t.nombres FROM documentos d LEFT JOIN pagos p ON d.pago=p.id LEFT JOIN '
            'personal t ON p.persona=t.id WHERE d.eliminado=0 AND (p.periodo=? OR d.pago IS NULL)'
        ), (self.pid,)):
            self.tree.insert(
                '',
                'end',
                iid=r['id'],
                values=(r['nombre'], r['nombres'] or 'Sin asociar', 'Revisado' if r['confirmado'] else 'Pendiente')
            )
        return


class AdminDocumentos:
    def add_doc(self, dropped=None):
        if not self.open_period():
            return
        pay = self.choose_pay()
        if not pay:
            return
        paths = dropped or filedialog.askopenfilenames(filetypes=[('Documentos', '*.png *.jpg *.jpeg *.webp *.pdf')])
        if not paths:
            return

        def work():
            svc.writable(self.c, pay)
            with self.c:
                for p in paths:
                    if Path(p).suffix.lower() not in ('.png', '.jpg', '.jpeg', '.webp', '.pdf') or not Path(p).is_file():
                        raise ValueError('Selecciona imágenes PNG, JPG, WEBP o documentos PDF.')
                    if Path(p).stat().st_size > 50 * 1024 * 1024:
                        raise ValueError('Documento superior a 50 MB')
                    documento(self.c, pay, Path(p).name, Path(p).read_bytes(), self.pid)
                audit(self.c, 'Importar documentos', len(paths))
            self.show(self.module)
        self.safe(work)

    def associate_doc(self):
        i = self.selected()
        r = self.c.execute('SELECT * FROM documentos WHERE id=?', (i,)).fetchone() if i else None
        if not r or not self.open_period():
            return
        if r['confirmado'] or self.c.execute('SELECT 1 FROM asistencia WHERE documento=? AND eliminado=0', (i,)).fetchone():
            self.warn('Documento', 'No reasignar evidencia revisada o vinculada a asistencia.')
            return
        if r['pago'] and (not self.editable(self.pay(r['pago']))):
            return
        pay = self.choose_pay()
        if not pay:
            return

        def work():
            svc.writable(self.c, pay)
            with self.c:
                self.c.execute('UPDATE documentos SET pago=?,periodo=? WHERE id=?', (pay, self.pid, i))
                audit(self.c, 'Asociar documento', i)
            self.show(self.module)
        self.safe(work)

    def review_doc(self, doc_id=None):
        i = doc_id or self.selected()
        r = self.c.execute('SELECT * FROM documentos WHERE id=?', (i,)).fetchone() if i else None
        if not r:
            return
        from ocr import pages, recognize
        try:
            images = list(pages(r['contenido'], r['nombre']))
        except Exception as e:
            self.error('Documento', e)
            return
        if not images:
            return
        win = tk.Toplevel(self)
        win.title('Revisión documental | ' + r['nombre'])
        win.geometry(f'{min(1240, max(860, self.winfo_width()))}x{min(740, max(540, self.winfo_height()-40))}')
        win.minsize(860, 540)
        win.transient(self)
        win.grab_set()
        pane = ttk.Panedwindow(win, orient='horizontal')
        pane.pack(fill='both', expand=True, padx=8, pady=8)
        left = ttk.Frame(pane)
        right = ttk.Frame(pane)
        pane.add(left, weight=1)
        pane.add(right, weight=2)
        top = ttk.Frame(left)
        top.pack(fill='x')
        page = tk.IntVar(value=1)
        zoom = tk.DoubleVar(value=1)
        canvas = tk.Canvas(left, bg=self.palette.button)
        scrollx = ttk.Scrollbar(left, orient='horizontal', command=canvas.xview)
        scrolly = ttk.Scrollbar(left, orient='vertical', command=canvas.yview)
        canvas.configure(xscrollcommand=scrollx.set, yscrollcommand=scrolly.set)
        scrollx.pack(side='bottom', fill='x')
        scrolly.pack(side='right', fill='y')
        canvas.pack(fill='both', expand=True)
        crop = [None]
        start = [None]

        def draw(*_):
            im = images[max(0, min(len(images) - 1, page.get() - 1))]
            scale = zoom.get()
            preview = im.resize((max(1, int(im.width * scale)), max(1, int(im.height * scale))))
            canvas.photo = ImageTk.PhotoImage(preview)
            canvas.delete('all')
            canvas.create_image(0, 0, image=canvas.photo, anchor='nw')
            canvas.configure(scrollregion=(0, 0, preview.width, preview.height))
            crop[0] = None
        ttk.Label(top, text=f'Página (1–{len(images)})').pack(side='left')
        from ui.ayudas import hint
        sp = ttk.Spinbox(top, from_=1, to=len(images), textvariable=page, width=4, command=draw, state='readonly')
        hint(sp, 'Selecciona la página del documento que quieres visualizar y reconocer.')
        sp.pack(side='left')
        hint(ttk.Button(top, text='−', command=lambda: (zoom.set(max(0.25, zoom.get() - 0.25)), draw())), 'Reduce el tamaño de la imagen en pantalla.').pack(side='left')
        hint(ttk.Button(top, text='+', command=lambda: (zoom.set(min(4, zoom.get() + 0.25)), draw())), 'Amplía la imagen para comprobar las marcaciones.').pack(side='left')
        hint(canvas, 'Arrastra para seleccionar un área y usa OCR local / recorte para leerla.')
        ttk.Label(left, text='Arrastra sobre la imagen para recortar.', wraplength=220).pack(side='bottom', fill='x')

        def down(e):
            start[0] = (canvas.canvasx(e.x), canvas.canvasy(e.y))
            canvas.delete('crop')

        def up(e):
            if not start[0]:
                return
            x, y = start[0]
            z, w = (canvas.canvasx(e.x), canvas.canvasy(e.y))
            box = (min(x, z), min(y, w), max(x, z), max(y, w))
            canvas.create_rectangle(*box, outline='#d97706', width=2, tags='crop')
            crop[0] = tuple((int(a / zoom.get()) for a in box)) if box[2] - box[0] > 8 and box[3] - box[1] > 8 else None
        canvas.bind('<Button-1>', down)
        canvas.bind('<ButtonRelease-1>', up)
        draw()
        status = ttk.Label(right, text='OCR propone datos; nada se aprueba automáticamente.', wraplength=580)
        status.pack(fill='x', pady=5)
        from ui.kit import FlowBar
        controls = FlowBar(right)
        controls.pack(fill='x')
        cols = ('Día', 'Marcaciones', 'Revisión')
        tree = ttk.Treeview(right, columns=cols, show='headings', height=13, selectmode='extended')
        hint(tree, 'Haz doble clic en una fila para corregir el día y las marcaciones antes de guardar.')
        tree.pack(fill='both', expand=True)
        for c, w in zip(cols, (55, 200, 220)):
            tree.heading(c, text=c)
            tree.column(c, width=w, minwidth=45, stretch=c in ('Marcaciones', 'Revisión'))
        text = tk.Text(right, height=4, wrap='word')
        hint(text, 'Texto extraído como referencia. Corrige las marcaciones en la tabla para crear asistencias.')
        text.pack(fill='x', pady=5)
        try:
            old = json.loads(r['ocr'] or '{}')
        except ValueError:
            old = {'text': r['ocr']}

        def fill(rows, append=False):
            if not append:
                tree.delete(*tree.get_children())
            for row in rows:
                tree.insert('', 'end', values=(row.get('day', ''), row.get('marks', ''), row.get('warning', 'Revisar')))
        fill(old.get('rows', []))
        text.insert('1.0', old.get('text', ''))

        def edit_row(new=False):
            selected = tree.selection()
            item = selected[0] if selected else None
            if not new and (not item):
                return
            values = tree.item(item, 'values') if item and (not new) else ('', '', 'Revisar')
            a = self.form('Corregir fila OCR', [('Día', values[0]), ('Marcaciones separadas por espacios', values[1])])
            win.grab_set()
            if a:
                v = (a['Día'], a['Marcaciones separadas por espacios'], 'Corregido manualmente')
                tree.insert('', 'end', values=v) if new else tree.item(item, values=v)
        tree.bind('<Double-1>', lambda e: edit_row())
        controls.add('Añadir fila', lambda: edit_row(True))
        controls.add('Editar', edit_row)
        controls.add('Quitar', lambda: tree.delete(*tree.selection()))

        def do_ocr():
            im = images[page.get() - 1]
            im = im.crop(crop[0]) if crop[0] else im.copy()
            status.config(text='Procesando OCR local…')
            ocrbtn.config(state='disabled')

            def done(result):
                if not win.winfo_exists():
                    return
                ocrbtn.config(state='normal')
                ok, v = result
                if not ok:
                    status.config(text=friendly_error(v, 'OCR'))
                    return
                append = bool(tree.get_children()) and messagebox.askyesno(
                    'Resultados OCR',
                    '¿Añadir a las filas existentes? Elige No para reemplazar el resultado anterior.',
                    parent=win
                )
                fill(v['rows'], append=append)
                if not append:
                    text.delete('1.0', 'end')
                text.insert('end', '\n' + v['text'])
                status.config(text=v['warning'])
            self.job(lambda: recognize(im), done)
        ocrbtn = controls.add('OCR local / recorte', do_ocr)

        def remote():
            if get(self.c, 'api_enabled') != '1':
                self.warn('IA', 'Activa y configura el proveedor primero.')
                return
            url = get(self.c, 'api_url')
            model = get(self.c, 'api_model')
            key = security.protect(get(self.c, 'api_key'), True)
            if not messagebox.askyesno('Consentimiento explícito', (
                f'¿Enviar la página visible a {url}'
                f'? Puede contener datos personales y salariales. Se enviará solo esta '
                f'página; los resultados requieren revisión.'
            )):
                return
            buf = io.BytesIO()
            im = images[page.get() - 1]
            (im.crop(crop[0]) if crop[0] else im).save(buf, format='PNG')
            status.config(text='Consultando proveedor externo…')

            def done(result):
                if not win.winfo_exists():
                    return
                ok, value = result
                if ok:
                    text.insert('end', '\nIA externa (no verificada):\n' + value)
                status.config(text='Revisar respuesta externa' if ok else friendly_error(value, 'IA'))
            self.job(
                lambda: security.api_request(
                    url,
                    key,
                    model,
                    'Extrae únicamente las fechas y marcaciones visibles. No inventes datos. Señala incertidumbre; no calcules salarios.',
                    buf.getvalue()
                ),
                done
            )
        controls.add('IA opcional', lambda: self.safe(remote))

        def current_rows():
            return [{
                'day': tree.item(k, 'values')[0],
                'marks': tree.item(k, 'values')[1],
                'warning': tree.item(k, 'values')[2]
            } for k in tree.get_children()]

        def check():
            svc.active(self.c, r['periodo'])
            if r['pago']:
                svc.writable(self.c, r['pago'])

        def save(to_att=False):
            check()
            rows = current_rows()
            content = json.dumps({'rows': rows, 'text': text.get('1.0', 'end').strip()}, ensure_ascii=False)
            if to_att:
                if not r['pago']:
                    raise ValueError('Asocia el documento a un vínculo antes de importar')
                p = svc.active(self.c, r['periodo'])
                month = svc.MONTHS.index(p['mes']) + 1
                seen = set()
                insert = []
                for row in rows:
                    date = dt.date(p['anio'], month, int(row['day'])).isoformat()
                    if date in seen:
                        raise ValueError('Día repetido en revisión; fusiona o corrige manualmente')
                    seen.add(date)
                    marks = row['marks'].split()
                    if not marks:
                        continue
                    from motor import minutos
                    for m in marks:
                        minutos(m)
                    if self.c.execute('SELECT 1 FROM asistencia WHERE pago=? AND fecha=?', (r['pago'], date)).fetchone():
                        raise ValueError('Ya existe asistencia en ' + date + '; revisa sin sobrescribir')
                    insert.append((date, marks))
                if not insert:
                    raise ValueError('No hay filas para importar')
                if not messagebox.askyesno(
                    'Importar borradores',
                    f'¿Guardar {len(insert)} días pendientes? No calculan pagos hasta revisar refrigerio, jornada esperada y aprobación.'
                ):
                    return
                with self.c:
                    for date, marks in insert:
                        svc.save_att(
                            self.c,
                            r['pago'],
                            date,
                            marks,
                            0,
                            None,
                            'Marcado',
                            False,
                            False,
                            note='OCR: requiere revisión de marcas y refrigerio',
                            document=i
                        )
                    self.c.execute('UPDATE documentos SET ocr=?,confirmado=1 WHERE id=?', (content, i))
                    audit(self.c, 'OCR a borradores', i)
            else:
                if not messagebox.askyesno('Guardar revisión', '¿Guardar revisión documental sin crear asistencia?'):
                    return
                with self.c:
                    self.c.execute('UPDATE documentos SET ocr=?,confirmado=1 WHERE id=?', (content, i))
                    audit(self.c, 'Revisión documental', i)
            win.destroy()
            self.show(self.module)
        bottom = FlowBar(right)
        bottom.pack(side='bottom', fill='x', before=tree)
        bottom.add('Guardar revisión', lambda: self.safe(save))
        bottom.add('Crear asistencia pendiente', lambda: self.safe(lambda: save(True)))

    def _render_documentos(self):
        for t, f in [
            ('Cargar documentos', self.add_doc),
            ('Asociar trabajador', self.associate_doc),
            ('Revisar / OCR', self.review_doc),
            ('Papelera', lambda: self.trash('documentos'))
        ]:
            self.btn(t, f)
        from ui.arrastrar import enable_file_drop
        drop = ttk.Label(self.body, text='Arrastra archivos aquí o pulsa Cargar documentos',
                         padding=12, anchor='center', relief='groove')
        from ui.ayudas import hint
        hint(drop, 'Arrastra un archivo compatible aquí si el arrastre está disponible, o usa Cargar documentos.')
        drop.pack(fill='x', pady=(0, 8))
        if not enable_file_drop(self, drop, self.add_doc):
            drop.configure(text='Carga imágenes o PDF con el botón Cargar documentos (arrastre no disponible).')
        self.table(['Documento', 'Persona', 'Estado'], [380, 260, 130])
        allowed = {r['id'] for r in self.rows()}
        for r in self.c.execute((
            'SELECT d.id,d.nombre,d.pago,d.confirmado,t.nombres,t.apellidos FROM documentos d LEFT '
            'JOIN pagos p ON d.pago=p.id LEFT JOIN personal t ON p.persona=t.id WHERE d.eliminado=0 '
            'AND (d.periodo=? OR (d.periodo IS NULL AND d.pago IS NULL))'
        ), (self.pid,)):
            if r['pago'] and r['pago'] not in allowed:
                continue
            self.tree.insert(
                '',
                'end',
                iid=r['id'],
                values=(
                    r['nombre'],
                    r['apellidos'] + ' ' + r['nombres'] if r['nombres'] else 'Sin asociar',
                    'Revisado' if r['confirmado'] else 'Pendiente'
                )
            )
        self.tree.bind('<Double-1>', lambda e: self.review_doc())
