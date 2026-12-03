"""Presentación: personal."""
from ui.kit import trace_for_widget
import tkinter as tk
from tkinter import ttk, filedialog, messagebox
import json
from pathlib import Path
from storage import uid, audit, documento
from motor import dec
import services as svc
import office


class AdminPersonal:
    def person_detail(self):
        i = self.selected()
        r = self.pay(i) if i else None
        if not r:
            return
        d = json.loads(r['datos'] or '{}')
        a = d.get('original') or [None] * 19
        bank = d.get('banco', {})
        fields = [
            ('Apellidos', r['apellidos']),
            ('Nombres', r['nombres']),
            ('DNI', r['dni']),
            ('Fecha de ingreso', bank.get('Fecha de ingreso', a[8])),
            ('BCP', bank.get('BCP', a[14])),
            ('Interbank', bank.get('Interbank', a[15])),
            ('BBVA', bank.get('BBVA', a[16])),
            ('CCI', bank.get('CCI', '')),
            ('Moneda', bank.get('Moneda', a[17]))
        ]
        if not messagebox.askyesno('Ficha confidencial', '¿Mostrar datos personales y bancarios completos?'):
            return
        result = self.form('Ficha individual y datos bancarios', fields)
        if not result or not self.editable(r):
            return

        def work():
            with self.c:
                self.c.execute(
                    'UPDATE personal SET apellidos=?,nombres=?,dni=? WHERE id=?',
                    (result['Apellidos'], result['Nombres'], result['DNI'], r['persona'])
                )
                d['banco'] = {k: result[k] for k in ('Fecha de ingreso', 'BCP', 'Interbank', 'BBVA', 'CCI', 'Moneda')}
                self.c.execute('UPDATE pagos SET datos=? WHERE id=?', (json.dumps(d, ensure_ascii=False), i))
                audit(self.c, 'Editar ficha', i)
            self.show(self.module)
        self.safe(work)

    def _render_personal(self):
        for t, f in [
            ('Nuevo vínculo', self.add_record),
            ('Ficha individual', self.person_detail),
            ('Editar vínculo', self.edit),
            ('Retirar del mes', self.trash_pay)
        ]:
            self.btn(t, f)
        self.table(
            ['Apellidos', 'Nombres', 'Empresa', 'Régimen', 'Cargo', 'Proyecto', 'Estado laboral'],
            [150, 150, 110, 120, 180, 160, 130]
        )
        for r in self.rows():
            self.tree.insert(
                '',
                'end',
                iid=r['id'],
                values=tuple((r[k] for k in ('apellidos', 'nombres', 'empresa', 'regimen', 'cargo', 'proyecto', 'estado_laboral')))
            )
        self.tree.bind('<Double-1>', lambda e: self.person_detail())


