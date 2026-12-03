"""Brief, contextual hover help; no changes to administrative data."""
import unicodedata
import tkinter as tk
from tkinter import ttk


def normalize(text):
    text = unicodedata.normalize('NFKD', str(text).casefold())
    return ' '.join(''.join(c for c in text if not unicodedata.combining(c)).split())


def catalog(items):
    return {normalize(k): v for k, v in items.items()}


# Explain consequences and non-obvious controls, not ordinary confirmation buttons.
BUTTONS = catalog({
    'Importar Excel': 'Carga una planilla compatible en el mes seleccionado. Revisa la importación antes de confirmarla.',
    'Exportar plantilla': 'Genera el Excel compatible con el programa; conserva los códigos para poder reimportarlo.',
    'Nuevo vínculo': 'Agrega una relación laboral al mes. Una persona puede tener más de un vínculo, por ejemplo Planilla y RH.',
    'Nueva ficha': 'Crea la ficha permanente de una persona. No hace falta crearla nuevamente cada mes.',
    'Agregar vínculo al mes': 'Añade las condiciones laborales de esta persona al periodo actual.',
    'Validar importes': 'Abre los vínculos con importes por validar. Revisa las condiciones antes de confirmar.',
    'Revisar importes': 'Consulta el primer vínculo pendiente de validación.',
    'Revisar pagos': 'Abre los vínculos pendientes de pago; valida los importes antes de registrar el pago.',
    'Ver cierre': 'Consulta el estado del periodo y los pendientes antes de cerrarlo.',
    'Revisar': 'Consulta importes, asistencia, justificaciones, ajustes y documentos del vínculo antes de validar.',
    'Calcular': 'Abre las condiciones salariales y la vista previa. No guarda ni paga hasta que confirmes.',
    'Marcar pagado': 'Registra que el pago ya se realizó fuera de la aplicación. No transfiere dinero.',
    'Más acciones': 'Abre las operaciones del vínculo: ficha, detalle, validación, pago combinado y reapertura.',
    'Exportar XLSX': 'Guarda los registros de la vista en un archivo Excel.',
    'Excel': 'Exporta los registros de la vista en un archivo Excel.',
    'CSV': 'Exporta los registros en texto tabular para otros sistemas.',
    'PDF': 'Genera un reporte de la vista listo para consultar o imprimir.',
    'Exportar': 'Elige el formato del archivo. Ocultar columnas no cambia los datos exportados.',
    'Columnas': 'Elige qué campos aparecen en la tabla; no se borran datos.',
    'Ver importes y editar': 'Despliega el detalle y los campos de edición rápida del vínculo seleccionado.',
    'Guardar cambio': 'Guarda el campo editado y deja el importe pendiente de validación.',
    'Validar histórico': 'Confirma un importe importado que ya verificaste, sin recalcularlo.',
    'Detalle de cálculo': 'Consulta la regla aplicada o las fórmulas históricas de origen.',
    'Pago combinado': 'Relaciona dos vínculos de la misma persona para evitar pagar dos veces el importe acordado.',
    'Reabrir pago': 'Permite revisar un pago confirmado. No revierte una transferencia bancaria.',
    'Deshacer': 'Recupera los últimos registros retirados durante esta sesión, si el periodo permite cambios.',
    'Recuperar registro': 'Devuelve el elemento de la Papelera a su ubicación anterior si es posible.',
    'Recuperar': 'Devuelve los elementos seleccionados a su ubicación anterior; se mantienen las restricciones del periodo.',
    'Carpetas': 'Explora los años y sus meses. Aquí también puedes crear un año vacío.',
    '+ Mes': 'Crea un mes en el año elegido: vacío, desde Excel o copiando vínculos.',
    'Crear mes': 'Crea un mes dentro del año elegido, sin generar otros meses automáticamente.',
    'Crear mi primer mes': 'Empieza eligiendo un mes y cómo quieres cargar sus registros.',
    'Mes vacío': 'Crea el periodo sin personal, pagos ni asistencia.',
    'Copiar estructura': 'Traslada los vínculos y sus condiciones; no copia pagos, faltas ni horas extras.',
    'Copiar solo activos': 'Copia únicamente los vínculos laborales activos del mes de origen.',
    'Cerrar / reabrir': 'Cierra o reabre el mes seleccionado. El cierre impide modificar sus registros.',
    'Renombrar periodo': 'Modifica el nombre del periodo seleccionado según las opciones admitidas.',
    'Continuar al cierre': 'Abre la confirmación de cierre. Revisa antes los pagos y demás pendientes.',
    'Registrar jornada': 'Registra las marcaciones, el refrigerio y la duración prevista de un día.',
    'Editar / aprobar': 'Revisa la jornada elegida antes de permitir que afecte el sueldo.',
    'Elegir días para aprobar': 'Selecciona varias jornadas completas para revisarlas y aprobarlas juntas.',
    'Aprobar selección': 'Aprueba los días elegidos si todos cumplen las validaciones. Una jornada incompleta bloquea el lote.',
    'Falta': 'Prepara un ajuste de horas faltantes. Introduce únicamente las horas autorizadas.',
    'Hora extra': 'Prepara un ajuste por horas adicionales. Revisa cantidad, tarifa y factor.',
    'Adelanto': 'Prepara un descuento fijo en soles por un adelanto autorizado.',
    'Nuevo ajuste': 'Registra un descuento o ingreso adicional con su unidad y tarifa.',
    'Asociar trabajador': 'Vincula el documento con el trabajador y vínculo correctos antes de importar asistencia.',
    'Revisar / OCR': 'Compara la imagen original con las marcaciones reconocidas y corrige cualquier error.',
    'Cargar documentos': 'Importa imágenes o PDF al almacenamiento local; se conserva una copia en la aplicación.',
    'Cargar evidencia': 'Adjunta una imagen o documento a la ficha como respaldo administrativo.',
    'OCR local / recorte': 'Lee la página o el área seleccionada sin enviar datos a internet. Revisa el resultado.',
    'Ejecutar OCR local': 'Reconoce el texto de la imagen en este equipo. Comprueba las horas antes de guardarlas.',
    'Añadir fila': 'Agrega manualmente un día y sus marcaciones a la revisión OCR.',
    'Guardar revisión': 'Guarda la lectura documental sin crear jornadas de asistencia.',
    'Crear asistencia pendiente': 'Convierte las filas en jornadas pendientes. No afectan el sueldo hasta su revisión y aprobación.',
    'IA opcional': 'Consulta el proveedor externo solo si está configurado y autorizas el envío de datos.',
    'API opcional': 'Configura un proveedor externo opcional. El OCR local no necesita una API.',
    'Datos bancarios': 'Edita las cuentas vinculadas a la persona o relación laboral seleccionada.',
    'Editar datos': 'Modifica la ficha permanente; los cambios se reflejan en las consultas de la persona.',
    'Nuevo evento': 'Añade una reunión o recordatorio al calendario de oficina, sin alterar la remuneración.',
    'Editar cumpleaños': 'Actualiza la fecha de nacimiento usada por el calendario anual.',
    'Nueva justificación': 'Registra un motivo de ausencia o permiso; no altera automáticamente el sueldo.',
    'Respaldar': 'Guarda una copia de la base local. El archivo contiene información confidencial sin cifrar.',
    'Respaldo cifrado': 'Crea un respaldo protegido con contraseña independiente. Consérvala en un lugar seguro.',
    'Respaldo automático': 'Configura la copia local al cerrar el programa. Esta copia no se cifra.',
    'Restaurar': 'Recupera una copia de seguridad; sustituye la base actual previa confirmación.',
    'Contraseña': 'Protege el acceso a la aplicación. No cifra la base SQLite activa.',
    'Auditoría': 'Consulta el registro de operaciones administrativas.',
    'Atajos': 'Consulta las combinaciones de teclado disponibles en la aplicación.',
    'Ayuda (F1)': 'Abre las instrucciones de la pantalla actual.',
    'Abrir guía interactiva': 'Vuelve a recorrer los pasos de la aplicación sin modificar datos.',
    'Ver pantalla': 'Abre el módulo explicado en este paso sin ejecutar acciones administrativas.',
    'Mostrar ayudas al pasar el cursor': 'Activa o desactiva las explicaciones breves de controles y campos.',
    'Aplicar y guardar': 'Guarda la liquidación revisada y validada. No registra todavía el pago.',
})

