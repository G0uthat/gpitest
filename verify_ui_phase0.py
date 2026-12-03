"""Phase 0 GUI smoke checks and optional native X11 screenshots.

Run with a normal X11 window manager and Xvfb, or with a desktop session.
This script creates a disposable synthetic database and never reads user data.
"""
import argparse
import json
import os
import platform
import re
import subprocess
import tempfile
import time
from pathlib import Path

MODULES = (
    'Inicio', 'Sueldos', 'Personal', 'Asistencia', 'Calendario de oficina',
    'Lectura de documentos', 'Descuentos y horas extras', 'Historial',
    'Reportes', 'Papelera', 'Configuración',
)


def wait_until(app, predicate, message, timeout=3):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        app.update()
        if predicate():
            app.update_idletasks()
            return
        time.sleep(0.02)
    raise AssertionError(message)


def seed(connection, uid):
    """Only fabricated administrative records for exercising UI and persistence."""
    rows = (
        ('Ejemplo A', 'GPI', 'Planilla', '2500', '9.26', '18.52', '2509.26', 'Pendiente'),
        ('Ejemplo B', 'ERCON', 'RH', '1800', '0', '0', '1800', 'PAGADO'),
        ('Ejemplo C', 'GPI', 'Planilla', '2200', '0', '0', '2200', 'Pendiente'),
    )
    with connection:
        period = connection.execute(
            "INSERT INTO periodos(anio,mes) VALUES(2026,'Noviembre')"
        ).lastrowid
        for name, company, regime, base, discount, extra, payment, status in rows:
            person, pay = uid(), uid()
            connection.execute(
                'INSERT INTO personal(id,dni,apellidos,nombres) VALUES(?,?,?,?)',
                (person, '', 'Demo', name),
            )
            connection.execute(
                'INSERT INTO pagos(id,periodo,persona,empresa,regimen,proyecto,cargo,'
                'sueldo,descuento,extra,monto,estado,datos,regla,vinculo,importe_validado) '
                'VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                (pay, period, person, company, regime, 'Oficina', 'Asistente', base,
                 discount, extra, payment, status, '{}', '', pay, 1),
            )
    return period


def screenshot(app, destination):
    from PIL import ImageGrab
    destination.parent.mkdir(parents=True, exist_ok=True)
    if app.tk.call('tk', 'windowingsystem') == 'x11':
        # Capture the real WM frame, not a mock titlebar. xwininfo is an optional
        # Linux test-only utility, not a dependency of the Windows application.
        frame = app.tk.call('wm', 'frame', app._w)
        info = subprocess.check_output(['xwininfo', '-id', str(frame)], text=True)

        def number(label):
            return int(re.search(r'^\s*' + label + r':\s*(-?\d+)', info, re.M).group(1))

        x, y = number('Absolute upper-left X'), number('Absolute upper-left Y')
        width, height = number('Width'), number('Height')
        assert width >= app.winfo_width() and height >= app.winfo_height()
        bounds = (x, y, x + width, y + height)
    else:
        x, y = app.winfo_rootx(), app.winfo_rooty()
        bounds = (x, y, x + app.winfo_width(), y + app.winfo_height())
    ImageGrab.grab(bbox=bounds).save(destination)


