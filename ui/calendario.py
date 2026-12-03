"""Presentación: calendario."""
import tkinter as tk
from tkinter import ttk, messagebox
import calendar
from storage import audit
import services as svc
import office


class OfficeCalendario:
    def office_calendar(self):
        self.heading('Calendario de oficina')
        if self.pid is None:
            ttk.Label(self.body, text='Selecciona una carpeta de mes.').pack(anchor='w')
            return
        p = self.c.execute('SELECT * FROM periodos WHERE id=?', (self.pid,)).fetchone()
        y = p['anio']
        m = svc.MONTHS.index(p['mes']) + 1
        data = {}
        for r in office.birthdays(self.c, m):
            day = int(r['nacimiento'][-2:])
            data.setdefault(day, []).append(('Cumpleaños', r['nombres'] + ' ' + r['apellidos'], None))
        for r in self.c.execute('SELECT * FROM eventos WHERE periodo=? AND eliminado=0 ORDER BY fecha', (self.pid,)):
            data.setdefault(int(r['fecha'][-2:]), []).append(('Oficina', r['titulo'], r['id']))
        for r in self.c.execute((
            'SELECT j.*,t.nombres,t.apellidos FROM justificaciones j JOIN pagos p ON j.pago=p.id JOIN '
            'personal t ON p.persona=t.id WHERE p.periodo=? AND p.eliminado=0 AND j.eliminado=0'
        ), (self.pid,)):
            data.setdefault(int(r['fecha'][-2:]), []).append((
                'Justificación',
                r['nombres'] + ' · ' + r['tipo'] + ' · ' + r['estado'],
                None
            ))

        def add(day=None):
            if not self.open_period():
                return
            a = self.form('Nuevo evento', [('Fecha', f'{y:04}-{m:02}-{day or 1:02}'), ('Evento', ''), ('Nota', '')])
            if a:

                def work():
                    with self.c:
                        office.event(self.c, self.pid, *a.values())
                    self.office_calendar()
                self.safe(work)

        def open_day(day):
            win = tk.Toplevel(self)
            win.title(f"{day} de {p['mes']}")
            win.geometry('620x380')
            f = ttk.Frame(win, padding=10)
            f.pack(fill='both', expand=True)
            for kind, title, i in data.get(day, []):
                r = ttk.Frame(f)
                r.pack(fill='x', pady=4)
                ttk.Label(r, text=f'{kind}: {title}', wraplength=410).pack(side='left')
                if i:

                    def remove(i=i):
                        if not self.open_period() or not messagebox.askyesno('Evento', '¿Retirar evento?'):
                            return
                        with self.c:
                            self.c.execute('UPDATE eventos SET eliminado=1 WHERE id=?', (i,))
                            audit(self.c, 'Retirar evento', i)
                        win.destroy()
                        self.office_calendar()

                    def edit(i=i):
                        if not self.open_period():
                            return
                        r = self.c.execute('SELECT * FROM eventos WHERE id=?', (i,)).fetchone()
                        a = self.form('Editar evento', [('Evento', r['titulo']), ('Nota', r['nota'])])
                        if a:

                            def work():
                                if not a['Evento'].strip():
                                    raise ValueError('Título obligatorio')
                                with self.c:
                                    self.c.execute('UPDATE eventos SET titulo=?,nota=? WHERE id=?', (*a.values(), i))
                                    audit(self.c, 'Editar evento', i)
                                win.destroy()
                                self.office_calendar()
                            self.safe(work)
                    ttk.Button(r, text='Editar', command=edit).pack(side='right')
                    ttk.Button(r, text='Retirar', command=remove).pack(side='right')
            ttk.Button(f, text='Agregar evento', command=lambda: (win.destroy(), add(day))).pack(anchor='w', pady=12)
        self.btn('Nuevo evento', add)
        self.btn('Exportar plantilla', self.export_template)
        ttk.Label(self.bar, text=f"{p['mes']} / {y}").pack(side='right')
        f = ttk.Frame(self.body)
        f.pack(fill='both', expand=True)
        for col, name in enumerate(('Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom')):
            f.columnconfigure(col, weight=1, uniform='day')
            ttk.Label(f, text=name, anchor='center').grid(row=0, column=col, sticky='ew', pady=5)
        for row, week in enumerate(calendar.monthcalendar(y, m), 1):
            f.rowconfigure(row, weight=1, uniform='week')
            for col, day in enumerate(week):
                if not day:
                    continue
                items = data.get(day, [])
                lines = [str(day)] + [k + ': ' + v[:26] for k, v, _ in items[:3]] + (
                    [f'+{len(items) - 3} más'] if len(items) > 3 else []
                )
                bg = self.palette.success_bg if any((k == 'Cumpleaños' for k, _, _ in items)) else self.palette.warning_bg if items else self.palette.surface
                from ui.ayudas import hint
                control = tk.Button(
                    f,
                    text='\n'.join(lines),
                    anchor='nw',
                    justify='left',
                    wraplength=125,
                    bg=bg,
                    fg=self.palette.text,
                    relief='solid',
                    bd=1,
                    command=lambda d=day: open_day(d)
                )
                hint(control, 'Pulsa para ver los cumpleaños, eventos y justificaciones de este día o agregar un evento.')
                control.grid(row=row, column=col, sticky='nsew', padx=2, pady=2)
        ttk.Label(
            self.body,
            text='Verde: cumpleaños · Ámbar: eventos o justificaciones · Selecciona un día para ver detalles.'
        ).pack(anchor='w', pady=7)
