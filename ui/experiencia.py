"""Presentation preferences, contextual help and safe user-facing feedback."""
import re
import sqlite3
import tkinter as tk
from tkinter import ttk, messagebox
from storage import get, setval
from ui.kit import configure, button, Toast

HELP = {
    'Inicio': ('Trabaja de izquierda a derecha en el flujo del mes.', 'Crea un mes, importa Excel y revisa los pendientes antes de cerrar.'),
    'Sueldos': ('Selecciona una fila y pulsa Revisar para consultar importes y evidencias.', 'Calcula con las condiciones autorizadas, valida el importe y después registra el pago.'),
    'Personal': ('Cada persona tiene una ficha permanente.', 'Usa los vínculos laborales para separar Planilla y RH; no dupliques personas.'),
    'Asistencia': ('Elige un vínculo y pulsa un día del calendario.', 'Un día vacío no es una falta. Revisa las horas antes de aprobar.'),
    'Calendario de oficina': ('Consulta cumpleaños, eventos y justificaciones.', 'Pulsa un día para ver o editar los eventos del mes.'),
    'Lectura de documentos': ('Carga una captura y vincúlala al trabajador y al mes.', 'Ejecuta OCR local, compara con la imagen y corrige antes de crear asistencia pendiente.'),
    'Descuentos y horas extras': ('Usa las plantillas Falta, Hora extra o Adelanto.', 'Comprueba la unidad y tarifa; registra solo conceptos autorizados.'),
    'Historial': ('Consulta importes de periodos anteriores.', 'Cambiar los filtros no cambia los registros guardados.'),
    'Reportes': ('Selecciona empresa y periodo antes de exportar.', 'Protege los archivos que contengan información personal.'),
    'Papelera': ('Selecciona los elementos que quieres recuperar.', 'Los registros retirados siguen disponibles; algunos requieren reabrir el periodo o pago.'),
    'Configuración': ('Personaliza la apariencia y administra respaldos.', 'La contraseña de acceso no cifra la base activa. Guarda los respaldos en un lugar seguro.'),
}

ERRORS = {
    'Periodo no disponible o cerrado': 'Selecciona un mes abierto. Si está cerrado, reábrelo desde Configuración si estás autorizado.',
    'Vínculo no disponible': 'El vínculo ya no está disponible. Actualiza la vista o consulta Papelera.',
    'Pago confirmado: reabrir el pago antes de editar': 'El pago ya está confirmado. Reábrelo antes de editarlo.',
    'La fecha no pertenece al periodo seleccionado': 'Selecciona una fecha dentro del año y mes actuales.',
    'Destino no vacío': 'El mes de destino ya tiene registros. Elige un mes vacío.',
    'Falta sueldo base': 'Registra el sueldo base autorizado del vínculo antes de calcular.',
    'Divisores positivos requeridos': 'Los días de la base salarial y las horas por jornada deben ser mayores que cero.',
    'Hay asistencia pendiente de revisión': 'Revisa y aprueba las jornadas pendientes antes de aplicar el cálculo.',
    'La aprobación exige minutos efectivos y esperados explícitos': 'Completa los minutos efectivos y esperados antes de aprobar la jornada.',
    'Se requieren 2 o 4 marcaciones verificadas': 'Comprueba que existan dos o cuatro marcaciones. Corrige los registros incompletos antes de aprobar.',
    'No duplicar refrigerio en cuatro marcaciones': 'Con cuatro marcaciones el refrigerio ya está registrado. No lo descuentes dos veces.',
    'Orden de horas inválido; verificar cambio de día': 'Revisa el orden de las horas y marca el cruce de medianoche si corresponde.',
    'Ya existe un registro para esa fecha; editar explícitamente': 'Ya existe una jornada en esa fecha. Ábrela desde el calendario para editarla.',
    'Días trabajados inválidos': 'Los días remunerados deben estar entre cero y los días de la base salarial.',
    'Valores o divisores inválidos': 'Comprueba que los importes y las bases de cálculo sean válidos.',
    'Contraseña actual incorrecta': 'Comprueba la contraseña actual e inténtalo otra vez.',
    'Usa al menos 10 caracteres': 'Elige una contraseña de al menos diez caracteres.',
    'Contraseña incorrecta o respaldo alterado': 'Comprueba la contraseña y que el respaldo no esté dañado.',
    'Año/mes de la plantilla no coincide con la carpeta seleccionada': 'La plantilla pertenece a otro periodo. Selecciona el mes correcto o corrige la hoja Periodo.',
    'Periodo con registros; importar en un periodo vacío': 'Para importar el Excel original, elige un mes vacío y evita duplicados.',
    'Código de persona repetido': 'Comprueba que cada código de persona aparezca una sola vez en Personal.',
    'Código de vínculo repetido': 'Comprueba que cada código laboral aparezca una sola vez en Vinculos.',
    'DNI ya registrado; usa el código de la ficha existente': 'Ya existe una ficha con ese documento. Utiliza su código de persona.',
    'OCR local no instalado. Utiliza el instalador de Tesseract o compila con ocr_runtime.': 'El motor OCR no está disponible. Comprueba Tesseract o reinstala la distribución con OCR incluido.',
    'Reabrir primero el pago combinado dependiente': 'Reabre primero el pago combinado que depende de este importe.',
}