FIELDS = catalog({
    'Empresa': 'Selecciona la empresa de este vínculo laboral.',
    'Régimen': 'Indica si el vínculo corresponde a Planilla o Recibo por Honorarios (RH).',
    'Regimen': 'Indica si el vínculo corresponde a Planilla o Recibo por Honorarios (RH).',
    'Sueldo': 'Importe base autorizado del vínculo, en soles. No incluyas descuentos ni horas extras.',
    'Estado laboral': 'Indica si el vínculo está activo, inactivo o cesado; es distinto del estado del pago.',
    'Proyecto': 'Identifica el proyecto al que pertenece el vínculo para consultas y reportes.',
    'DNI': 'Permite identificar la ficha existente; no crees otra ficha para la misma persona.',
    'Nacimiento': 'Fecha de nacimiento para mostrar el cumpleaños cada año.',
    'Nacimiento AAAA-MM-DD': 'Fecha de nacimiento para mostrar el cumpleaños cada año.',
    'Fecha': 'Elige el día correspondiente al registro dentro del periodo aplicable.',
    'Fecha de ingreso': 'Fecha en la que comenzó la relación laboral.',
    'Fecha de cese': 'Fecha en que terminó la relación laboral, si corresponde.',
    'Cruza medianoche': 'Marca esta casilla cuando la salida pertenece al día siguiente.',
    'Aprobar': 'Marca solo después de verificar las horas efectivas y previstas; permite usar la jornada en el cálculo.',
    'Campo/viaje/permiso: minutos efectivos': 'Minutos reconocidos por una jornada sin marcaciones. Usa únicamente el tiempo aprobado.',
    'Estado': 'Selecciona el estado real del registro; un día sin datos no equivale a una falta.',
    'Tipo': 'Selecciona si el ajuste se calcula en soles, horas o días.',
    'Concepto': 'Identifica el motivo administrativo del ajuste para poder revisarlo después.',
    'Factor': 'Multiplicador autorizado de la tarifa. No lo cambies sin confirmar la regla aplicable.',
    'Nota': 'Registra información adicional que explique la jornada o ajuste, si corresponde.',
    'Número del vínculo origen': 'Elige el número de la relación laboral ya pagada que aparece en el encabezado.',
    'Total acordado de los dos vínculos': 'Importe total autorizado para ambas relaciones laborales, en soles.',
    'URL completa HTTPS': 'Dirección del proveedor externo compatible. No es necesaria para el OCR local.',
    'Modelo': 'Identificador exacto del modelo ofrecido por el proveedor configurado.',
    'Activar': 'Habilita el proveedor externo opcional; el envío de documentos requiere autorización.',
    'Marcaciones separadas por espacios': 'Escribe las entradas y salidas con formato HH:MM, separadas por espacios. No inventes horas faltantes.',
    'Día': 'Número del día del mes del documento. Verifica que coincida con la imagen original.',
    'Observaciones': 'Registra información administrativa útil, sin añadir datos innecesarios.',
    'Motivo': 'Explica el motivo de la justificación para su revisión.',
    'BCP': 'Cuenta bancaria del titular en BCP; verifica el número antes de registrar pagos.',
    'Interbank': 'Cuenta bancaria del titular en Interbank; verifica el número antes de registrar pagos.',
    'BBVA': 'Cuenta bancaria del titular en BBVA; verifica el número antes de registrar pagos.',
    'Moneda': 'Moneda de la cuenta bancaria, según los datos autorizados.',
    'Cuenta BCP': 'Cuenta bancaria del titular; verifica que corresponda a la persona.',
    'Cuenta Interbank': 'Cuenta bancaria del titular; verifica que corresponda a la persona.',
    'Cuenta BBVA': 'Cuenta bancaria del titular; verifica que corresponda a la persona.',
    'CCI': 'Código de cuenta interbancario del titular; verifica los datos antes de registrar pagos.',
})


