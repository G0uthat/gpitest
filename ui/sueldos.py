"""Presentación: sueldos."""
from ui.kit import trace_for_widget
import tkinter as tk
from ui.experiencia import friendly_error
from tkinter import ttk, messagebox
import json
from storage import uid, audit
from motor import calcular, dec, money
import services as svc


class BaseSueldos:
    def rows(self, allperiod=False):
        q = (
            'SELECT p.*, t.dni,t.apellidos,t.nombres, q.anio,q.mes FROM pagos p JOIN personal t ON '
            'p.persona=t.id JOIN periodos q ON p.periodo=q.id WHERE p.eliminado=0 AND q.eliminado=0'
        )
        args = []
        if not allperiod:
            q += ' AND p.periodo=?'
            args.append(self.pid)
        if self.emp.get() != 'Todas':
            q += ' AND p.empresa=?'
            args.append(self.emp.get())
        return list(self.c.execute(q + ' ORDER BY t.apellidos,t.nombres,p.regimen', args))

    def fill_pay(self):
        self.tree.delete(*self.tree.get_children())
        self.visible = []
        for r in self.rows(self.module == 'Historial'):
            vals = [r[k] for k in [
                'apellidos',
                'nombres',
                'empresa',
                'regimen',
                'proyecto',
                'sueldo',
                'descuento',
                'extra',
                'monto',
                'estado'
            ]] + [f"{r['mes']} {r['anio']}"]
            if self.search.get().casefold() not in ' '.join(map(str, vals)).casefold():
                continue
            self.tree.insert('', 'end', iid=r['id'], values=vals, tags=('alt',) if len(self.visible) % 2 else ())
            self.visible.append(r)

    def pay(self, i):
        return self.c.execute(
            'SELECT p.*,t.apellidos,t.nombres,t.dni FROM pagos p JOIN personal t ON p.persona=t.id WHERE p.id=?',
            (i,)
        ).fetchone()

    def editable(self, r):
        return self.pid == r['periodo'] and self.open_period()

    def add_record(self):
        if not self.open_period():
            return
        keys = ['Apellidos', 'Nombres', 'DNI', 'Empresa', 'Régimen', 'Cargo', 'Proyecto', 'Sueldo', 'Estado']
        a = self.form('Nuevo vínculo', [(k, '') for k in keys])
        if not a:
            return
        try:
            if not a['Nombres'] or not a['Apellidos']:
                raise ValueError('Nombre obligatorio')
            if dec(a['Sueldo']) < 0:
                raise ValueError('Sueldo inválido')
            with self.c:
                t = uid()
                self.c.execute('INSERT INTO personal VALUES(?,?,?,?)', (t, a['DNI'], a['Apellidos'], a['Nombres']))
                self.c.execute((
                    'INSERT INTO pagos(id,periodo,persona,empresa,regimen,cargo,proyecto,sueldo,descuento,ext'
                    'ra,monto,estado,datos,regla) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
                ), (
                    uid(),
                    self.pid,
                    t,
                    a['Empresa'],
                    a['Régimen'],
                    a['Cargo'],
                    a['Proyecto'],
                    a['Sueldo'],
                    '0',
                    '0',
                    a['Sueldo'],
                    a['Estado'],
                    '{}',
                    ''
                ))
                audit(self.c, 'Crear vínculo', t)
            self.show(self.module)
        except Exception as e:
            self.error('Error', e)

    def edit(self):
        i = self.selected()
        if not i:
            return
        r = self.pay(i)
        a = self.form(
            'Ficha del vínculo',
            [(k, r[k]) for k in ('empresa', 'regimen', 'cargo', 'proyecto', 'sueldo', 'descuento', 'extra', 'monto', 'estado')]
        )
        if not a or not self.editable(r):
            return
        try:
            for k in ('sueldo', 'descuento', 'extra', 'monto'):
                dec(a[k])
            with self.c:
                self.c.execute('UPDATE pagos SET ' + ','.join((k + '=?' for k in a)) + ' WHERE id=?', (*a.values(), i))
                audit(self.c, 'Editar vínculo', i)
            self.show(self.module)
        except Exception as e:
            self.error('Error', e)

    def calc(self):
        i = self.selected()
        if not i:
            return
        r = self.pay(i)
        if not self.editable(r):
            return
        a = self.form(
            'Regla salarial aprobada',
            [
                ('base', r['sueldo']),
                ('dias', ''),
                ('jornada', ''),
                ('faltas', '0'),
                ('extras', '0'),
                ('tarifa', ''),
                ('factor', '1'),
                ('otros', '0'),
                ('trabajados', '')
            ]
        )
        if not a:
            return
        try:
            a['trabajados'] = a['trabajados'] or None
            v = calcular(**a)
            if not messagebox.askyesno('Confirmar cálculo', json.dumps(v, indent=2) + '\n¿Aplicar esta regla al registro?'):
                return
            with self.c:
                self.c.execute(
                    'UPDATE pagos SET descuento=?,extra=?,monto=?,regla=? WHERE id=?',
                    (
                        str(dec(v['descuento']) + dec(a['otros'])),
                        v['extra'],
                        v['pago'],
                        json.dumps({'entrada': a, 'resultado': v}),
                        i
                    )
                )
                audit(self.c, 'Cálculo aprobado', i)
            self.show(self.module)
        except Exception as e:
            self.error('Cálculo', e)

    def mark(self):
        if not self.open_period():
            return
        with self.c:
            for i in self.tree.selection():
                self.c.execute("UPDATE pagos SET estado='PAGADO' WHERE id=? AND periodo=?", (i, self.pid))
                audit(self.c, 'Pago marcado', i)
        self.show(self.module)

    def choose_pay(self):
        rs = self.rows()
        win = tk.Toplevel(self)
        win.title('Seleccionar vínculo')
        win.transient(self)
        win.grab_set()
        lb = tk.Listbox(win, width=70, height=16)
        from ui.ayudas import hint
        hint(lb, 'Elige la relación laboral correcta: la misma persona puede tener vínculos de Planilla y RH.')
        lb.pack(padx=10, pady=10)
        out = []
        for r in rs:
            lb.insert('end', f"{r['apellidos']} {r['nombres']} | {r['empresa']} | {r['regimen']}")

        def ok():
            if lb.curselection():
                out.append(rs[lb.curselection()[0]]['id'])
                win.destroy()
        ttk.Button(win, text='Seleccionar', command=ok).pack(pady=8)
        self.wait_window(win)
        return out[0] if out else None

    def _render_base_sueldos(self, name):
        if name == 'Sueldos':
            self.btn('Importar Excel', self.import_file)
            self.btn('Nuevo registro', self.add_record)
            self.btn('Editar', self.edit)
            self.btn('Marcar pagado', self.mark)
            self.btn('Papelera', self.trash_pay)
        if name == 'Personal':
            self.btn('Ficha', self.edit)
        if name in ('Sueldos', 'Descuentos y horas extras'):
            self.btn('Calcular', self.calc)
        self.btn('Exportar CSV', self.export)
        self.btn('Exportar XLSX', lambda: self.export(True))
        self.search = tk.StringVar()
        ttk.Entry(self.bar, textvariable=self.search, width=23).pack(side='right')
        trace_for_widget(self.bar, self.search, lambda *_: self.fill_pay())
        self.table(
            [
                'Apellidos',
                'Nombres',
                'Empresa',
                'Régimen',
                'Proyecto',
                'Sueldo',
                'Descuento',
                'Adicional',
                'A pagar',
                'Estado',
                'Periodo'
            ],
            [145, 140, 85, 110, 110, 90, 90, 90, 100, 105, 110]
        )
        self.fill_pay()
        self.tree.bind('<Double-1>', lambda e: self.edit())
        return


