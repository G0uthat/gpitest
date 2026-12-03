"""Presentación: periodos."""
import tkinter as tk
from tkinter import ttk, messagebox, simpledialog
import datetime as dt
import storage
from storage import audit
import services as svc
from ui.experiencia import friendly_error


class BasePeriodos:
    def refresh_periods(self):
        self.periods = list(self.c.execute('SELECT * FROM periodos WHERE eliminado=0 ORDER BY anio DESC,id DESC'))
        self.period['values'] = [f"{r['mes']} {r['anio']}" + (' · Cerrado' if r['cerrado'] else '') for r in self.periods]
        idx = next((i for i, r in enumerate(self.periods) if r['id'] == self.pid), 0)
        if self.periods:
            self.period.current(idx)
            self.pid = self.periods[idx]['id']
        else:
            self.period.set('Sin periodo')
            self.pid = None

    def select_period(self):
        self.pid = self.periods[self.period.current()]['id']
        self.show(self.module)

    def new_period(self):
        y = simpledialog.askinteger('Periodo', 'Año', initialvalue=2026, minvalue=1, maxvalue=9999, parent=self)
        if y is None:
            return
        m = simpledialog.askstring('Periodo', 'Nombre del mes', initialvalue='Noviembre', parent=self)
        if not m or not m.strip():
            return
        try:
            with self.c:
                self.pid = self.c.execute('INSERT INTO periodos(anio,mes) VALUES(?,?)', (y, m.strip())).lastrowid
                audit(self.c, 'Crear periodo', str(self.pid))
            self.refresh_periods()
            self.show(self.module)
        except Exception as e:
            self.error('Error', e)

    def open_period(self):
        if self.pid is None:
            self.warn('Periodo', 'Crea o selecciona un periodo.')
            return False
        r = self.c.execute('SELECT cerrado FROM periodos WHERE id=?', (self.pid,)).fetchone()
        if r[0]:
            self.warn('Periodo', 'El periodo está cerrado.')
            return False
        return True

    def toggle_period(self):
        if self.pid is None:
            return
        if messagebox.askyesno('Periodo', '¿Cambiar estado de cierre del periodo?'):
            with self.c:
                self.c.execute('UPDATE periodos SET cerrado=1-cerrado WHERE id=?', (self.pid,))
                audit(self.c, 'Cambio de cierre', str(self.pid))
            self.refresh_periods()
            self.show(self.module)


class AdminPeriodos:
    def open_period(self):
        try:
            svc.active(self.c, self.pid)
            return True
        except Exception as e:
            self.warn('Periodo', friendly_error(e, 'Periodo'))
            return False

    def new_period(self):
        a = self.form(
            'Crear periodo',
            [
                ('Año', str(dt.date.today().year)),
                ('Mes', svc.MONTHS[dt.date.today().month - 1]),
                ('Copiar del periodo actual (si/no)', 'no'),
                ('Solo activos (si/no)', 'si')
            ]
        )
        if not a:
            return

        def work():
            y = int(a['Año'])
            m = a['Mes'].strip().capitalize()
            if not 1 <= y <= 9999 or m not in svc.MONTHS:
                raise ValueError('Introduce año válido y nombre completo de mes')
            old = self.pid
            with self.c:
                new = self.c.execute('INSERT INTO periodos(anio,mes) VALUES(?,?)', (y, m)).lastrowid
                if a['Copiar del periodo actual (si/no)'] == 'si' and old:
                    svc.copy_period(self.c, old, new, a['Solo activos (si/no)'] == 'si')
                audit(self.c, 'Crear periodo', new)
            self.pid = new
            self.refresh_periods()
            self.show(self.module)
        self.safe(work)

    def delete_period(self):
        if not self.open_period():
            return
        n = self.c.execute('SELECT COUNT(*) FROM pagos WHERE periodo=?', (self.pid,)).fetchone()[0]
        d = self.c.execute('SELECT COUNT(*) FROM documentos WHERE periodo=?', (self.pid,)).fetchone()[0]
        if messagebox.askyesno('Papelera', f'¿Archivar periodo con {n} vínculos y {d} documentos? Se hará respaldo previo.'):

            def work():
                svc.backup(self.c, storage.ROOT / ('previo-' + dt.datetime.now().strftime('%Y%m%d%H%M%S') + '.sqlite'))
                svc.delete_item(self.c, 'periodos', self.pid)
                self._recent_trash = [('periodos', self.pid)]
                self.pid = None
                self.refresh_periods()
                self.show(self.module)
            self.safe(work)

    def rename_period(self):
        if not self.open_period():
            return
        if self.c.execute('SELECT 1 FROM pagos WHERE periodo=?', (self.pid,)).fetchone():
            self.warn('Periodo', 'Solo se puede renombrar un periodo vacío; evita alterar fechas históricas.')
            return
        a = self.form('Cambiar periodo vacío', [('Año', '2026'), ('Mes', 'Noviembre')])
        if not a:
            return

        def work():
            y = int(a['Año'])
            m = a['Mes'].capitalize()
            if not 1 <= y <= 9999 or m not in svc.MONTHS:
                raise ValueError('Fecha no válida')
            with self.c:
                self.c.execute('UPDATE periodos SET anio=?,mes=? WHERE id=?', (y, m, self.pid))
                audit(self.c, 'Renombrar periodo', self.pid)
            self.refresh_periods()
            self.show(self.module)
        self.safe(work)


class OfficePeriodos:
    def refresh_periods(self):
        self.periods = list(self.c.execute('SELECT * FROM periodos WHERE eliminado=0'))
        self.periods.sort(key=lambda r: (
            r['anio'], svc.MONTHS.index(r['mes']) if r['mes'] in svc.MONTHS else 99))
        self.period['values'] = [f"{r['anio']} / {r['mes']}" +
                                 (' · Cerrado' if r['cerrado'] else '') for r in self.periods]
        index = next((i for i, r in enumerate(self.periods) if r['id'] == self.pid), None)
        if index is None and self.pid is None and not getattr(self, '_initial_period', False):
            index = next((i for i, r in enumerate(self.periods)
                          if r['anio'] == self.year and r['mes'] == 'Noviembre'),
                         len(self.periods) - 1 if self.periods else None)
        self._initial_period = True
        if index is not None:
            period = self.periods[index]
            self.pid = period['id']
            self.year = period['anio']
            self.period.current(index)
        else:
            self.pid = None
            self.period.set(f'{self.year} / Sin mes')
        self.navigation.sync_period()

    def select_period(self):
        index = self.period.current()
        if index >= 0:
            period = self.periods[index]
            self.navigation.select(period['anio'], period['id'])

    def new_year(self):
        y = simpledialog.askinteger('Nueva carpeta', 'Año', initialvalue=self.year + 1, minvalue=1, maxvalue=9999, parent=self)
        if y is None:
            return

        def work():
            with self.c:
                self.c.execute('INSERT INTO anios VALUES(?)', (y,))
                audit(self.c, 'Crear año', y)
            self.year = y
            self.pid = None
            self.refresh_periods()
            self.show(self.module)
            self.notice('Periodo', f'Año {y} creado correctamente.')
        self.safe(work)

    def new_period(self):
        from ui.periodo_asistente import new_month
        new_month(self)