FALLBACKS = {
    'Error de importación': 'Revisa que el archivo sea una plantilla compatible y que sus encabezados, fechas y códigos sean correctos.',
    'Cálculo': 'Revisa el sueldo, los días, la jornada y la asistencia aprobada antes de volver a calcular.',
    'Asistencia': 'Comprueba la fecha, las marcaciones y los minutos de la jornada.',
    'Documento': 'Comprueba que el documento pueda abrirse y esté asociado al trabajador y periodo correctos.',
    'Respaldo': 'Comprueba la ubicación, los permisos y la integridad del respaldo.',
    'OCR': 'Comprueba que Tesseract esté disponible y que la imagen pueda abrirse. Vuelve a intentar el reconocimiento.',
    'IA': 'Comprueba la conexión y los datos del proveedor en Configuración. Puedes continuar con OCR local.',
}


def friendly_error(error, context='Operación'):
    """Never display arbitrary exception content, paths, keys or SQL."""
    raw = str(error)
    if raw in ERRORS:
        return ERRORS[raw]
    match = re.fullmatch(r'(Personal|Vinculos|Asistencia|Justificaciones|Calendario|Periodo), fila (\d+): (.*)', raw, re.DOTALL)
    if match:
        sheet, row, detail = match.groups()
        return f'Revisa la hoja {sheet}, fila {row}. ' + friendly_error(detail, 'Error de importación')
    if isinstance(error, PermissionError):
        return 'No se pudo acceder al archivo. Ciérralo si está abierto en Excel y comprueba los permisos.'
    if isinstance(error, FileNotFoundError):
        return 'No se encontró el archivo. Selecciónalo nuevamente.'
    if isinstance(error, sqlite3.IntegrityError):
        return 'El registro ya existe o está relacionado con otros datos. Revisa el periodo y la ficha antes de repetir la operación.'
    if isinstance(error, sqlite3.OperationalError) and 'locked' in raw.lower():
        return 'La base de datos está ocupada. Cierra otras instancias de la aplicación y vuelve a intentar.'
    return FALLBACKS.get(context, 'No se pudo completar la operación. Revisa los datos y vuelve a intentarlo. Si continúa, consulta al responsable del sistema.')


def read_theme(connection):
    return 'dark' if get(connection, 'ui_theme', 'light') == 'dark' else 'light'


def first_use(connection):
    return not get(connection, 'ui_welcome_seen') and not connection.execute('SELECT 1 FROM periodos LIMIT 1').fetchone()