def test_kit(app, output):
    import tkinter as tk
    from tkinter import ttk
    from ui.kit import FieldSpec, FormDialog, DatePicker, Toast, empty_state, configure, DARK

    fields = (
        FieldSpec('reference', 'DEMO', 'Referencia', required=True),
        FieldSpec('company', 'GPI', 'Empresa', 'choice', ('GPI', 'ERCON'), True),
        FieldSpec('date', '2026-11-01', 'Fecha', 'date', required=True),
        FieldSpec('approval', 'no', 'Aprobado', 'boolean'),
        FieldSpec('amount', 'invalid', 'Importe', 'decimal', required=True,
                  help='Ejemplo ficticio. No modifica pagos.'),
    )
    dialog = FormDialog(app, 'Kit visual · Demostración', fields)
    dialog.save()
    assert dialog.result is None and dialog.errors['amount'].winfo_manager() == 'pack'
    dialog.values['amount'].set('9.26')
    assert not dialog.errors['amount'].winfo_manager()
    dialog.values['company'].set('ERCON')
    dialog.values['approval'].set('si')

    def descend(widget):
        for child in widget.winfo_children():
            yield child
            yield from descend(child)

    picker = next(child for child in descend(dialog.window) if isinstance(child, DatePicker))
    picker.open()
    assert picker.grab_current() == picker.popup
    picker.navigate(1)
    picker.choose('2026-12-03')
    assert dialog.window.grab_current() == dialog.window
    app.update()
    if output:
        screenshot(dialog.window, output / 'kit_formulario.png')
    dialog.save()
    assert dialog.run() == {'reference': 'DEMO', 'company': 'ERCON', 'date': '2026-12-03',
                            'approval': 'si', 'amount': '9.26'}
    legacy = FormDialog(app, 'Formulario anterior', (FieldSpec('original', '  texto  '),))
    legacy.save()
    assert legacy.run() == {'original': '  texto  '}
    cancelled = FormDialog(app, 'Cancelar', (FieldSpec('value', 'a'),))
    cancelled.window.destroy()
    assert cancelled.run() is None
    toast = Toast(app.body)
    toast.show('Prueba de aviso', duration=10000)
    app.update()
    assert toast.label.winfo_ismapped()
    toast.dismiss()
    assert toast.label is None
    called = []
    view = empty_state(app.body, 'Sin datos', 'Estado vacío de prueba.',
                       lambda: called.append(True), 'Continuar')
    action = next(child for child in view.winfo_children() if isinstance(child, ttk.Button))
    action.invoke()
    assert called == [True]
    view.destroy()
    configure(app.style, 'dark')
    assert app.style.lookup('TLabel', 'background') == DARK.background
    configure(app.style, 'light')
    return {'typed_form': True, 'inline_validation': True, 'date_picker': True,
            'modal_grab_restored': True, 'legacy_values_preserved': True,
            'cancel': True, 'toast': True, 'empty_state': True, 'dark_ttk_tokens': True}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--screenshots', type=Path)
    parser.add_argument('--report', required=True, type=Path)
    args = parser.parse_args()
    result = {'platform': platform.system(), 'passed': False}
    with tempfile.TemporaryDirectory(prefix='gpi-phase0-') as directory:
        os.environ['GPI_DATA_DIR'] = directory
        import storage
        storage.ROOT = Path(directory)
        initial = storage.connect()
        period = seed(initial, storage.uid)
        before = tuple(initial.iterdump())
        initial.close()
        from ui.application import OfficeApp
        app = OfficeApp()
        errors = []
        app.report_callback_exception = lambda *error: errors.append(error[0].__name__)
        try:
            app.pid = period
            app.refresh_periods()
            app.refresh_companies()
            assert not app.overrideredirect()
            app.update()
            app.focus_force()
            app.event_generate('<F11>')
            wait_until(app, lambda: app.chrome.maximized, 'F11 no maximizó')
            app.event_generate('<F11>')
            wait_until(app, lambda: not app.chrome.maximized, 'F11 no restauró')
            result['native_f11'] = True
            result['kit'] = test_kit(app, args.screenshots)
            sizes = []
            for width, height in ((1280, 780), (900, 650)):
                app.geometry(f'{width}x{height}+30+40')
                wait_until(app, lambda: (app.winfo_width(), app.winfo_height()) == (width, height),
                           'No se alcanzó la geometría solicitada')
                for module in MODULES:
                    app.show(module)
                    app.update_idletasks()
                    app.update()
                    assert app.module == module, (module, app.module)
                app.show('Sueldos')
                app.update_idletasks()
                app.update()
                filters = app.payroll_filters
                for child in app.bar._flow.buttons + filters.buttons:
                    assert child.winfo_ismapped()
                    assert child.winfo_x() + child.winfo_width() <= child.master.winfo_width()
                # Give the window manager time to paint decorations, then capture actual pixels.
                for _ in range(5):
                    app.update()
                    time.sleep(0.03)
                if args.screenshots:
                    screenshot(app, args.screenshots / f'GPI_V5_Fase0_{width}.png')
                sizes.append({'client_width': width, 'client_height': height,
                              'modules': len(MODULES), 'actions_and_filters_visible': True})
            result['resolutions'] = sizes
            assert tuple(app.c.iterdump()) == before, 'Se alteraron datos al abrir/navegar'
            assert not errors, errors
            result['existing_database_unchanged'] = True
            result['callback_errors'] = errors
            result['passed'] = True
        finally:
            app.stop_poll()
            app.c.close()
            app.destroy()
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result['passed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
