"""Dashboard projection tests on an isolated synthetic database."""
import unittest
from decimal import Decimal

from storage import connect, uid, documento
from ui.inicio_datos import overview, stages
from verify_ui_phase0 import seed


def demo_month(connection):
    """Three fictional links; one confirmed historical payment, one open calculation,
    and one missing amount. Include an unrelated month and deleted rows."""
    period = seed(connection, uid)
    ids = [row[0] for row in connection.execute('SELECT id FROM pagos ORDER BY rowid')]
    first, second, third = ids
    with connection:
        connection.execute('UPDATE pagos SET monto=?,importe_validado=0 WHERE id=?', ('', third))
        connection.execute('INSERT INTO calculos(id,pago,detalle) VALUES(?,?,?)', (uid(), first, '{}'))
        pending_att = uid()
        connection.execute('INSERT INTO asistencia(id,pago,fecha,aprobado,minutos,esperados) VALUES(?,?,?,?,?,?)',
                           (pending_att, third, '2026-11-01', 0, None, 540))
        incomplete = uid()
        connection.execute('INSERT INTO asistencia(id,pago,fecha,aprobado,minutos,esperados) VALUES(?,?,?,?,?,?)',
                           (incomplete, third, '2026-11-02', 1, None, 540))
        approved_att = uid()
        connection.execute('INSERT INTO asistencia(id,pago,fecha,aprobado,minutos,esperados) VALUES(?,?,?,?,?,?)',
                           (approved_att, first, '2026-11-01', 1, 540, 540))
        other_att = uid()
        connection.execute('INSERT INTO asistencia(id,pago,fecha,aprobado,minutos,esperados) VALUES(?,?,?,?,?,?)',
                           (other_att, second, '2026-11-02', 1, 540, 540))
        deleted_att = uid()
        connection.execute('INSERT INTO asistencia(id,pago,fecha,aprobado,eliminado) VALUES(?,?,?,?,1)',
                           (deleted_att, first, '2026-11-03', 0))
        pending_doc = documento(connection, third, 'Demo pendiente.png', b'fictional document A')
        approved_doc = documento(connection, first, 'Demo revisado.png', b'fictional document B')
        connection.execute('UPDATE documentos SET confirmado=1 WHERE id=?', (approved_doc,))
        second_doc = documento(connection, second, 'Demo ERCON.png', b'fictional document C')
        shared_doc = documento(connection, None, 'Demo compartido.png', b'fictional document D', period)
        global_doc = documento(connection, None, 'Demo sin mes.png', b'fictional document E')
        removed_doc = documento(connection, first, 'Demo eliminado.png', b'fictional document F')
        connection.execute('UPDATE documentos SET eliminado=1 WHERE id=?', (removed_doc,))
        other = connection.execute("INSERT INTO periodos(anio,mes,cerrado) VALUES(2026,'Diciembre',1)").lastrowid
        documento(connection, None, 'Demo otro mes.png', b'fictional document G', other)
        connection.execute('INSERT OR IGNORE INTO anios VALUES(2027)')
        # A removed link and its children must not reappear in the dashboard.
        person = uid()
        removed = uid()
        connection.execute('INSERT INTO personal VALUES(?,?,?,?)', (person, '', 'Demo', 'Eliminado'))
        connection.execute('INSERT INTO pagos(id,periodo,persona,empresa,monto,estado,eliminado,vinculo) VALUES(?,?,?,?,?,?,1,?)',
                           (removed, period, person, 'GPI', '9999', 'Pendiente', removed))
        documento(connection, removed, 'Demo vínculo eliminado.png', b'fictional document H')
        connection.execute('INSERT INTO asistencia(id,pago,fecha,aprobado) VALUES(?,?,?,?)',
                           (uid(), removed, '2026-11-01', 0))
    return dict(period=period, first=first, second=second, third=third, other=other,
                pending_att=pending_att, incomplete=incomplete, approved_att=approved_att,
                pending_doc=pending_doc, second_doc=second_doc, shared_doc=shared_doc,
                global_doc=global_doc, removed=removed)