class Experience:
    def apply_theme(self, mode, persist=False):
        if mode not in ('light', 'dark'):
            return
        if persist:
            with self.c:
                setval(self.c, 'ui_theme', mode)
        self.theme_mode = mode
        self.palette = configure(self.style, mode)
        p = self.palette
        self.configure(bg=p.background)
        for pattern, value in (
            ('*Toplevel.background', p.background), ('*Canvas.background', p.background),
            ('*Text.background', p.surface), ('*Text.foreground', p.text),
            ('*Text.insertBackground', p.text), ('*Text.selectBackground', p.selected),
            ('*Text.selectForeground', p.text), ('*Listbox.background', p.surface),
            ('*Listbox.foreground', p.text), ('*Listbox.selectBackground', p.selected),
            ('*Listbox.selectForeground', p.text), ('*Menu.background', p.surface),
            ('*Menu.foreground', p.text), ('*Menu.activeBackground', p.selected),
            ('*Menu.activeForeground', p.text), ('*Menu.disabledForeground', p.disabled),
            ('*Label.background', p.background), ('*Label.foreground', p.text),
            ('*Entry.background', p.surface), ('*Entry.foreground', p.text),
            ('*Entry.insertBackground', p.text), ('*Button.background', p.button),
            ('*Button.foreground', p.text),
        ):
            self.option_add(pattern, value, 80)
        if hasattr(self, 'navigation'):
            self.navigation.main.configure(bg=p.background)
            self.navigation.configure_shell_styles()
            self.navigation.retheme_sidebar()
            if hasattr(self, 'chrome'):
                self.chrome.retheme()
            for menu in (self.navigation.period_menu, *self.navigation.year_menus):
                menu.configure(bg=p.surface, fg=p.text, activebackground=p.selected, activeforeground=p.text)
            self.body.configure(bg=p.background)
            self.show(self.module)

    def choose_theme(self, mode):
        self.apply_theme(mode, persist=True)
        self.notice('Apariencia', 'Tema oscuro guardado.' if mode == 'dark' else 'Tema claro guardado.')

    def notice(self, title, message, tone='success', **_kwargs):
        text = f'{title}: {message}'
        if not hasattr(self, 'navigation'):
            return
        self.navigation.notify(text.replace('\n', ' · '))
        if not hasattr(self, '_notice_toast'):
            self._notice_toast = Toast(self.navigation.main)
        self._notice_toast.show(text, tone, duration=6500 if tone == 'warning' else 4500)

    def warn(self, title, message, **kwargs):
        self.notice(title, message, 'warning', **kwargs)

    def error(self, title, error):
        messagebox.showerror(title, friendly_error(error, title), parent=self)

    def open_guided_tour(self):
        from ui.guia import GuidedTour
        existing = getattr(self, '_guided_tour', None)
        if existing and existing.window.winfo_exists():
            existing.schedule()
            existing.window.lift()
            return existing
        self._guided_tour = GuidedTour(self)
        return self._guided_tour

    def set_hover_help(self, enabled):
        with self.c:
            setval(self.c, 'ui_hover_help', '1' if enabled else '0')
        self.hover_help_enabled = bool(enabled)
        self.hover_help.dismiss()

    def contextual_help(self):
        win = tk.Toplevel(self)
        win.title('Ayuda · ' + self.module)
        win.transient(self)
        frame = ttk.Frame(win, padding=18)
        frame.pack(fill='both', expand=True)
        ttk.Label(frame, text=self.module, style='Title.TLabel').pack(anchor='w')
        for text in HELP.get(self.module, ()):
            ttk.Label(frame, text=text, wraplength=420, justify='left').pack(anchor='w', pady=6)
        ttk.Label(frame, text='F1: ayuda de la pantalla · Ctrl+F: buscar · Ctrl+N: nuevo', wraplength=420, style='Muted.TLabel').pack(anchor='w', pady=10)
        actions = ttk.Frame(frame)
        actions.pack(fill='x')
        button(actions, 'Abrir guía interactiva', lambda: (win.destroy(), self.open_guided_tour())).pack(side='left')
        button(actions, 'Cerrar', win.destroy, 'primary').pack(side='right')
        win.bind('<Escape>', lambda _e: win.destroy())
        win.focus_set()

    def welcome_panel(self, parent):
        if not first_use(self.c):
            return
        panel = ttk.Frame(parent, padding=10)
        panel.pack(fill='x', pady=(0, 8))
        ttk.Label(panel, text='Primeros pasos', font=('Segoe UI', 15, 'bold')).pack(anchor='w')
        label = ttk.Label(panel, text='1. Crea el mes.  2. Importa tu Excel.  3. Revisa los pendientes antes de pagar.', wraplength=440)
        label.pack(anchor='w', pady=5)
        from ui.kit import FlowBar
        actions = FlowBar(panel)
        actions.pack(fill='x')
        actions.add_widget(button(actions, 'Crear mi primer mes', self.new_period, 'primary'))
        def dismiss():
            with self.c:
                setval(self.c, 'ui_welcome_seen', '1')
            panel.destroy()
        actions.add_widget(button(actions, 'Abrir guía interactiva', self.open_guided_tour))
        actions.add_widget(button(actions, 'Ocultar guía', dismiss))
