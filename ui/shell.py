"""Presentación: shell."""
import tkinter as tk
from tkinter import ttk, messagebox, simpledialog
import threading
import queue
import storage
from storage import connect, get
import services as svc
import security


class BaseShell:
    def __init__(self):
        super().__init__()
        self.title('GPI & ERCON | Gestión de sueldos')
        self.geometry('1280x780')
        self.minsize(850, 550)
        self.c = connect()
        self.pid = None
        self.module = 'Inicio'
        self.style = ttk.Style(self)
        from ui.experiencia import read_theme
        self.apply_theme(read_theme(self.c))
        from ui.navigation import Navigation
        self.year = 2026
        self.navigation = Navigation(self)
        self.emp = self.navigation.emp
        self.period = self.navigation.period
        self.body = tk.Frame(self.navigation.main, bg=self.palette.background, padx=16, pady=12)
        self.body.pack(fill='both', expand=True)
        self.refresh_periods()
        self.show('Inicio')
        from ui.ayudas import HoverHelp
        self.hover_help_enabled = get(self.c, 'ui_hover_help', '1') == '1'
        self.hover_help = HoverHelp(self)
        # Register once for the lifetime of the root. This also works with
        # Python 3.12, without selectively unbinding other root callbacks.
        for sequence, method in (('<Configure>', 'app_configured'),
                                 ('<Map>', 'app_configured'),
                                 ('<Unmap>', 'app_unmapped'),
                                 ('<ButtonPress-1>', 'real_click')):
            self.bind(sequence, lambda event, m=method: self.guide_event(m, event), add='+')

    def guide_event(self, method, event):
        guide = getattr(self, '_guided_tour', None)
        if guide is not None:
            getattr(guide, method)(event)

    def cancel_ui_search(self):
        job = getattr(self, '_search_job', None)
        if job is not None:
            self.after_cancel(job)
            self._search_job = None

    def show(self, name):
        self.cancel_ui_search()
        self.module = name
        self.navigation.refresh()
        for w in self.body.winfo_children():
            w.destroy()
        tk.Label(self.body, text=name, bg=self.palette.background, fg=self.palette.text, font=('Segoe UI', 22, 'bold')).pack(anchor='w', pady=(0, 12))
        self.bar = tk.Frame(self.body, bg=self.palette.background)
        self.bar.pack(fill='x', pady=(0, 12))
        if name == 'Inicio':
            self.dashboard()
            return
        if name in ('Sueldos', 'Personal', 'Historial', 'Reportes', 'Descuentos y horas extras'):
            return self._render_base_sueldos(name)
        if name == 'Asistencia':
            return self._render_base_asistencia()
        if name == 'Lectura de documentos':
            return self._render_base_documentos()
        if name == 'Papelera':
            return self._render_base_papelera()
        if name == 'Configuración':
            return self._render_base_configuracion()


class AdminShell:
    def __init__(self):
        self.jobs = queue.Queue()
        self.locked = False
        super().__init__()
        self.withdraw()
        self.title('GPI & ERCON | Gestión administrativa 5.4')
        self.protocol('WM_DELETE_WINDOW', self.on_exit)
        self._poll_job = self.after(150, self.poll)
        if self.authenticate():
            from ui.window import ModernWindow
            self.chrome = ModernWindow(self)
            self.deiconify()
            self.update_idletasks()
            self.chrome.apply()
            self.refresh_periods()
            self.refresh_companies()
            self.show('Inicio')
        else:
            self.destroy()

    def authenticate(self):
        stored = get(self.c, 'password')
        if not stored:
            return True
        for _ in range(3):
            p = simpledialog.askstring('Acceso', 'Contraseña de acceso', show='*', parent=self)
            if p is None:
                return False
            if security.verify(p, stored):
                return True
            messagebox.showerror('Acceso', 'Contraseña incorrecta', parent=self)
        return False

    def stop_poll(self):
        if getattr(self, '_poll_job', None):
            self.after_cancel(self._poll_job)
            self._poll_job = None

    def on_exit(self):
        self.stop_poll()
        guide = getattr(self, '_guided_tour', None)
        if guide:
            guide.close()
        if hasattr(self, 'hover_help'):
            self.hover_help.dismiss()
        try:
            if get(self.c, 'auto_backup') == '1':
                svc.backup(self.c, storage.ROOT / 'automatico.sqlite')
            self.c.close()
        finally:
            self.destroy()

    def poll(self):
        try:
            while True:
                callback, value = self.jobs.get_nowait()
                try:
                    callback(value)
                except tk.TclError:
                    pass
                except Exception as e:
                    self.error('Operación', e)
        except queue.Empty:
            pass
        self._poll_job = self.after(150, self.poll)

    def job(self, fn, done):

        def run():
            try:
                self.jobs.put((done, (True, fn())))
            except Exception as e:
                self.jobs.put((done, (False, e)))
        threading.Thread(target=run, daemon=True).start()

    def report_callback_exception(self, exc_type, exc, traceback):
        self.error('Operación', exc)

    def safe(self, fn):
        try:
            return fn()
        except Exception as e:
            self.error('Operación', e)

    def refresh_companies(self):
        companies = sorted({r[0] for r in self.c.execute('SELECT DISTINCT empresa FROM pagos') if r[0]} | {'GPI', 'ERCON'})
        self.emp['values'] = ['Todas'] + companies

    def heading(self, name):
        self.cancel_ui_search()
        self.module = name
        self.navigation.refresh()
        for w in self.body.winfo_children():
            w.destroy()
        tk.Label(self.body, text=name, font=('Segoe UI', 22, 'bold'), bg=self.palette.background, fg=self.palette.text).pack(anchor='w', pady=(0, 10))
        self.bar = tk.Frame(self.body, bg=self.palette.background)
        self.bar.pack(fill='x', pady=(0, 10))

    def show(self, name):
        if name == 'Inicio':
            super().show(name)
            return
        if name == 'Sueldos':
            return self._render_payroll(name)
        if name == 'Historial':
            return self.render_history()
        if name == 'Reportes':
            return self.render_reports()
        self.heading(name)
        if name == 'Asistencia':
            return self._render_asistencia()
        elif name == 'Lectura de documentos':
            return self._render_documentos()
        elif name == 'Descuentos y horas extras':
            return self._render_ajustes()
        elif name == 'Personal':
            return self._render_personal()
        elif name == 'Papelera':
            return self._render_papelera()
        elif name == 'Configuración':
            return self._render_configuracion()


class OfficeShell:
    def show(self, name):
        if name == 'Personal':
            self.people()
        elif name == 'Calendario de oficina':
            self.office_calendar()
        else:
            super().show(name)
            if name in ('Inicio', 'Reportes'):
                self.btn('Exportar plantilla', self.export_template)
        guide = getattr(self, '_guided_tour', None)
        if guide:
            guide.screen_changed()
