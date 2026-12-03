"""Interface adapters and atomic batch approval, with synthetic data only."""
import unittest
from types import SimpleNamespace
from unittest.mock import Mock
from ui.formularios import fields_for, ADJUST_TYPES
from ui.liquidacion import rule_fields, preview_rows
from ui.asistencia_vista import approve_rows, attendance_tone
from ui.periodo_asistente import MODES
from storage import connect
from verify_ui_phase0 import seed
from storage import uid
import services as svc


class PhaseFour(unittest.TestCase):
    def setUp(self):
        self.c = connect(':memory:')
        self.period = seed(self.c, uid)
        self.pay = self.c.execute("SELECT id FROM pagos WHERE empresa='GPI' ORDER BY rowid LIMIT 1").fetchone()[0]
        self.app = SimpleNamespace(c=self.c, emp={'values': ('Todas', 'GPI', 'ERCON')})

    def tearDown(self):
        self.c.close()

    def test_fields_preserve_keys_and_values(self):
        fields = [('Empresa', 'GPI'), ('Régimen', 'RH'), ('Estado laboral', 'Activo'), ('Sueldo', '2500')]
        specs = fields_for(self.app, 'Nuevo vínculo', fields)
        self.assertEqual([(f.key, f.value) for f in specs], fields)
        self.assertEqual([f.kind for f in specs], ['choice', 'choice', 'choice', 'decimal'])
        self.assertNotIn('Todas', specs[0].choices)

    def test_existing_unknown_choices_preserved(self):
        spec = fields_for(self.app, 'Editar vínculo', [('regimen', 'Régimen especial')])[0]
        self.assertIn(spec.value, spec.choices)

    def test_attendance_fields(self):
        specs = fields_for(self.app, 'Jornada', [('Fecha', '2026-11-01'), ('Aprobar (si/no)', 'no'), ('Estado', 'Marcado')])
        self.assertEqual([f.kind for f in specs], ['date', 'boolean', 'choice'])
        self.assertIn('Permiso', specs[2].choices)
        self.assertEqual(specs[1].value, 'no')

    def test_adjustment_and_columns(self):
        spec = fields_for(self.app, 'Ajuste | Descuento fijo', [('Tipo', 'Horas extra')])[0]
        self.assertEqual(spec.choices, ADJUST_TYPES)
        self.assertEqual(fields_for(self.app, 'Columnas visibles (si/no)', [('Apellidos', 'si')])[0].kind, 'boolean')

    def test_rules_and_preview(self):
        rule = dict(dias='30', jornada='9', tarifa='', factor='1', trabajados='', asistencia='si')
        self.assertEqual({f.key: f.value for f in rule_fields(rule)}, rule)
        before = tuple(self.c.iterdump())
        detail = svc.preview(self.c, self.pay, rule)
        self.assertEqual(preview_rows(detail)[-1], ('Total a pagar', '2500.00'))
        self.assertEqual(tuple(self.c.iterdump()), before)

    def test_four_modes(self):
        self.assertEqual([m[0] for m in MODES], ['empty', 'import', 'all', 'active'])

    def record(self, day, marks, expected, status='Marcado'):
        with self.c:
            key = svc.save_att(self.c, self.pay, f'2026-11-{day:02}', marks, 0, expected, status, False)
        return self.c.execute('SELECT * FROM asistencia WHERE id=?', (key,)).fetchone()

    def test_batch_and_status(self):
        a = self.record(1, ['08:00', '17:00'], 540)
        b = self.record(2, [], 540, 'Inasistencia')
        self.assertEqual(attendance_tone(None), 'neutral')
        self.assertEqual(attendance_tone(a), 'warning')
        approve_rows(self.c, [a, b])
        rows = list(self.c.execute('SELECT * FROM asistencia ORDER BY fecha'))
        self.assertEqual([attendance_tone(r) for r in rows], ['success', 'danger'])
        self.assertEqual([r['minutos'] for r in rows], [540, 0])
        self.assertEqual(self.c.execute('SELECT importe_validado FROM pagos WHERE id=?', (self.pay,)).fetchone()[0], 0)

    def test_incomplete_batch_rolls_back(self):
        a = self.record(1, ['08:00', '17:00'], 540)
        b = self.record(2, ['08:00'], 540)
        before = tuple(self.c.iterdump())
        with self.assertRaises(ValueError):
            approve_rows(self.c, [a, b])
        self.assertEqual(tuple(self.c.iterdump()), before)

    def test_closed_period_blocks_batch(self):
        a = self.record(1, ['08:00', '17:00'], 540)
        with self.c:
            self.c.execute('UPDATE periodos SET cerrado=1 WHERE id=?', (self.period,))
        with self.assertRaises(ValueError):
            approve_rows(self.c, [a])
        self.assertFalse(self.c.execute('SELECT aprobado FROM asistencia').fetchone()[0])


if __name__ == '__main__':
    unittest.main()
