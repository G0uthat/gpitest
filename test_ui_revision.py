"""Payroll review tests with fabricated data only."""
import json
import unittest
from storage import connect, uid
from test_ui_inicio import demo_month
from ui.revision_datos import review_data, next_pending
from ui.sueldos_vista import payment_actions


class TestReview(unittest.TestCase):
    def setUp(self):
        self.c = connect(':memory:')
        self.ids = demo_month(self.c)
        self.first, self.second, self.third = (self.ids[k] for k in ('first','second','third'))
        self.period = self.ids['period']

    def tearDown(self):
        self.c.close()

    def test_read_only_and_no_cross_link(self):
        with self.c:
            person = self.c.execute('SELECT persona FROM pagos WHERE id=?', (self.first,)).fetchone()[0]
            self.c.execute('UPDATE pagos SET persona=? WHERE id=?', (person, self.third))
            self.c.execute('INSERT INTO justificaciones(id,pago,fecha,tipo,motivo,estado) VALUES(?,?,?,?,?,?)',
                           (uid(),self.first,'2026-11-01','Permiso','Demo','Aprobado'))
        before = tuple(self.c.iterdump())
        d = review_data(self.c,self.first)
        self.assertEqual(len(d['attendance']), 1)
        self.assertEqual(len(d['justifications']), 1)
        self.assertEqual(len(d['documents']), 1)
        self.assertEqual(d['unassigned'],1)
        self.assertEqual(len(review_data(self.c,self.third)['attendance']),2)
        self.assertEqual(len(review_data(self.c,self.third)['justifications']),0)
        self.assertEqual(before,tuple(self.c.iterdump()))

    def test_historical_snapshot_and_current_amount(self):
        original = [None]*19
        original[9:13] = ['2500','9.26','18.52','2509.26']
        with self.c:
            self.c.execute('UPDATE pagos SET datos=?,monto=? WHERE id=?', (json.dumps({'original':original,'formulas':{'M':'=2500'}}),'2600',self.first))
        d = review_data(self.c,self.first)
        self.assertEqual(d['historical']['monto'],'2509.26')
        self.assertEqual(d['monto'],'2600')
        self.assertFalse(d['calculated'])

    def test_approved_differences_only(self):
        with self.c:
            self.c.execute('UPDATE asistencia SET minutos=480 WHERE id=?',(self.ids['approved_att'],))
        self.assertEqual(review_data(self.c,self.first)['missing_minutes'],60)
        d = review_data(self.c,self.third)
        self.assertEqual(d['pending_attendance'],2)
        self.assertEqual((d['missing_minutes'],d['extra_minutes']),(0,0))

    def test_next_pending_scope(self):
        with self.c:
            self.c.execute('UPDATE pagos SET importe_validado=0 WHERE id=?',(self.first,))
        self.assertEqual(next_pending(self.c,[self.first,self.second,self.third],self.first,self.period),self.third)
        self.assertEqual(next_pending(self.c,[self.first,self.third],self.third,self.period),self.first)
        self.assertIsNone(next_pending(self.c,[self.first,self.second],self.first,self.period))
        self.assertIsNone(next_pending(self.c,[self.first,self.third],self.first,self.ids['other']))

    def test_deleted_and_closed(self):
        self.assertIsNone(review_data(self.c,self.ids['removed']))
        with self.c:
            self.c.execute('UPDATE periodos SET cerrado=1 WHERE id=?',(self.period,))
        self.assertIsNone(next_pending(self.c,[self.first,self.third],self.first,self.period))
        d = review_data(self.c,self.first)
        self.assertTrue(payment_actions([d],False,self.period)['Revisar'])
        self.assertFalse(payment_actions([d],False,self.period)['Validar histórico'])

    def test_missing_not_zero(self):
        d = review_data(self.c,self.third)
        self.assertEqual(d['monto'],'')
        self.assertFalse(payment_actions([d],True,self.period)['Validar histórico'])


if __name__ == '__main__':
    unittest.main()