class AdminSueldos:
    def editable(self, r):
        try:
            if r['periodo'] != self.pid:
                raise ValueError('Selecciona el periodo del registro')
            svc.writable(self.c, r['id'])
            return True
        except Exception as e:
            self.warn('Edición', friendly_error(e, 'Edición'))
            return False

    def schedule_search(self):
        old = getattr(self, '_search_job', None)
        if old:
            self.after_cancel(old)
        tree = self.tree
        variable = self.search

        def run():
            self._search_job = None
            if tree.winfo_exists() and self.tree is tree and (self.search is variable):
                self.fill_pay()
        self._search_job = self.after(140, run)

    def update_total(self):
        if hasattr(self, 'total') and self.total.winfo_exists():
            self.total.config(text=f"{len(self.visible)} vínculos · S/ {sum((dec(r['monto']) for r in self.visible), dec(0)):,.2f}")

    def fill_pay(self):
        self.tree.delete(*self.tree.get_children())
        self.visible = []
        for r in self.rows(self.module == 'Historial'):
            if any((v.get() != 'Todos' and v.get() != str(r[k]) for k, v in self.filters.items())):
                continue
            values = [r[k] or '' for k in (
                'apellidos',
                'nombres',
                'empresa',
                'regimen',
                'proyecto'
            )] + [f'{money(r[k]):.2f}' if r[k] not in ('', None) else '' for k in ('sueldo', 'descuento', 'extra', 'monto')] + [
                r['estado'],
                'Validado' if r['importe_validado'] else 'Por revisar',
                f"{r['mes']} {r['anio']}",
                r['cargo'],
                r['estado_laboral'],
                '••••' + r['dni'][-4:] if r['dni'] else ''
            ]
            if self.search.get().casefold() not in ' '.join(map(str, values)).casefold():
                continue
            self.tree.insert('', 'end', iid=r['id'], values=values, tags=('alt',) if len(self.visible) % 2 else ())
            self.visible.append(r)
        self.update_total()
        if self.module == "Sueldos" and getattr(self, "payroll_view", None):
            self.payroll_view.update_rows()

    def columns(self):
        cols = list(self.tree['columns'])
        a = self.form(
            'Columnas visibles (si/no)',
            [(k, 'si' if k in self.tree['displaycolumns'] or self.tree['displaycolumns'] == ('#all',) else 'no') for k in cols]
        )
        if a:
            selected = [k for k in cols if a[k].lower() == 'si']
            self.tree['displaycolumns'] = selected or cols

    def add_record(self):
        if not self.open_period():
            return
        a = self.form(
            'Nuevo vínculo',
            [
                ('Apellidos', ''),
                ('Nombres', ''),
                ('DNI', ''),
                ('Empresa', ''),
                ('Régimen', ''),
                ('Cargo', ''),
                ('Proyecto', ''),
                ('Sueldo', ''),
                ('Estado laboral', 'Activo')
            ]
        )
        if not a:
            return

        def work():
            if not a['Nombres'].strip() or not a['Apellidos'].strip() or (not a['Empresa'].strip()) or (not a['Régimen'].strip()) or (a['Sueldo'] == '') or (dec(a['Sueldo']) < 0):
                raise ValueError('Completa nombre, empresa, régimen y sueldo válido')
            matches = self.c.execute('SELECT * FROM personal WHERE dni=? AND dni<>?', (a['DNI'], '')).fetchall()
            person = uid()
            if matches:
                matching = [
                    r for r in matches if r['nombres'].casefold() == a['Nombres'].casefold() and r['apellidos'].casefold() == a['Apellidos'].casefold()
                ]
                if len(matching) == 1 and messagebox.askyesno(
                    'DNI existente',
                    '¿Vincular a la persona existente sin fusionar sus contratos?'
                ):
                    person = matching[0]['id']
                elif not messagebox.askyesno('DNI duplicado', '¿Crear una ficha distinta?'):
                    return
            i = uid()
            with self.c:
                self.c.execute('INSERT OR IGNORE INTO personal VALUES(?,?,?,?)', (person, a['DNI'], a['Apellidos'], a['Nombres']))
                self.c.execute((
                    'INSERT INTO pagos(id,periodo,persona,empresa,regimen,cargo,proyecto,sueldo,descuento,ext'
                    'ra,monto,estado,datos,regla,vinculo,estado_laboral) '
                    'VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
                ), (
                    i,
                    self.pid,
                    person,
                    a['Empresa'],
                    a['Régimen'],
                    a['Cargo'],
                    a['Proyecto'],
                    a['Sueldo'],
                    '0',
                    '0',
                    '',
                    'Pendiente',
                    '{}',
                    '',
                    i,
                    a['Estado laboral']
                ))
                audit(self.c, 'Crear vínculo', i)
            self.refresh_companies()
            self.show(self.module)
        self.safe(work)

    def edit(self):
        i = self.selected()
        r = self.pay(i) if i else None
        if not r or not self.editable(r):
            return
        fields = ('empresa', 'regimen', 'cargo', 'proyecto', 'sueldo', 'estado_laboral')
        a = self.form('Editar vínculo mensual', [(k, r[k]) for k in fields])
        if not a:
            return

        def work():
            if a['sueldo'] == '' or dec(a['sueldo']) < 0:
                raise ValueError('Sueldo inválido')
            with self.c:
                self.c.execute(
                    'UPDATE pagos SET ' + ','.join((k + '=?' for k in fields)) + ',importe_validado=0 WHERE id=?',
                    (*a.values(), i)
                )
                audit(self.c, 'Editar vínculo', i)
            self.refresh_companies()
            self.show(self.module)
        self.safe(work)

    def open_review(self):
        ids = self.tree.selection()
        if len(ids) == 1:
            from ui.revision import ReviewWindow
            self.safe(lambda: ReviewWindow(self, ids[0]))

    def detail(self):
        i = self.selected()
        r = self.pay(i) if i else None
        if not r:
            return
        d = json.loads(r['datos'] or '{}')
        text = r['regla'] or 'Importe histórico sin regla validada. Fórmulas de origen:\n' + json.dumps(
            d.get('formulas', {}),
            ensure_ascii=False,
            indent=2
        )
        win = tk.Toplevel(self)
        win.title('Trazabilidad')
        win.geometry('730x570')
        w = tk.Text(win, wrap='word')
        w.pack(fill='both', expand=True)
        w.insert('1.0', text)
        w.config(state='disabled')

    def calc(self, relation=None):
        pay = self.selected()
        record = self.pay(pay) if pay else None
        if record and self.editable(record):
            from ui.liquidacion import run_wizard
            run_wizard(self, pay, record, relation)

    def combined(self):
        i = self.selected()
        r = self.pay(i) if i else None
        if not r or not self.editable(r):
            return
        options = self.c.execute((
            'SELECT id,empresa,regimen,monto FROM pagos WHERE persona=? AND periodo=? AND id<>? AND '
            "eliminado=0 AND importe_validado=1 AND UPPER(estado)='PAGADO'"
        ), (r['persona'], r['periodo'], i)).fetchall()
        if not options:
            self.warn('Pago combinado', 'No hay otro vínculo pagado y validado de esta persona en el periodo.')
            return
        labels = [f"{j + 1}. {x['empresa']} | {x['regimen']} | S/ {x['monto']}" for j, x in enumerate(options)]
        a = self.form(
            'Pago combinado | ' + '; '.join(labels),
            [('Número del vínculo origen', '1'), ('Total acordado de los dos vínculos', '')]
        )
        if not a:
            return

        def work():
            j = int(a['Número del vínculo origen']) - 1
            if not 0 <= j < len(options) or not a['Total acordado de los dos vínculos']:
                raise ValueError('Selecciona origen y total')
            self.calc({'origen': options[j]['id'], 'total_acordado': a['Total acordado de los dos vínculos']})
        self.safe(work)

    def validate_historical(self):
        i = self.selected()
        r = self.pay(i) if i else None
        if not r or not self.editable(r):
            return
        if r['monto'] in ('', None):
            self.warn('Pago', 'No hay monto registrado')
            return
        if messagebox.askyesno('Validar importe', '¿Confirmas el importe histórico de S/ ' + str(r['monto']) + ' sin recalcular?'):
            with self.c:
                self.c.execute('UPDATE pagos SET importe_validado=1 WHERE id=?', (i,))
                audit(self.c, 'Validación manual histórica', i)
            self.show(self.module)
            self.notice('Sueldos', 'Importe histórico validado.')

    def mark(self):
        if not self.open_period():
            return
        ids = list(self.tree.selection())
        if not ids:
            return
        if not messagebox.askyesno('Confirmar pago', f'¿Marcar {len(ids)} registros como pagados? No realiza transferencias.'):
            return

        def work():
            with self.c:
                for i in ids:
                    r = svc.writable(self.c, i)
                    if r['periodo'] != self.pid or not r['importe_validado'] or r['monto'] in ('', None):
                        raise ValueError('Todos los importes seleccionados deben estar validados')
                    self.c.execute("UPDATE pagos SET estado='PAGADO' WHERE id=?", (i,))
                    audit(self.c, 'Pago confirmado', i)
            self.show(self.module)
            self.notice('Sueldos', 'Estado de pago registrado. No se realizó ninguna transferencia.')
        self.safe(work)

    def reopen_pay(self):
        i = self.selected()
        r = self.pay(i) if i else None
        if not r or not self.open_period() or r['periodo'] != self.pid:
            return
        if messagebox.askyesno('Reabrir', '¿Cambiar estado de pago a Pendiente?'):

            def work():
                with self.c:
                    self.c.execute("UPDATE pagos SET estado='Pendiente' WHERE id=?", (i,))
                    audit(self.c, 'Reabrir pago', i)
                self.show(self.module)
                self.notice('Sueldos', 'Pago reabierto.')
            self.safe(work)

    def _render_payroll(self, name):
        self.heading(name)
        if name == 'Sueldos':
            from ui.sueldos_vista import PayrollView
            self.payroll_view = PayrollView(self)
            return
        for label, fn in [('Excel', lambda: self.export(True)), ('CSV', self.export), ('PDF', self.export_pdf)]:
            self.btn(label, fn)
        extra = tk.Frame(self.body, bg=self.palette.background)
        extra.pack(fill='x', pady=(0, 7))
        from ui.kit import FlowBar
        actions = FlowBar(extra)
        actions.pack(side='top', fill='x')
        for label, fn in [
            ('Detalle de cálculo', self.detail),
            ('Pago combinado', self.combined),
            ('Validar histórico', self.validate_historical),
            ('Reabrir pago', self.reopen_pay),
            ('Columnas', self.columns)
        ]:
            actions.add(label, fn)
        self.total = ttk.Label(extra, text='')
        self.total.pack(side='right')
        self._payroll_filters(name)
        self.table(
            [
                'Apellidos',
                'Nombres',
                'Empresa',
                'Régimen',
                'Proyecto',
                'Sueldo',
                'Descuento',
                'Adicional',
                'A pagar',
                'Estado',
                'Validación',
                'Periodo',
                'Cargo',
                'Estado laboral',
                'DNI'
            ],
            [145, 140, 85, 110, 110, 90, 90, 90, 100, 105, 120, 110, 150, 110, 100]
        )
        self.tree['displaycolumns'] = list(self.tree['columns'])[:12]
        trace_for_widget(self.tree, self.search, lambda *_: self.schedule_search())
        self.fill_pay()
        self.tree.bind('<Double-1>', lambda e: self.person_detail())
        return

    def _payroll_filters(self, name):
        from ui.kit import FlowBar

        filters = FlowBar(self.body)
        self.payroll_filters = filters
        filters.pack(fill='x', pady=(0, 8))
        self.search = tk.StringVar()
        search_group = ttk.Frame(filters)
        ttk.Label(search_group, text='Buscar').pack(side='left')
        from ui.ayudas import hint
        search = ttk.Entry(search_group, textvariable=self.search, width=21)
        hint(search, 'Busca por nombre, apellidos u otros datos de la tabla. Ctrl+F abre la búsqueda.')
        search.pack(side='left', padx=(5, 3))
        filters.add_widget(search_group)
        self.filters = {}
        rows = self.rows(name == 'Historial')
        for label, key in (
            ('Proyecto', 'proyecto'), ('Régimen', 'regimen'), ('Estado', 'estado')
        ):
            group = ttk.Frame(filters)
            ttk.Label(group, text=label).pack(side='left', padx=(0, 4))
            value = tk.StringVar(value='Todos')
            options = ['Todos'] + sorted({str(row[key]) for row in rows if row[key]})
            combo = ttk.Combobox(
                group, textvariable=value, values=options, width=13, state='readonly'
            )
            hint(combo, f'Filtra por {label.lower()}; Todos muestra todos los valores.')
            combo.pack(side='left', padx=(0, 3))
            combo.bind('<<ComboboxSelected>>', lambda event: self.fill_pay())
            self.filters[key] = value
            filters.add_widget(group)