class OfficePersonal:
    def people(self):
        self.heading('Personal')
        self.btn('Nueva ficha', self.new_person)
        self.btn('Abrir ficha', self.person_detail)
        self.btn('Nuevo vínculo', self.add_record)
        self.btn('Importar Excel', self.import_file)
        self.btn('Exportar plantilla', self.export_template)
        self.table(['Apellidos', 'Nombres', 'Cumpleaños', 'Vínculos en el mes'], [200, 190, 125, 150])
        self.search = tk.StringVar()
        from ui.ayudas import hint
        search = ttk.Entry(self.bar, textvariable=self.search, width=21)
        hint(search, 'Busca una ficha permanente por nombre, apellidos o documento.')
        search.pack(side='right')

        def fill(*_):
            self.tree.delete(*self.tree.get_children())
            for r in self.c.execute((
                'SELECT t.*,f.nacimiento,(SELECT COUNT(*) FROM pagos p WHERE p.persona=t.id AND '
                'p.periodo=? AND p.eliminado=0) n FROM personal t LEFT JOIN fichas f ON t.id=f.persona '
                'ORDER BY apellidos,nombres'
            ), (self.pid,)):
                if self.search.get().casefold() not in (r['apellidos'] + ' ' + r['nombres']).casefold():
                    continue
                self.tree.insert(
                    '',
                    'end',
                    iid=r['id'],
                    values=(r['apellidos'], r['nombres'], r['nacimiento'] or 'Sin registrar', r['n'])
                )
        trace_for_widget(self.tree, self.search, fill)
        fill()
        self.tree.bind('<Double-1>', lambda e: self.person_detail())

    def new_person(self):
        a = self.form(
            'Nueva ficha permanente',
            [('Apellidos', ''), ('Nombres', ''), ('DNI', ''), ('Nacimiento AAAA-MM-DD', ''), ('Observaciones', '')]
        )
        if not a:
            return

        def work():
            last, first, dni, bday, note = a.values()
            if not last.strip() or not first.strip():
                raise ValueError('Completa nombres y apellidos')
            if dni and self.c.execute('SELECT 1 FROM personal WHERE dni=?', (dni,)).fetchone():
                raise ValueError('DNI ya registrado. Abre la ficha existente.')
            with self.c:
                i = uid()
                self.c.execute('INSERT INTO personal VALUES(?,?,?,?)', (i, dni, last, first))
                office.birth(self.c, i, bday, note)
            self.people()
        self.safe(work)

    def person_detail(self):
        sel = self.selected()
        if not sel:
            return
        if self.module == 'Personal':
            person = sel
        else:
            r = self.pay(sel)
            if not r:
                return
            person = r['persona']
        self.profile(person)

    def profile(self, person):
        p = self.c.execute(
            'SELECT t.*,f.nacimiento,f.observaciones FROM personal t LEFT JOIN fichas f ON t.id=f.persona WHERE t.id=?',
            (person,)
        ).fetchone()
        if not p:
            return
        win = tk.Toplevel(self)
        win.title('Ficha | ' + p['apellidos'] + ' ' + p['nombres'])
        win.geometry('950x620')
        win.transient(self)
        header = ttk.Frame(win, padding=12)
        header.pack(fill='x')
        ttk.Label(header, text=p['apellidos'] + ' ' + p['nombres'], font=('Segoe UI', 20, 'bold')).pack(anchor='w')
        ttk.Label(header, text='Ficha permanente · ' + (self.period.get() if self.pid else 'Sin mes seleccionado')).pack(anchor='w')
        tabs = ttk.Notebook(win)
        tabs.pack(fill='both', expand=True, padx=12, pady=10)
        frames = {k: ttk.Frame(tabs, padding=10) for k in (
            'Datos personales',
            'Vínculos',
            'Asistencia',
            'Justificaciones',
            'Documentos',
            'Cumpleaños'
        )}
        for k, f in frames.items():
            tabs.add(f, text=k)
        personal = frames['Datos personales']
        vals = [
            ('Apellidos', p['apellidos']),
            ('Nombres', p['nombres']),
            ('DNI', '••••' + p['dni'][-4:] if p['dni'] else 'Sin registrar'),
            ('Observaciones', p['observaciones'] or '—')
        ]
        for k, v in vals:
            ttk.Label(personal, text=k + ': ' + v, wraplength=780).pack(anchor='w', pady=5)

        def edit_person():
            a = self.form(
                'Editar datos personales',
                [
                    ('Apellidos', p['apellidos']),
                    ('Nombres', p['nombres']),
                    ('DNI', p['dni']),
                    ('Nacimiento AAAA-MM-DD', p['nacimiento'] or ''),
                    ('Observaciones', p['observaciones'] or '')
                ]
            )
            if not a:
                return

            def work():
                last, first, dni, bday, note = a.values()
                if not last.strip() or not first.strip():
                    raise ValueError('Nombre obligatorio')
                if dni and self.c.execute('SELECT 1 FROM personal WHERE dni=? AND id<>?', (dni, person)).fetchone():
                    raise ValueError('DNI ya registrado')
                with self.c:
                    self.c.execute('UPDATE personal SET apellidos=?,nombres=?,dni=? WHERE id=?', (last, first, dni, person))
                    office.birth(self.c, person, bday, note)
                win.destroy()
                self.show(self.module)
                self.profile(person)
            self.safe(work)
        ttk.Button(personal, text='Editar datos', command=edit_person).pack(anchor='w', pady=12)
        b = frames['Cumpleaños']
        ttk.Label(
            b,
            text='Fecha de nacimiento: ' + (p['nacimiento'] or 'Sin registrar'),
            font=('Segoe UI', 15)
        ).pack(anchor='w', pady=8)
        ttk.Label(b, text='Se repite anualmente en el calendario de oficina.').pack(anchor='w')
        ttk.Button(b, text='Editar cumpleaños', command=edit_person).pack(anchor='w', pady=12)

        def grid(frame, cols):
            t = ttk.Treeview(frame, columns=cols, show='headings', height=12)
            sc = ttk.Scrollbar(frame, command=t.yview)
            t.configure(yscrollcommand=sc.set)
            sc.pack(side='right', fill='y')
            t.pack(fill='both', expand=True, pady=6)
            for k in cols:
                t.heading(k, text=k)
                t.column(k, width=max(90, min(230, len(k) * 12)), stretch=True)
            return t
        links = self.c.execute((
            'SELECT p.*,q.anio,q.mes FROM pagos p JOIN periodos q ON q.id=p.periodo WHERE p.persona=? '
            'AND p.eliminado=0 AND q.eliminado=0 ORDER BY q.anio DESC,q.id DESC'
        ), (person,)).fetchall()
        current = [r for r in links if r['periodo'] == self.pid]
        lt = grid(frames['Vínculos'], ('Año', 'Mes', 'Empresa', 'Régimen', 'Cargo', 'Sueldo'))
        for r in links:
            lt.insert('', 'end', iid=r['id'], values=(r['anio'], r['mes'], r['empresa'], r['regimen'], r['cargo'], r['sueldo']))

        def add_link():
            if not self.open_period():
                return
            a = self.form(
                'Vínculo para ' + p['nombres'],
                [
                    ('Empresa', 'GPI'),
                    ('Régimen', 'Planilla'),
                    ('Cargo', ''),
                    ('Proyecto', ''),
                    ('Sueldo', ''),
                    ('Estado laboral', 'Activo')
                ]
            )
            if not a:
                return

            def work():
                from motor import dec
                co, re, ca, pr, su, st = a.values()
                if not co or not re or (not su) or (dec(su) < 0):
                    raise ValueError('Completa empresa, régimen y sueldo válido')
                with self.c:
                    i = uid()
                    self.c.execute((
                        'INSERT INTO pagos(id,periodo,persona,empresa,regimen,cargo,proyecto,sueldo,descuento,ext'
                        'ra,monto,estado,datos,regla,vinculo,estado_laboral) '
                        'VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
                    ), (i, self.pid, person, co, re, ca, pr, su, '0', '0', '', 'Pendiente', '{}', '', i, st))
                    audit(self.c, 'Crear vínculo', i)
                win.destroy()
                self.refresh_companies()
                self.show(self.module)
                self.profile(person)
            self.safe(work)

        def bank_edit():
            sel = lt.selection()
            if not sel:
                return
            r = self.pay(sel[0])
            d = json.loads(r['datos'] or '{}')
            original = d.get('original') or [None] * 19
            bank = d.get('banco', {})
            fields = [
                (k, bank.get(k, original[ix] if ix is not None else '')) for k,
                ix in [('Fecha de ingreso', 8), ('BCP', 14), ('Interbank', 15), ('BBVA', 16), ('CCI', None), ('Moneda', 17)]
            ]
            if not messagebox.askyesno('Confidencial', '¿Mostrar datos bancarios completos?'):
                return
            a = self.form('Datos bancarios del vínculo', fields)
            if not a:
                return

            def work():
                if r['periodo'] != self.pid:
                    raise ValueError('Selecciona el mes del vínculo antes de editar')
                svc.writable(self.c, r['id'])
                d['banco'] = a
                with self.c:
                    self.c.execute('UPDATE pagos SET datos=? WHERE id=?', (json.dumps(d, ensure_ascii=False), r['id']))
                    audit(self.c, 'Editar datos bancarios', r['id'])
            self.safe(work)
        ttk.Button(frames['Vínculos'], text='Agregar vínculo al mes', command=add_link).pack(side='left')
        ttk.Button(frames['Vínculos'], text='Datos bancarios', command=bank_edit).pack(side='left', padx=5)

        def pick():
            if not current:
                self.notice('Ficha', 'No tiene vínculo en el mes seleccionado.')
                return None
            if len(current) == 1:
                return current[0]['id']
            a = self.form(
                'Selecciona vínculo',
                [('Número', '1')] + [(f"{i + 1}: {r['empresa']} / {r['regimen']}", r['cargo']) for i, r in enumerate(current)]
            )
            if a:
                try:
                    return current[int(a['Número']) - 1]['id'] if 1 <= int(a['Número']) <= len(current) else None
                except ValueError:
                    return None
        at = grid(frames['Asistencia'], ('Fecha', 'Empresa / régimen', 'Marcaciones', 'Minutos', 'Estado', 'Revisión'))
        jt = grid(frames['Justificaciones'], ('Fecha', 'Vínculo', 'Tipo', 'Motivo', 'Estado'))
        docs = grid(frames['Documentos'], ('Fecha / periodo', 'Documento', 'Estado'))

        def refill():
            for t in (at, jt, docs):
                t.delete(*t.get_children())
            for r in current:
                lab = r['empresa'] + ' / ' + r['regimen']
                for a in self.c.execute('SELECT * FROM asistencia WHERE pago=? AND eliminado=0 ORDER BY fecha', (r['id'],)):
                    at.insert(
                        '',
                        'end',
                        iid=a['id'],
                        values=(
                            a['fecha'],
                            lab,
                            ' '.join(json.loads(a['marcas'] or '[]')),
                            a['minutos'] if a['minutos'] is not None else '',
                            a['estado'],
                            'Aprobado' if a['aprobado'] else 'Pendiente'
                        )
                    )
                for j in self.c.execute('SELECT * FROM justificaciones WHERE pago=? AND eliminado=0 ORDER BY fecha', (r['id'],)):
                    jt.insert('', 'end', iid=j['id'], values=(j['fecha'], lab, j['tipo'], j['motivo'], j['estado']))
                for d in self.c.execute('SELECT * FROM documentos WHERE pago=? AND eliminado=0', (r['id'],)):
                    docs.insert(
                        '',
                        'end',
                        iid=d['id'],
                        values=(r['mes'], d['nombre'], 'Revisado' if d['confirmado'] else 'Pendiente')
                    )
        refill()

        def add_evidence():
            k = pick()
            if not k:
                return
            paths = filedialog.askopenfilenames(filetypes=[('Documentos', '*.png *.jpg *.jpeg *.webp *.pdf')])
            if not paths:
                return

            def work():
                from storage import documento
                from pathlib import Path
                svc.writable(self.c, k)
                with self.c:
                    for path in paths:
                        f = Path(path)
                        if f.stat().st_size > 50 * 1024 * 1024:
                            raise ValueError('Archivo superior a 50 MB')
                        documento(self.c, k, f.name, f.read_bytes(), self.pid)
                    audit(self.c, 'Documentos ficha', k)
                refill()
            self.safe(work)
        ttk.Button(frames['Documentos'], text='Cargar evidencia', command=add_evidence).pack(side='left')
        ttk.Button(
            frames['Documentos'],
            text='Revisar / OCR',
            command=lambda: self.review_doc(docs.selection()[0]) if docs.selection() else None
        ).pack(side='left', padx=5)

        def att(edit=False):
            if edit:
                sel = at.selection()
                a = self.c.execute('SELECT * FROM asistencia WHERE id=?', (sel[0],)).fetchone() if sel else None
                if a:
                    self.att_form(a['pago'], a)
            else:
                k = pick()
                if k:
                    self.att_form(k)
            refill()
        ttk.Button(frames['Asistencia'], text='Registrar jornada', command=att).pack(side='left')
        ttk.Button(frames['Asistencia'], text='Editar / aprobar', command=lambda: att(True)).pack(side='left', padx=5)

        def just(edit=False):
            sel = jt.selection()
            j = self.c.execute('SELECT * FROM justificaciones WHERE id=?', (sel[0],)).fetchone() if edit and sel else None
            if edit and (not j):
                return
            pay = j['pago'] if j else pick()
            if not pay:
                return
            pp = self.c.execute('SELECT * FROM periodos WHERE id=?', (self.pid,)).fetchone()
            default = f"{pp['anio']:04}-{svc.MONTHS.index(pp['mes']) + 1:02}-01"
            a = self.form(
                'Justificación (no cambia sueldo automáticamente)',
                [
                    ('Fecha', j['fecha'] if j else default),
                    ('Tipo', j['tipo'] if j else 'Permiso'),
                    ('Motivo', j['motivo'] if j else ''),
                    ('Estado', j['estado'] if j else 'Pendiente')
                ]
            )
            if not a:
                return

            def work():
                day, kind, reason, status = a.values()
                with self.c:
                    if j:
                        svc.date_check(self.c, pay, day)
                        if not kind.strip() or not reason.strip() or status not in ('Pendiente', 'Aprobada', 'Rechazada'):
                            raise ValueError('Estado o motivo inválido')
                        self.c.execute(
                            'UPDATE justificaciones SET fecha=?,tipo=?,motivo=?,estado=? WHERE id=?',
                            (day, kind, reason, status, j['id'])
                        )
                        audit(self.c, 'Editar justificación', j['id'])
                    else:
                        office.justification(self.c, pay, day, kind, reason, status)
                refill()
            self.safe(work)

        def remove_just():
            sel = jt.selection()
            if not sel or not messagebox.askyesno('Justificación', '¿Retirar justificación?'):
                return

            def work():
                j = self.c.execute('SELECT * FROM justificaciones WHERE id=?', (sel[0],)).fetchone()
                svc.writable(self.c, j['pago'])
                with self.c:
                    self.c.execute('UPDATE justificaciones SET eliminado=1 WHERE id=?', (j['id'],))
                    audit(self.c, 'Retirar justificación', j['id'])
                refill()
            self.safe(work)
        ttk.Button(frames['Justificaciones'], text='Nueva justificación', command=just).pack(side='left')
        ttk.Button(frames['Justificaciones'], text='Editar', command=lambda: just(True)).pack(side='left', padx=5)
        ttk.Button(frames['Justificaciones'], text='Retirar', command=remove_just).pack(side='left')
        ttk.Label(
            frames['Justificaciones'],
            text='Aprobar una justificación no modifica automáticamente el pago.'
        ).pack(side='bottom', anchor='w')