class TestMonthOverview(unittest.TestCase):
    def setUp(self):
        self.c = connect(':memory:')
        self.ids = demo_month(self.c)

    def tearDown(self):
        self.c.close()

    def summary(self, company='Todas'):
        return overview(self.c, self.ids['period'], company)

    def test_totals_blank_is_not_validated(self):
        data = self.summary()
        self.assertEqual(data.links, 3)
        self.assertEqual(data.total, Decimal('4309.26'))
        self.assertEqual(data.paid, Decimal('1800'))
        self.assertEqual(data.pending, Decimal('2509.26'))
        self.assertEqual(data.discounts, Decimal('9.26'))
        self.assertEqual(data.extras, Decimal('18.52'))
        self.assertEqual(data.missing, (self.ids['third'],))
        self.assertEqual(data.invalid, (self.ids['third'],))
        self.assertEqual(data.ready_to_pay, (self.ids['first'],))

    def test_company_scope(self):
        gpi, ercon = self.summary('GPI'), self.summary('ERCON')
        self.assertEqual((gpi.links, ercon.links), (2, 1))
        self.assertEqual(gpi.total + ercon.total, self.summary().total)
        self.assertEqual(gpi.attendance_count, 3)
        self.assertEqual(ercon.attendance_count, 1)
        self.assertEqual(len(ercon.invalid), 0)
        self.assertEqual(ercon.paid_count, 1)

    def test_attendance_incomplete_even_if_flagged(self):
        data = self.summary()
        self.assertEqual(data.attendance_count, 4)
        self.assertEqual(data.attendance_pending, (self.ids['pending_att'], self.ids['incomplete']))
        self.assertEqual(stages(data)[1], ('2 por revisar', 'warning'))

    def test_documents_scope_including_shared(self):
        data = self.summary('GPI')
        self.assertEqual(set(data.documents_pending), {self.ids['pending_doc'], self.ids['shared_doc'], self.ids['global_doc']})
        self.assertEqual(data.global_documents_pending, 1)
        self.assertEqual(set(self.summary('ERCON').documents_pending), {self.ids['second_doc'], self.ids['shared_doc'], self.ids['global_doc']})
        self.assertEqual(len(self.summary().documents_pending), 4)

    def test_paid_and_validated_historical_not_calculated(self):
        data = self.summary('ERCON')
        self.assertEqual(data.calculated, ())
        self.assertEqual(stages(data)[2], ('Importes confirmados', 'neutral'))
        self.assertEqual(stages(data)[3], ('Validados', 'success'))
        self.assertEqual(stages(data)[4], ('Marcados pagados', 'success'))

    def test_closed_empty_and_no_period(self):
        data = overview(self.c, self.ids['other'])
        self.assertTrue(data.closed)
        self.assertEqual(data.links, 0)
        self.assertEqual(stages(data)[1], ('Sin registros', 'neutral'))
        self.assertEqual(stages(data)[5], ('Cerrado', 'success'))
        missing = overview(self.c, None)
        self.assertIsNone(missing.period)
        self.assertEqual(stages(missing), [('Sin mes', 'neutral')] * 6)

    def test_recompute_after_confirmed_updates(self):
        with self.c:
            self.c.execute('UPDATE pagos SET monto=?,importe_validado=1 WHERE id=?', ('2200', self.ids['third']))
        self.assertEqual(self.summary().invalid, ())
        self.assertEqual(self.summary().total, Decimal('6509.26'))

    def test_read_only(self):
        before = tuple(self.c.iterdump())
        for company in ('Todas', 'GPI', 'ERCON', 'Otra'):
            stages(self.summary(company))
        self.assertEqual(tuple(self.c.iterdump()), before)

    def test_zero_amount_distinguished_from_missing(self):
        with self.c:
            self.c.execute('UPDATE pagos SET monto=?,importe_validado=1 WHERE id=?', ('0', self.ids['third']))
        self.assertEqual(self.summary().missing, ())
        self.assertIn(self.ids['third'], self.summary().ready_to_pay)


if __name__ == '__main__':
    unittest.main()
