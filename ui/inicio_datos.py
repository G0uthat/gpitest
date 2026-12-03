"""Read-only dashboard projections. No payroll rules or database mutations."""
from dataclasses import dataclass
from decimal import Decimal

from motor import dec


@dataclass(frozen=True)
class MonthOverview:
    period: object
    company: str
    links: int = 0
    total: Decimal = Decimal(0)
    paid: Decimal = Decimal(0)
    pending: Decimal = Decimal(0)
    discounts: Decimal = Decimal(0)
    extras: Decimal = Decimal(0)
    missing: tuple = ()
    invalid: tuple = ()
    calculated: tuple = ()
    to_calculate: tuple = ()
    unpaid: tuple = ()
    ready_to_pay: tuple = ()
    paid_count: int = 0
    attendance_count: int = 0
    attendance_pending: tuple = ()
    documents_count: int = 0
    documents_pending: tuple = ()
    global_documents_pending: int = 0
    groups: tuple = ()

    @property
    def closed(self):
        return bool(self.period and self.period['cerrado'])

    @property
    def validation_pending(self):
        return self.invalid


def has_amount(row):
    return row['monto'] not in (None, '')


def is_paid(row):
    return (row['estado'] or '').upper() == 'PAGADO'


def overview(connection, period_id, company='Todas'):
    """Match the existing module scope, excluding deleted records.

    A blank amount is not a zero payment. Attendance without rows is not an
    absence. Unassigned periodless documents are a separate shared queue.
    """
    period = connection.execute(
        'SELECT * FROM periodos WHERE id=? AND eliminado=0', (period_id,)
    ).fetchone()
    if period is None:
        return MonthOverview(None, company)
    scope = 'p.periodo=? AND p.eliminado=0'
    parameters = [period_id]
    if company != 'Todas':
        scope += ' AND p.empresa=?'
        parameters.append(company)
    rows = list(connection.execute(
        'SELECT p.id,p.empresa,p.proyecto,p.monto,p.estado,p.descuento,p.extra,'
        'p.importe_validado, EXISTS(SELECT 1 FROM calculos c WHERE c.pago=p.id) AS calculated '
        'FROM pagos p JOIN personal t ON t.id=p.persona WHERE ' + scope +
        ' ORDER BY t.apellidos,t.nombres,p.regimen,p.id', parameters
    ))
    attendance = list(connection.execute(
        'SELECT a.id,a.aprobado,a.esperados,a.minutos FROM asistencia a '
        'JOIN pagos p ON p.id=a.pago WHERE a.eliminado=0 AND ' + scope +
        ' ORDER BY a.fecha,a.id', parameters
    ))
    # Unassigned documents with this period are shown for every company, just
    # like the Documents screen. A periodless shared queue is reported apart.
    document_scope = ('d.eliminado=0 AND (d.periodo=? OR '
                      '(d.periodo IS NULL AND d.pago IS NULL)) AND '
                      '(d.pago IS NULL OR (' + scope + '))')
    documents = list(connection.execute(
        'SELECT d.id,d.confirmado,d.periodo FROM documentos d '
        'LEFT JOIN pagos p ON p.id=d.pago WHERE ' + document_scope +
        ' ORDER BY d.nombre,d.id', [period_id, *parameters]
    ))
    groups = {}
    for row in rows:
        key = (row['empresa'] or 'Sin empresa', row['proyecto'] or 'Sin proyecto')
        number, total = groups.get(key, (0, dec(0)))
        groups[key] = (number + 1, total + dec(row['monto']))
    missing = tuple(row['id'] for row in rows if not has_amount(row))
    invalid = tuple(row['id'] for row in rows if not row['importe_validado'] or not has_amount(row))
    invalid_set = set(invalid)
    unpaid = tuple(row['id'] for row in rows if not is_paid(row))
    ready = tuple(row['id'] for row in rows if not is_paid(row) and row['importe_validado'] and has_amount(row))
    return MonthOverview(
        period=period, company=company, links=len(rows),
        total=sum((dec(row['monto']) for row in rows), dec(0)),
        paid=sum((dec(row['monto']) for row in rows if is_paid(row)), dec(0)),
        pending=sum((dec(row['monto']) for row in rows if not is_paid(row)), dec(0)),
        discounts=sum((dec(row['descuento']) for row in rows), dec(0)),
        extras=sum((dec(row['extra']) for row in rows), dec(0)),
        missing=missing, invalid=invalid,
        calculated=tuple(row['id'] for row in rows if row['calculated']),
        to_calculate=tuple(row['id'] for row in rows if row['id'] in invalid_set and not is_paid(row)),
        unpaid=unpaid, ready_to_pay=ready, paid_count=len(rows)-len(unpaid),
        attendance_count=len(attendance),
        attendance_pending=tuple(row['id'] for row in attendance
                                 if not row['aprobado'] or row['esperados'] is None or row['minutos'] is None),
        documents_count=len(documents),
        documents_pending=tuple(row['id'] for row in documents if not row['confirmado']),
        global_documents_pending=sum(not row['confirmado'] and row['periodo'] is None for row in documents),
        groups=tuple((*key, number, total) for key, (number, total) in sorted(groups.items())),
    )


def stages(data):
    """Six presentation states, derived from evidence rather than a checklist."""
    if data.period is None:
        return [('Sin mes', 'neutral')] * 6
    loaded = (f'{data.links} vínculos', 'success') if data.links else ('Sin vínculos', 'warning')
    if data.attendance_pending:
        review = (f'{len(data.attendance_pending)} por revisar', 'warning')
    elif data.attendance_count:
        review = ('Registrada y revisada', 'success')
    else:
        review = ('Sin registros', 'neutral')
    if not data.links:
        calculation = ('Sin vínculos', 'neutral')
    elif data.invalid:
        calculation = (f'{len(data.calculated)} con cálculo', 'warning')
    elif len(data.calculated) == data.links:
        calculation = ('Cálculos registrados', 'success')
    else:
        calculation = ('Importes confirmados', 'neutral')
    validate = ((f'{len(data.invalid)} por validar', 'warning') if data.invalid else
                ('Validados', 'success') if data.links else ('Sin vínculos', 'neutral'))
    pay = ((f'{len(data.unpaid)} por pagar', 'warning') if data.unpaid else
           ('Marcados pagados', 'success') if data.links else ('Sin vínculos', 'neutral'))
    close = ('Cerrado', 'success') if data.closed else ('Abierto', 'warning')
    return [loaded, review, calculation, validate, pay, close]
