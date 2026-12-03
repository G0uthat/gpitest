"""Read-only projection of recoverable items. Never exposes internal IDs as labels."""
from dataclasses import dataclass


@dataclass(frozen=True)
class TrashEntry:
    key: str
    kind: str
    description: str
    period: str
    deleted_at: str


LABELS = {'periodos': 'Periodo', 'pagos': 'Vínculo salarial',
          'asistencia': 'Asistencia', 'ajustes': 'Ajuste salarial',
          'documentos': 'Documento'}


def period_label(row):
    return f"{row['mes']} {row['anio']}" if row['anio'] is not None else 'Sin periodo'


def person_label(row):
    return ' '.join(x for x in (row['apellidos'], row['nombres']) if x) or 'Sin persona asociada'


def trash_entries(connection):
    dates = {row['detalle']: row['fecha'] for row in connection.execute(
        "SELECT detalle,fecha FROM auditoria WHERE accion='Papelera' ORDER BY id")}
    output = []
    for table, label in LABELS.items():
        if table == 'periodos':
            query = 'SELECT id,anio,mes FROM periodos WHERE eliminado=1'
        elif table == 'pagos':
            query = '''SELECT p.id,p.empresa,p.regimen,t.apellidos,t.nombres,q.anio,q.mes
                       FROM pagos p LEFT JOIN personal t ON p.persona=t.id
                       LEFT JOIN periodos q ON p.periodo=q.id WHERE p.eliminado=1'''
        else:
            fields = {'asistencia': 'a.fecha AS descripcion', 'ajustes': 'a.concepto AS descripcion',
                      'documentos': 'a.nombre AS descripcion'}[table]
            period = 'COALESCE(a.periodo,p.periodo)' if table == 'documentos' else 'p.periodo'
            query = f'''SELECT a.id,{fields},t.apellidos,t.nombres,q.anio,q.mes
                        FROM {table} a LEFT JOIN pagos p ON a.pago=p.id
                        LEFT JOIN personal t ON p.persona=t.id
                        LEFT JOIN periodos q ON q.id={period} WHERE a.eliminado=1'''
        for row in connection.execute(query):
            key = f"{table}:{row['id']}"
            if table == 'periodos':
                description = period_label(row)
            elif table == 'pagos':
                description = ' · '.join(x for x in (person_label(row), row['empresa'], row['regimen']) if x)
            else:
                description = f"{person_label(row)} · {row['descripcion'] or label}"
            # Legacy entries may have no matching timestamp. Do not invent one.
            deleted = dates.get(key) or (dates.get(str(row['id'])) if table == 'pagos' else None)
            output.append(TrashEntry(key, label, description, period_label(row), deleted or 'No registrada'))
    return sorted(output, key=lambda row: (row.deleted_at == 'No registrada', row.kind, row.description.casefold()))
