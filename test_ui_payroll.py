"""Phase 3 read-only presentation and eligibility regression tests."""
import unittest
from storage import connect
from test_ui_inicio import demo_month
from ui.sueldos_vista import payment_actions, payment_tone, display_money
from ui.papelera_datos import trash_entries
import services as svc


class TestPayrollView(unittest.TestCase):
    def setUp(self):
        self.c = connect(':memory:')
        self.ids = demo_month(self.c)

    def tearDown(self):
        self.c.close()

    def row(self, key):
        return self.c.execute('SELECT * FROM pagos WHERE id=?', (self.ids[key],)).fetchone()

    def actions(self, *keys, opened=True):
        return payment_actions([self.row(key) for key in keys], opened, self.ids['period'])

    def test_no_selection(self):
        self.assertFalse(any(self.actions().values()))

    def test_validated_unpaid(self):
        actions = self.actions('first')
        self.assertTrue(actions['Marcar pagado'])
        self.assertTrue(actions['Editar'])
        self.assertFalse(actions['Reabrir pago'])

    def test_paid(self):
        actions = self.actions('second')
        self.assertTrue(actions['Reabrir pago'])
        self.assertFalse(actions['Editar'])
        self.assertFalse(actions['Marcar pagado'])

    def test_missing_amount(self):
        actions = self.actions('third')
        self.assertFalse(actions['Validar histórico'])
        self.assertFalse(actions['Marcar pagado'])
        self.assertTrue(actions['Calcular'])
        self.assertEqual(payment_tone(self.row('third')), 'neutral')
        self.assertEqual(display_money(''), 'Sin dato')
        self.assertEqual(display_money('0'), 'S/ 0.00')

    def test_multiple_and_closed(self):
        actions = self.actions('first', 'third')
        self.assertFalse(actions['Editar'])
        self.assertFalse(actions['Marcar pagado'])
        self.assertTrue(actions['Papelera'])
        actions = self.actions('first', opened=False)
        self.assertTrue(actions['Ficha'])
        self.assertFalse(actions['Papelera'])
        self.assertFalse(actions['Calcular'])

    def test_read_only_trash_projection(self):
        before = tuple(self.c.iterdump())
        rows = trash_entries(self.c)
        self.assertEqual(before, tuple(self.c.iterdump()))
        self.assertEqual(len(rows), 3)
        item = next(r for r in rows if r.kind == 'Vínculo salarial')
        self.assertIn('Demo Eliminado', item.description)
        self.assertEqual(item.period, 'Noviembre 2026')
        self.assertEqual(item.deleted_at, 'No registrada')

    def test_trash_audit_date_and_restore(self):
        key = self.ids['first']
        svc.delete_item(self.c, 'pagos', key)
        item = next(r for r in trash_entries(self.c) if r.key == f'pagos:{key}')
        self.assertNotEqual(item.deleted_at, 'No registrada')
        self.assertIn('GPI', item.description)
        svc.delete_item(self.c, 'pagos', key, True)
        self.assertFalse(any(r.key == item.key for r in trash_entries(self.c)))


if __name__ == '__main__':
    unittest.main()
