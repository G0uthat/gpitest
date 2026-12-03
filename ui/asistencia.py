"""Presentación: asistencia."""
import tkinter as tk
from ui.experiencia import friendly_error
from tkinter import ttk, messagebox
import datetime
import calendar
import json
from storage import uid, audit
from motor import duracion
import services as svc


class BaseAsistencia:
    def add_att(self):
        if not self.open_period():
            return
        i = self.choose_pay()
        if not i:
            return
        a = self.form(
            'Registro de asistencia',
            [
                ('fecha', datetime.date.today().isoformat()),
                ('entrada', ''),
                ('salida', ''),
                ('refrigerio minutos', '0'),
                ('estado', 'Pendiente'),
                ('nota', '')
            ]
        )
        if not a:
            return
        try:
            datetime.date.fromisoformat(a['fecha'])
            n = duracion(a['entrada'], a['salida'], a['refrigerio minutos']) if a['entrada'] and a['salida'] else None
            with self.c:
                self.c.execute((
                    'INSERT INTO asistencia(id,pago,fecha,entrada,salida,refrigerio,minutos,estado,nota) '
                    'VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(pago,fecha) DO UPDATE SET '
                    'entrada=excluded.entrada,salida=excluded.salida,refrigerio=excluded.refrigerio,minutos=e'
                    'xcluded.minutos,estado=excluded.estado,nota=excluded.nota'
                ), (uid(), i, a['fecha'], a['entrada'], a['salida'], int(a['refrigerio minutos']), n, a['estado'], a['nota']))
                audit(self.c, 'Asistencia', i)
            self.show(self.module)
        except Exception as e:
            self.error('Asistencia', e)

    def _render_base_asistencia(self):
        self.btn('Registrar jornada', self.add_att)
        self.table(['Persona', 'Fecha', 'Entrada', 'Salida', 'Minutos', 'Estado', 'Nota'], [220, 100, 85, 85, 80, 120, 200])
        for r in self.c.execute((
            'SELECT a.*,t.nombres,t.apellidos FROM asistencia a JOIN pagos p ON a.pago=p.id JOIN '
            'personal t ON p.persona=t.id WHERE p.periodo=? AND a.eliminado=0 AND p.eliminado=0'
        ), (self.pid,)):
            self.tree.insert(
                '',
                'end',
                iid=r['id'],
                values=(
                    r['apellidos'] + ' ' + r['nombres'],
                    r['fecha'],
                    r['entrada'],
                    r['salida'],
                    r['minutos'],
                    r['estado'],
                    r['nota']
                )
            )
        return


class AdminAsistencia:
    def calendar_view(self):
        if hasattr(self, 'attendance_view'):
            self.attendance_view.notebook.select(self.attendance_view.calendar)

    def add_att(self):
        if self.open_period():
            i = self.choose_pay()
            if i:
                self.att_form(i)

    def edit_att(self):
        i = self.selected()
        a = self.c.execute('SELECT * FROM asistencia WHERE id=?', (i,)).fetchone() if i else None
        if a:
            self.att_form(a['pago'], a)

    def att_form(self, pay, a=None, date=None):
        try:
            p = svc.active(self.c, self.pid)
            svc.writable(self.c, pay)
        except Exception as e:
            self.warn('Asistencia', friendly_error(e, 'Asistencia'))
            return
        default = f"{p['anio']:04}-{svc.MONTHS.index(p['mes']) + 1:02}-01"
        marks = ' '.join(json.loads(a['marcas'] or '[]')) if a else ''
        fields = [
            ('Fecha', a['fecha'] if a else date or default),
            ('Marcaciones HH:MM separadas por espacio', marks),
            ('Refrigerio min', a['refrigerio'] if a else '0'),
            ('Minutos esperados', a['esperados'] if a else ''),
            ('Estado', a['estado'] if a else 'Marcado'),
            ('Campo/viaje/permiso: minutos efectivos', a['minutos'] if a and a['estado'] != 'Marcado' else ''),
            ('Cruza medianoche (si/no)', 'si' if a and a['nocturno'] else 'no'),
            ('Aprobar (si/no)', 'si' if a and a['aprobado'] else 'no'),
            ('Nota', a['nota'] if a else '')
        ]
        v = self.form('Jornada | Marcado, Inasistencia, Descanso, Permiso, Campo, Viaje, Pendiente', fields)
        if not v:
            return

        def work():
            z = list(v.values())
            if a and z[0] != a['fecha']:
                raise ValueError('Para cambiar fecha, retira y crea un registro nuevo')
            with self.c:
                svc.save_att(
                    self.c,
                    pay,
                    z[0],
                    z[1].split(),
                    z[2] or 0,
                    z[3],
                    z[4],
                    z[7] == 'si',
                    z[6] == 'si',
                    z[5],
                    z[8],
                    a['documento'] if a else None,
                    bool(a)
                )
            self.show(self.module)
            self.notice('Asistencia', 'Jornada guardada.')
        self.safe(work)

    def _render_asistencia(self):
        for t, f in [
            ('Registrar jornada', self.add_att),
            ('Calendario', self.calendar_view),
            ('Editar / aprobar', self.edit_att),
            ('Papelera', lambda: self.trash('asistencia')),
            ('Exportar XLSX', lambda: self.export(True)),
            ('PDF', self.export_pdf)
        ]:
            self.btn(t, f)
        from ui.asistencia_vista import AttendanceView
        self.attendance_view = AttendanceView(self, self._attendance_table)

    def _attendance_table(self):
        self.table(
            ['Persona', 'Fecha', 'Marcaciones', 'Refrigerio min', 'Efectivos min', 'Esperados min', 'Estado', 'Aprobación', 'Nota'],
            [230, 105, 180, 105, 105, 105, 110, 110, 240]
        )
        allowed = {r['id'] for r in self.rows()}
        for a in self.c.execute((
            'SELECT a.*,t.apellidos,t.nombres FROM asistencia a JOIN pagos p ON a.pago=p.id JOIN '
            'personal t ON p.persona=t.id WHERE a.eliminado=0 AND p.periodo=? ORDER BY a.fecha'
        ), (self.pid,)):
            if a['pago'] not in allowed:
                continue
            marks = ' '.join(json.loads(a['marcas'] or '[]')) or ' '.join(filter(None, [a['entrada'], a['salida']]))
            self.tree.insert(
                '',
                'end',
                iid=a['id'],
                values=(
                    a['apellidos'] + ' ' + a['nombres'],
                    a['fecha'],
                    marks,
                    a['refrigerio'],
                    a['minutos'] if a['minutos'] is not None else '',
                    a['esperados'] if a['esperados'] is not None else '',
                    a['estado'],
                    'Aprobado' if a['aprobado'] else 'Pendiente',
                    a['nota']
                )
            )
        self.tree.bind('<Double-1>', lambda e: self.edit_att())
