"""Phase 5 preference and message safety tests (no GUI or real data)."""
import sqlite3
import unittest
from storage import connect, setval
from ui.experiencia import friendly_error, read_theme, first_use, HELP
from ui.navigation import MODULES

class ExperienceTests(unittest.TestCase):
    def setUp(self):
        self.connection = connect(':memory:')

    def tearDown(self):
        self.connection.close()

    def test_default_theme_and_no_write(self):
        before = tuple(self.connection.iterdump())
        self.assertEqual(read_theme(self.connection), 'light')
        self.assertTrue(first_use(self.connection))
        self.assertEqual(before, tuple(self.connection.iterdump()))

    def test_preference(self):
        setval(self.connection, 'ui_theme', 'dark')
        self.assertEqual(read_theme(self.connection), 'dark')
        setval(self.connection, 'ui_theme', 'invalid')
        self.assertEqual(read_theme(self.connection), 'light')

    def test_existing_period_no_welcome(self):
        self.connection.execute("INSERT INTO periodos(anio,mes) VALUES(2026,'Noviembre')")
        self.assertFalse(first_use(self.connection))

    def test_dismissal(self):
        setval(self.connection, 'ui_welcome_seen', '1')
        self.assertFalse(first_use(self.connection))

    def test_known_error(self):
        self.assertIn('Revisa y aprueba', friendly_error(ValueError('Hay asistencia pendiente de revisión')))
        self.assertIn('reábrelo', friendly_error(ValueError('Periodo no disponible o cerrado')))

    def test_unknown_error_does_not_disclose(self):
        for value in ('token secreto abc', 'SQL SELECT * FROM pagos', '/home/private/nomina.xlsx'):
            self.assertNotIn(value, friendly_error(RuntimeError(value)))

    def test_import_line_safe(self):
        text = friendly_error(ValueError('Personal, fila 4: dato privado abc'))
        self.assertIn('Personal, fila 4', text)
        self.assertNotIn('dato privado abc', text)

    def test_file_and_database(self):
        self.assertIn('permisos', friendly_error(PermissionError('private')))
        self.assertIn('ocupada', friendly_error(sqlite3.OperationalError('database is locked')))

    def test_help_all_modules(self):
        self.assertEqual(set(HELP), set(MODULES))
