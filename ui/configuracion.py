"""Presentación: configuracion."""
import tkinter as tk
from tkinter import ttk, filedialog, messagebox, simpledialog
import datetime as dt
import datetime
import sqlite3
import os
import tempfile
from pathlib import Path
import storage
from storage import connect, get, setval, VERSION
import services as svc
import security


class BaseConfiguracion:
    def backup(self):
        p = filedialog.asksaveasfilename(defaultextension='.sqlite', filetypes=[('Respaldo SQLite', '*.sqlite')])
        if p:
            with sqlite3.connect(p) as dest:
                self.c.backup(dest)
            self.notice('Respaldo', 'Base de datos y documentos guardados.')

    def restore_backup(self):
        p = filedialog.askopenfilename(filetypes=[('Respaldo SQLite', '*.sqlite')])
        if not p:
            return
        try:
            with sqlite3.connect(p) as src:
                if src.execute('PRAGMA integrity_check').fetchone()[0] != 'ok' or src.execute('PRAGMA user_version').fetchone()[0] != 1:
                    raise ValueError('Respaldo inválido')
                if not messagebox.askyesno('Restaurar', '¿Reemplazar datos actuales? Se creará un respaldo previo.'):
                    return
                with sqlite3.connect(
                    storage.ROOT / ('previo-' + datetime.datetime.now().strftime('%Y%m%d%H%M%S') + '.sqlite')
                ) as dst:
                    self.c.backup(dst)
                src.backup(self.c)
            self.pid = None
            self.refresh_periods()
            self.show('Inicio')
        except Exception as e:
            self.error('Respaldo', e)

    def _render_base_configuracion(self):
        self.btn('Cerrar / reabrir periodo', self.toggle_period)
        self.btn('Crear respaldo', self.backup)
        self.btn('Restaurar respaldo', self.restore_backup)
        tk.Label(self.body, text=(
            f'Almacenamiento local:\n{storage.ROOT}'
            f'\n\nOCR: Tesseract instalado localmente.\nNo se envían datos a servicios externos.'
        ), justify='left', bg=self.palette.background, fg=self.palette.text).pack(anchor='w')
        return


