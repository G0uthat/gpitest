"""Read-only payroll review projection. No salary rules or database writes."""
import json


def read_json(value, fallback):
    try:
        result = json.loads(value or '')
    except (ValueError, TypeError):
        return fallback
    return result if isinstance(result, type(fallback)) else fallback


def review_data(connection, pay_id):
    row = connection.execute('''SELECT p.*, t.apellidos,t.nombres,q.anio,q.mes,q.cerrado
        FROM pagos p JOIN personal t ON t.id=p.persona
        JOIN periodos q ON q.id=p.periodo
        WHERE p.id=? AND p.eliminado=0 AND q.eliminado=0''', (pay_id,)).fetchone()
    if row is None:
        return None
    data = dict(row)
    original = read_json(row['datos'], {})
    values = original.get('original')
    data['historical'] = dict(zip(('sueldo', 'descuento', 'extra', 'monto'), values[9:13])) if isinstance(values, list) and len(values) >= 13 else {}
    data['formulas'] = original.get('formulas', {})
    rule = read_json(row['regla'], {})
    data['rule'] = rule
    result = rule.get('resultado', {})
    data['calculated'] = result if isinstance(result, dict) else {}
    # The stored calculation may be stale after an edit; never present it as a new preview.
    for key, table in (('attendance', 'asistencia'), ('justifications', 'justificaciones'), ('adjustments', 'ajustes')):
        data[key] = [dict(r) for r in connection.execute(
            f'SELECT * FROM {table} WHERE pago=? AND eliminado=0 ORDER BY fecha,id', (pay_id,))]
    data['documents'] = [dict(r) for r in connection.execute(
        'SELECT id,nombre,confirmado FROM documentos WHERE pago=? AND periodo=? AND eliminado=0 ORDER BY nombre,id',
        (pay_id, row['periodo']))]
    data['unassigned'] = connection.execute(
        'SELECT COUNT(*) FROM documentos WHERE pago IS NULL AND periodo=? AND eliminado=0', (row['periodo'],)).fetchone()[0]
    data['pending_attendance'] = sum(not a['aprobado'] or a['minutos'] is None or a['esperados'] is None for a in data['attendance'])
    data['missing_minutes'] = sum(max(0, a['esperados'] - a['minutos']) for a in data['attendance']
                                  if a['aprobado'] and a['minutos'] is not None and a['esperados'] is not None)
    data['extra_minutes'] = sum(max(0, a['minutos'] - a['esperados']) for a in data['attendance']
                                if a['aprobado'] and a['minutos'] is not None and a['esperados'] is not None)
    return data


def pending(row):
    return bool(row and not row['cerrado'] and (row['estado'] or '').upper() != 'PAGADO'
                and (not row['importe_validado'] or row['monto'] in (None, '')))


def next_pending(connection, ordered_ids, current, period):
    """Only advance inside the original filtered list, wrapping once."""
    ids = tuple(ordered_ids)
    if current not in ids:
        return None
    start = ids.index(current)
    for key in ids[start+1:] + ids[:start]:
        row = connection.execute('''SELECT p.*,q.cerrado FROM pagos p JOIN periodos q ON q.id=p.periodo
            WHERE p.id=? AND p.periodo=? AND p.eliminado=0 AND q.eliminado=0''', (key, period)).fetchone()
        if pending(row):
            return key
    return None
