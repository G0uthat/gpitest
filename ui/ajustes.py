"""Presentación: ajustes."""
import services as svc


class AdminAjustes:
    def add_adjustment(self, preset=None):
        if not self.open_period():
            return
        pay = self.choose_pay()
        if not pay:
            return
        p = svc.active(self.c, self.pid)
        a = self.form(
            'Ajuste | Descuento fijo, Ingreso fijo, Horas faltantes, Horas extra, Días faltantes',
            [
                ('Fecha', f"{p['anio']:04}-{svc.MONTHS.index(p['mes']) + 1:02}-01"),
                ('Tipo', preset[0] if preset else 'Descuento fijo'),
                ('Concepto', preset[1] if preset else ''),
                ('Cantidad', ''),
                ('Tarifa (vacía = regla)', ''),
                ('Factor', '1'),
                ('Nota', '')
            ]
        )
        if not a:
            return

        def work():
            if not a['Cantidad']:
                raise ValueError('Cantidad requerida')
            with self.c:
                svc.adjustment(self.c, pay, *a.values())
            self.show(self.module)
            self.notice('Ajustes', 'Ajuste guardado.')
        self.safe(work)

    def _render_ajustes(self):
        for t, f in [
            ('Nuevo ajuste', self.add_adjustment),
            ('Falta', lambda: self.add_adjustment(('Horas faltantes', 'Falta'))),
            ('Hora extra', lambda: self.add_adjustment(('Horas extra', 'Hora extra'))),
            ('Adelanto', lambda: self.add_adjustment(('Descuento fijo', 'Adelanto'))),
            ('Papelera', lambda: self.trash('ajustes')),
            ('Exportar XLSX', lambda: self.export(True)),
            ('PDF', self.export_pdf)
        ]:
            self.btn(t, f)
        self.table(
            ['Persona', 'Fecha', 'Tipo', 'Concepto', 'Cantidad', 'Tarifa', 'Factor', 'Nota'],
            [220, 100, 140, 170, 90, 90, 80, 200]
        )
        allowed = {r['id'] for r in self.rows()}
        for r in self.c.execute((
            'SELECT a.*,t.nombres,t.apellidos FROM ajustes a JOIN pagos p ON a.pago=p.id JOIN '
            'personal t ON p.persona=t.id WHERE a.eliminado=0 AND p.periodo=? ORDER BY a.fecha'
        ), (self.pid,)):
            if r['pago'] in allowed:
                self.tree.insert(
                    '',
                    'end',
                    iid=r['id'],
                    values=(
                        r['apellidos'] + ' ' + r['nombres'],
                        r['fecha'],
                        r['tipo'],
                        r['concepto'],
                        r['cantidad'],
                        r['tarifa'],
                        r['factor'],
                        r['nota']
                    )
                )