class AdminConfiguracion:
    def password_dialog(self):
        old = simpledialog.askstring('Contraseña', 'Contraseña actual (vacía si no existe)', show='*', parent=self)
        if old is None:
            return
        new = simpledialog.askstring('Contraseña', 'Nueva contraseña (mín. 10 caracteres)', show='*', parent=self)
        if new is None:
            return
        again = simpledialog.askstring('Contraseña', 'Repetir contraseña', show='*', parent=self)
        if new != again:
            self.warn('Contraseña', 'No coinciden')
            return
        self.safe(lambda: security.set_password(self.c, old, new))

    def lock_app(self):
        if not get(self.c, 'password'):
            self.warn('Bloqueo', 'Configura una contraseña primero.')
            return
        self.withdraw()
        if self.authenticate():
            self.deiconify()
        else:
            self.on_exit()

    def api_config(self):
        a = self.form(
            'Proveedor API compatible con Chat Completions',
            [
                ('URL completa HTTPS', get(self.c, 'api_url', '')),
                ('Modelo', get(self.c, 'api_model', '')),
                ('Activar (si/no)', 'si' if get(self.c, 'api_enabled') == '1' else 'no')
            ]
        )
        if not a:
            return
        key = simpledialog.askstring('API', 'Clave nueva (dejar vacía para conservar)', show='*', parent=self)
        if key is None:
            return

        def work():
            encrypted = security.protect(key) if key else get(self.c, 'api_key')
            enabled = a['Activar (si/no)'] == 'si'
            if enabled and (not encrypted or not a['Modelo'] or (not a['URL completa HTTPS'])):
                raise ValueError('Falta URL, modelo o clave')
            with self.c:
                for k, v in [
                    ('api_url', a['URL completa HTTPS']),
                    ('api_model', a['Modelo']),
                    ('api_enabled', '1' if enabled else '0'),
                    ('api_key', encrypted)
                ]:
                    setval(self.c, k, v)
            if enabled and messagebox.askyesno(
                'Prueba API',
                '¿Enviar únicamente la palabra de prueba al proveedor configurado? No incluye documentos.'
            ):
                self.job(
                    lambda: security.api_request(a['URL completa HTTPS'], security.protect(encrypted, True), a['Modelo']),
                    lambda r: self.notice('Prueba de conexión', 'Conexión correcta.') if r[0] else self.error('IA', r[1])
                )
        self.safe(work)

    def auto_backup(self):
        enabled = messagebox.askyesno(
            'Respaldo automático',
            '¿Crear una copia de seguridad local al cerrar el programa? No se cifra el archivo.'
        )
        with self.c:
            setval(self.c, 'auto_backup', '1' if enabled else '0')

    def audit_view(self):
        win = tk.Toplevel(self)
        win.title('Auditoría')
        win.geometry('850x500')
        t = ttk.Treeview(win, columns=('Fecha', 'Acción', 'Detalle'), show='headings')
        t.pack(fill='both', expand=True)
        for k in t['columns']:
            t.heading(k, text=k)
        for r in self.c.execute('SELECT fecha,accion,detalle FROM auditoria ORDER BY id DESC LIMIT 1000'):
            t.insert('', 'end', values=tuple(r))

    def backup(self):
        p = filedialog.asksaveasfilename(defaultextension='.sqlite', filetypes=[('Respaldo SQLite', '*.sqlite')])
        if not p:
            return
        if Path(p).resolve() == (storage.ROOT / 'gestion.sqlite').resolve():
            self.warn('Respaldo', 'Elige otro archivo')
            return
        self.safe(lambda: (
            svc.backup(self.c, p),
            self.notice('Respaldo', 'Respaldo guardado; contiene datos confidenciales sin cifrar.')
        ))

    def encrypted_backup(self):
        p = filedialog.asksaveasfilename(defaultextension='.gpibak', filetypes=[('Respaldo cifrado', '*.gpibak')])
        if not p:
            return
        password = simpledialog.askstring('Respaldo cifrado', 'Contraseña del archivo (mín. 10 caracteres)', show='*', parent=self)
        if password is None:
            return
        confirm = simpledialog.askstring('Respaldo cifrado', 'Repite la contraseña', show='*', parent=self)
        if password != confirm:
            self.warn('Respaldo', 'No coinciden')
            return

        def work():
            with tempfile.TemporaryDirectory() as tmp:
                file = svc.backup(self.c, Path(tmp) / 'backup.sqlite')
                data = security.encrypt_backup(file.read_bytes(), password)
            dest = Path(p)
            part = dest.with_suffix(dest.suffix + '.tmp')
            part.write_bytes(data)
            os.replace(part, dest)
            self.notice('Respaldo', 'Archivo cifrado guardado. Conserva la contraseña por separado.')
        self.safe(work)

    def restore_backup(self):
        p = filedialog.askopenfilename(filetypes=[
            ('Respaldos', '*.sqlite *.gpibak'),
            ('SQLite', '*.sqlite'),
            ('Cifrado', '*.gpibak')
        ])
        if not p:
            return

        def work():
            if Path(p).resolve() == (storage.ROOT / 'gestion.sqlite').resolve():
                raise ValueError('Selecciona un respaldo distinto de la base activa')
            tmp = None
            if Path(p).suffix.lower() == '.gpibak':
                password = simpledialog.askstring('Restaurar respaldo', 'Contraseña del respaldo', show='*', parent=self)
                if password is None:
                    return
                plain = security.decrypt_backup(Path(p).read_bytes(), password)
                tmp = tempfile.TemporaryDirectory()
                file = Path(tmp.name) / 'backup.sqlite'
                file.write_bytes(plain)
            else:
                file = Path(p)
            src = sqlite3.connect(file.resolve().as_uri() + '?mode=ro', uri=True)
            try:
                if src.execute('PRAGMA integrity_check').fetchone()[0] != 'ok' or src.execute('PRAGMA user_version').fetchone()[0] not in range(1, VERSION + 1):
                    raise ValueError('Respaldo inválido')
                tables = {r[0] for r in src.execute("SELECT name FROM sqlite_master WHERE type='table'")}
                if not {
                    'pagos',
                    'personal',
                    'periodos',
                    'asistencia',
                    'documentos'
                } <= tables or src.execute('PRAGMA foreign_key_check').fetchone():
                    raise ValueError('Esquema o relaciones inválidas')
                if not messagebox.askyesno('Restaurar', '¿Reemplazar datos actuales? Se creará un respaldo previo.'):
                    return
                svc.backup(self.c, storage.ROOT / ('previo-' + dt.datetime.now().strftime('%Y%m%d%H%M%S') + '.sqlite'))
                src.backup(self.c)
            finally:
                src.close()
                if tmp:
                    tmp.cleanup()
            self.c.close()
            from storage import connect
            self.c = connect()
            self.hover_help_enabled = get(self.c, 'ui_hover_help', '1') == '1'
            self.pid = None
            self.refresh_periods()
            self.refresh_companies()
            self.show('Inicio')
            self.withdraw()
            if self.authenticate():
                self.deiconify()
            else:
                self.on_exit()
        self.safe(work)

    def _render_configuracion(self):
        appearance = ttk.Frame(self.body, padding=(8, 4))
        appearance.pack(fill='x')
        ttk.Label(appearance, text='Apariencia', font=('Segoe UI', 11, 'bold')).pack(side='left', padx=(0, 12))
        mode = tk.StringVar(value=self.theme_mode)
        for text, value in (('Claro', 'light'), ('Oscuro', 'dark')):
            ttk.Radiobutton(appearance, text=text, value=value, variable=mode, command=lambda v=value: self.choose_theme(v)).pack(side='left', padx=4)
        appearance.mode = mode
        frame_row = ttk.Frame(self.body, padding=(8, 0, 8, 4))
        frame_row.pack(fill='x')
        frame_native = tk.BooleanVar(value=not self.chrome.requested if hasattr(self, 'chrome') else False)
        frame_check = ttk.Checkbutton(frame_row, text='Usar marco del sistema', variable=frame_native,
                                      command=lambda: self.chrome.choose(not frame_native.get()))
        frame_check.pack(anchor='w')
        from ui.ayudas import hint
        hint(frame_check, 'Activa el marco tradicional si tu equipo presenta problemas con la barra de título moderna.')
        for t, f in [
            ('Cerrar / reabrir', self.toggle_period),
            ('Archivar a papelera', self.delete_period),
            ('Renombrar periodo', self.rename_period),
            ('Respaldar', self.backup),
            ('Restaurar', self.restore_backup)
        ]:
            self.btn(t, f)
        from ui.inicio import DashboardScroll
        scroll = DashboardScroll(self.body, self.palette)
        scroll.pack(fill='both', expand=True)
        help_row = ttk.Frame(scroll.content, padding=8)
        help_row.pack(fill='x')
        ttk.Label(help_row, text='Guía y ayudas', font=('Segoe UI', 11, 'bold')).pack(anchor='w')
        ttk.Button(help_row, text='Abrir guía interactiva', command=self.open_guided_tour).pack(anchor='w', pady=(6, 4))
        enabled = tk.BooleanVar(value=self.hover_help_enabled)
        ttk.Checkbutton(help_row, text='Mostrar ayudas al pasar el cursor', variable=enabled, command=lambda: self.set_hover_help(enabled.get())).pack(anchor='w')
        ttk.Label(help_row, text='Recorre las pantallas o deja el cursor sobre un control para conocer su función.', wraplength=410, style='Muted.TLabel').pack(anchor='w', pady=(4, 0))
        for t, f, desc in [
            ('Contraseña', self.password_dialog, 'Protección de acceso a la aplicación (no cifra SQLite).'),
            ('Bloquear', self.lock_app, 'Solicitar contraseña antes de volver a entrar.'),
            ('API opcional', self.api_config, 'OpenAI compatible; claves protegidas con DPAPI en Windows.'),
            ('Respaldo cifrado', self.encrypted_backup, 'AES-GCM con contraseña independiente; conserva toda la base.'),
            ('Respaldo automático', self.auto_backup, 'Copia local al cerrar; incluye imágenes y configuración.'),
            ('Auditoría', self.audit_view, 'Registro de operaciones administrativas.')
        ]:
            r = ttk.Frame(scroll.content, padding=8)
            r.pack(fill='x')
            ttk.Button(r, text=t, width=22, command=f).pack(side='left')
            label = ttk.Label(r, text=desc, justify='left')
            label.pack(side='left', padx=12, fill='x', expand=True)
            label.bind('<Configure>', lambda e, w=label: w.configure(wraplength=max(110, e.width)))
        location = ttk.Label(scroll.content, text=f'Almacenamiento local: {storage.ROOT}', wraplength=500)
        location.pack(anchor='w', pady=10)
        scroll.bind_children(scroll.canvas)
