"""Presentation-only conversion of legacy field labels to typed controls."""
from ui.kit import FieldSpec, FormDialog
import services as svc

ATT_STATES = ('Marcado', 'Inasistencia', 'Descanso', 'Permiso', 'Campo', 'Viaje', 'Pendiente')
ADJUST_TYPES = ('Descuento fijo', 'Ingreso fijo', 'Horas faltantes', 'Horas extra', 'Días faltantes')


def options_with_current(options, value):
    return tuple(dict.fromkeys((*options, *((value,) if value else ()))))


def fields_for(app, title, fields):
    result = []
    for key, raw in fields:
        value = '' if raw is None else str(raw)
        name = key.casefold()
        kind, choices, help_text = 'text', (), ''
        label = key.replace(' AAAA-MM-DD', '').replace(' (si/no)', '')
        required = False
        if '(si/no)' in name or name == 'asistencia' or value in ('si', 'no') and title.startswith('Columnas visibles'):
            kind = 'boolean'
            required = True
        elif name in ('fecha', 'nacimiento aaaa-mm-dd', 'nacimiento', 'fecha de ingreso', 'fecha ingreso', 'fecha de cese', 'fecha nacimiento'):
            kind = 'date'
            required = name == 'fecha'
        elif name == 'empresa':
            choices = tuple(x for x in app.emp['values'] if x != 'Todas')
            kind, required = 'choice', True
            choices = options_with_current(choices, value)
        elif name in ('régimen', 'regimen'):
            choices = tuple(r[0] for r in app.c.execute('SELECT DISTINCT regimen FROM pagos WHERE regimen IS NOT NULL AND regimen<>\'\''))
            kind, required = 'choice', True
            choices = options_with_current(('Planilla', 'RH', *choices), value)
        elif name in ('estado laboral', 'estado_laboral'):
            kind, required = 'choice', True
            choices = options_with_current(('Activo', 'Inactivo', 'Cesado', 'Baja'), value)
        elif name == 'estado' and title.startswith('Jornada'):
            kind, required, choices = 'choice', True, options_with_current(ATT_STATES, value)
        elif name == 'estado' and title.startswith('Justificación'):
            kind, required, choices = 'choice', True, ('Pendiente', 'Aprobada', 'Rechazada')
        elif name == 'tipo' and title.startswith('Ajuste'):
            kind, required, choices = 'choice', True, ADJUST_TYPES
        elif name == 'mes':
            kind, required, choices = 'choice', True, tuple(svc.MONTHS)
        elif name in ('año', 'día', 'refrigerio min', 'minutos esperados', 'campo/viaje/permiso: minutos efectivos', 'número del vínculo origen'):
            kind = 'integer'
        elif name in ('sueldo', 'cantidad', 'factor', 'tarifa (vacía = regla)', 'total acordado de los dos vínculos'):
            kind = 'decimal'
            required = name in ('sueldo', 'cantidad')
        if title.startswith('Justificación') and name == 'tipo':
            help_text = 'Indica la clase de justificación, por ejemplo permiso. No modifica el sueldo por sí sola.'
        elif title.startswith('Justificación') and name == 'estado':
            help_text = 'Selecciona el resultado de la revisión administrativa de esta justificación.'
        elif name == 'refrigerio min':
            help_text = 'Con cuatro marcaciones, deja 0: el refrigerio ya está registrado.'
        elif name == 'minutos esperados':
            help_text = 'Duración de la jornada prevista, en minutos. Necesaria para aprobar.'
        elif name == 'cantidad' and title.startswith('Ajuste'):
            help_text = 'Cantidad en horas o días según el tipo; los ajustes fijos se expresan en soles.'
        elif name == 'tarifa (vacía = regla)':
            help_text = 'Deja vacío para usar la tarifa de la regla existente.'
        elif name == 'marcaciones hh:mm separadas por espacio':
            label = 'Horas de entrada y salida'
            help_text = 'Ejemplo: 08:00 13:00 14:00 18:00.'
        result.append(FieldSpec(key, value, label, kind, choices, required, help_text))
    return result


def typed_form(app, title, fields):
    return FormDialog(app, title, fields_for(app, title, fields)).run()
