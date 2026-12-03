"""Unit tests for representation-only validation; no Tk display required."""
import unittest
from ui.kit import FieldSpec, validate_field, LIGHT, DARK


class TestFieldValidation(unittest.TestCase):
    def test_legacy_text_preserved(self):
        self.assertEqual(validate_field(FieldSpec('legacy'), '  texto  '), '')
        self.assertEqual(validate_field(FieldSpec('legacy'), ''), '')

    def test_required(self):
        field = FieldSpec('required', required=True)
        self.assertTrue(validate_field(field, ' '))
        self.assertEqual(validate_field(field, 'dato'), '')

    def test_date(self):
        field = FieldSpec('date', kind='date')
        self.assertEqual(validate_field(field, '2028-02-29'), '')
        self.assertTrue(validate_field(field, '2027-02-29'))
        self.assertTrue(validate_field(field, '29/02/2028'))
        self.assertTrue(validate_field(field, '20280229'))

    def test_choice(self):
        field = FieldSpec('company', kind='choice', choices=('GPI', 'ERCON'))
        self.assertEqual(validate_field(field, 'GPI'), '')
        self.assertTrue(validate_field(field, 'otro'))

    def test_boolean(self):
        field = FieldSpec('approved', kind='boolean')
        self.assertEqual(validate_field(field, 'si'), '')
        self.assertEqual(validate_field(field, 'no'), '')
        self.assertTrue(validate_field(field, 'tal vez'))

    def test_decimal(self):
        field = FieldSpec('amount', kind='decimal')
        self.assertEqual(validate_field(field, '9.26'), '')
        self.assertTrue(validate_field(field, 'NaN'))
        self.assertTrue(validate_field(field, 'Infinity'))
        self.assertTrue(validate_field(field, 'texto'))

    def test_integer(self):
        field = FieldSpec('count', kind='integer')
        self.assertEqual(validate_field(field, '30'), '')
        self.assertTrue(validate_field(field, '30.5'))

    def test_palettes(self):
        self.assertNotEqual(LIGHT.background, DARK.background)
        self.assertNotEqual(LIGHT.text, DARK.text)


if __name__ == '__main__':
    unittest.main()