def field_hint(field):
    """Prefer a specific explanation already supplied by the form."""
    return field.help or FIELDS.get(normalize(field.label or field.key).replace('_', ' '), '')


def hint(widget, text):
    """Attach text to a widget and return it for convenient construction."""
    if text:
        widget._gpi_hint = text
    return widget


class HoverHelp:
    DELAY = 700

    def __init__(self, app):
        self.app = app
        self.target = None
        self.timer = None
        self.popup = None
        # The bindings are additive: they never replace widget-specific actions.
        app.bind_all('<Enter>', self.enter, add='+')
        app.bind_all('<Leave>', self.leave, add='+')
        for sequence in ('<ButtonPress>', '<KeyPress>', '<MouseWheel>', '<Button-4>', '<Button-5>'):
            app.bind_all(sequence, self.dismiss, add='+')
        app.bind_all('<Destroy>', self.destroyed, add='+')

    def enabled(self):
        guide = getattr(self.app, '_guided_tour', None)
        chrome = getattr(self.app, 'chrome', None)
        return (getattr(self.app, 'hover_help_enabled', True) and not guide
                and not (chrome and chrome._drag is not None))

    def text_for(self, widget):
        if not isinstance(widget, tk.Misc):
            return ''
        explicit = getattr(widget, '_gpi_hint', '')
        if explicit:
            return explicit
        navigation = getattr(self.app, 'navigation', None)
        if navigation:
            for name, item in navigation.buttons.items():
                if widget is item:
                    from ui.experiencia import HELP
                    return name + ' · ' + HELP[name][0]
        if isinstance(widget, (ttk.Button, ttk.Menubutton, ttk.Radiobutton, ttk.Checkbutton, tk.Button)):
            return BUTTONS.get(normalize(widget.cget('text')), '')
        return ''

    def enter(self, event):
        self.dismiss()
        if not self.enabled():
            return
        widget = event.widget
        text = self.text_for(widget)
        if text:
            self.target = widget
            self.timer = self.app.after(self.DELAY, lambda: self.show(widget, text))

    def leave(self, event):
        if event.widget is self.target:
            self.dismiss()

    def destroyed(self, event):
        if event.widget is self.target:
            self.dismiss()

    def dismiss(self, _event=None):
        if self.timer is not None:
            self.app.after_cancel(self.timer)
            self.timer = None
        self.target = None
        if self.popup is not None:
            popup, self.popup = self.popup, None
            try:
                popup.destroy()
            except tk.TclError:
                pass

    def show(self, widget, text):
        self.timer = None
        if not self.enabled() or self.target is not widget:
            return
        if not widget.winfo_exists() or not widget.winfo_viewable():
            return
        # Do not pop up after the mouse has already left or over another dialog.
        if widget.winfo_containing(*widget.winfo_pointerxy()) is not widget:
            return
        p = self.app.palette
        popup = self.popup = tk.Toplevel(widget)
        popup.withdraw()
        popup.overrideredirect(True)
        popup.transient(widget.winfo_toplevel())
        popup.configure(bg=p.border, takefocus=False)
        tk.Label(popup, text=text, justify='left', wraplength=320,
                 bg=p.surface, fg=p.text, font=('Segoe UI', 9),
                 padx=10, pady=8, takefocus=False).pack(padx=1, pady=1)
        popup.update_idletasks()
        width, height = popup.winfo_reqwidth(), popup.winfo_reqheight()
        pointer_x, pointer_y = widget.winfo_pointerxy()
        x = min(max(4, pointer_x + 14), max(4, widget.winfo_screenwidth() - width - 4))
        y = pointer_y + 20
        if y + height > widget.winfo_screenheight() - 4:
            y = max(4, pointer_y - height - 10)
        popup.geometry(f'+{x}+{y}')
        popup.deiconify()
        popup.lift()
