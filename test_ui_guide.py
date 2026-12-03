"""Guide and hover content tests without starting a graphical session."""
import unittest
from ui.ayudas import BUTTONS, field_hint, normalize
from ui.guia import STEPS
from ui.kit import FieldSpec
from ui.navigation import MODULES


class GuideTests(unittest.TestCase):
    def test_all_modules_covered(self):
        self.assertEqual(set(step.module for step in STEPS), set(MODULES))
        self.assertTrue(all(step.title and step.body and step.action for step in STEPS))

    def test_normalization(self):
        self.assertEqual(normalize('  RÉGIMEN  '), 'regimen')
        self.assertIn('recibo', field_hint(FieldSpec('regimen')).lower())

    def test_specific_help_precedes_catalog(self):
        self.assertEqual(field_hint(FieldSpec('Sueldo', help='Ayuda específica')), 'Ayuda específica')

    def test_obvious_controls_are_silent(self):
        for key in ('Aceptar', 'Cancelar', 'Eliminar', 'Cerrar', 'Confirmar'):
            self.assertNotIn(normalize(key), BUTTONS)
        self.assertEqual(field_hint(FieldSpec('Nombres')), '')

    def test_financial_consequences_explained(self):
        self.assertIn('No transfiere dinero', BUTTONS['marcar pagado'])
        self.assertIn('No afectan el sueldo', BUTTONS['crear asistencia pendiente'])
        self.assertIn('no se borran', BUTTONS['columnas'])
