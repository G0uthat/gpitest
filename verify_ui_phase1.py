"""Phase 1 acceptance checks in a disposable, synthetic SQLite database.

Linux screenshots require Xvfb, a window manager and xwininfo. No additional
runtime dependency is needed. No personal information is recorded in the report.
"""
import argparse
import json
import os
import platform
import tempfile
import time
import tkinter as tk
from tkinter import ttk, messagebox, simpledialog
from pathlib import Path
from unittest.mock import patch

from verify_ui_phase0 import seed, screenshot, wait_until
from ui.navigation import MODULES


def settle(app):
    for _ in range(5):
        app.update_idletasks()
        app.update()
        time.sleep(0.03)


def geometry(app, width, height):
    app.geometry(f'{width}x{height}+30+40')
    wait_until(app, lambda: (app.winfo_width(), app.winfo_height()) == (width, height),
               'No se alcanzó la geometría solicitada')
    settle(app)


def key(app, sequence, target=None):
    target = target or app
    settle(app)
    target.focus_force()
    wait_until(app, lambda: app.focus_get() == target, 'No se obtuvo el foco de teclado')
    target.event_generate(sequence)
    app.update()
    app.update_idletasks()


def assert_context(app, pid, year, month, state):
    nav = app.navigation
    assert app.pid == pid
    assert nav.year.get() == str(year)
    assert nav.month.get() == month
    assert nav.badge.cget('text') == state
    assert nav.period.get().startswith(f'{year} / {month}')


def select_combo(app, widget, value):
    widget.set(value)
    widget.event_generate('<<ComboboxSelected>>')
    settle(app)


def assert_active(app, name):
    nav = app.navigation
    assert app.module == name
    # Leave hover to inspect persistent selected state, not pointer state.
    for module in MODULES:
        nav.paint_button(module)
    assert nav.buttons[name].cget('bg') == app.palette.selected
    assert all(button.cget('bg') == app.palette.background for module, button in nav.buttons.items()
               if module != name)


def check_layout(app):
    nav = app.navigation
    for button in nav.buttons.values():
        assert button.winfo_ismapped(), 'Módulo no visible'
        assert button.winfo_y() + button.winfo_height() <= nav.side.winfo_height(), 'Módulo cortado'
    for control in nav.context.buttons:
        assert control.winfo_ismapped()
        assert control.winfo_x() + control.winfo_width() <= nav.context.winfo_width(), 'Encabezado cortado'
        assert control.winfo_y() + control.winfo_height() <= nav.context.winfo_height(), 'Encabezado cortado'
    if app.module == 'Sueldos':
        for control in app.bar._flow.buttons + app.payroll_filters.buttons:
            assert control.winfo_ismapped()
            assert control.winfo_x() + control.winfo_width() <= control.master.winfo_width()


def check_periods(app, first, closed):
    nav = app.navigation
    assert_context(app, first, 2026, 'Noviembre', 'Abierto')
    select_combo(app, nav.month, 'Diciembre')
    assert_context(app, closed, 2026, 'Diciembre', 'Cerrado')
    select_combo(app, nav.year, '2027')
    assert_context(app, None, 2027, 'Sin mes', 'Sin mes')
    assert tuple(nav.month['values']) == ('Sin mes',)
    # The year submenus contain a year selection and its own months only.
    year_menu = nav.year_menus[list(nav.year['values']).index('2026')]
    labels = [year_menu.entrycget(i, 'label') for i in range(year_menu.index('end') + 1)]
    assert labels == ['Seleccionar año', 'Noviembre', 'Diciembre · Cerrado'], labels
    year_menu.invoke(1)
    settle(app)
    assert_context(app, first, 2026, 'Noviembre', 'Abierto')
    app.show('Sueldos')
    settle(app)
    assert len(app.tree.get_children()) == 3
    select_combo(app, nav.emp, 'ERCON')
    assert len(app.tree.get_children()) == 1
    assert app.tree.set(app.tree.get_children()[0], 'Empresa') == 'ERCON'
    select_combo(app, nav.emp, 'GPI')
    assert len(app.tree.get_children()) == 2
    select_combo(app, nav.emp, 'Todas')
    assert len(app.tree.get_children()) == 3
    return {'month_navigation': True, 'empty_year': True, 'closed_badge': True,
            'hierarchical_menu': True, 'company_filter': True}


def check_keyboard(app):
    nav = app.navigation
    for i, module in enumerate(MODULES[:9], 1):
        key(app, f'<Control-Key-{i}>')
        assert_active(app, module)
    app.show('Sueldos')
    settle(app)
    key(app, '<Control-Key-f>', app.tree)
    entry = app.focus_get()
    assert isinstance(entry, ttk.Entry)
    assert str(entry.cget('textvariable')) == str(app.search)
    # Tab must proceed to another visible control, not an unmapped period widget.
    next_widget = entry.tk_focusNext()
    assert next_widget.winfo_ismapped() and next_widget != nav.period
    # Route actual shortcut events through existing commands, without creating data.
    calls = []
    with patch.object(app, 'add_record', lambda: calls.append('new')):
        app.show('Sueldos')
        settle(app)
        key(app, '<Control-Key-n>', app.tree)
    assert calls == ['new'], calls
    app.show('Sueldos')
    settle(app)
    row = app.tree.get_children()[0]
    app.tree.selection_set(row)
    app.tree.focus(row)
    # Enter opens the same permanent record as the original double-click action.
    with patch.object(app, 'person_detail', lambda: calls.append('open')):
        key(app, '<Return>', app.tree)
    assert calls == ['new', 'open'], calls
    # Delete must use the existing trash confirmation, not a new deletion path.
    with patch.object(messagebox, 'askyesno', return_value=False) as confirm:
        key(app, '<Delete>', app.tree)
        assert confirm.call_count == 1
    assert not app.c.execute('SELECT eliminado FROM pagos WHERE id=?', (row,)).fetchone()[0]
    app.tree.selection_remove(*app.tree.selection())
    key(app, '<Delete>', app.tree)
    assert nav.status.cget('text') == 'Selecciona una fila primero.'
    # Delete within a search field never invokes the payroll trash action.
    with patch.object(messagebox, 'askyesno', return_value=False) as confirm:
        key(app, '<Control-Key-f>', app.tree)
        key(app, '<Delete>', app.focus_get())
        assert not confirm.called
    # A modal does not let global shortcuts change its underlying period/module.
    dialog = tk.Toplevel(app)
    dialog.title('Diálogo de prueba')
    field = ttk.Entry(dialog)
    field.pack()
    dialog.wait_visibility()
    dialog.grab_set()
    key(app, '<Control-Key-1>', field)
    assert app.module == 'Sueldos'
    key(app, '<Escape>', field)
    assert not dialog.winfo_exists()
    # Nonmodal detail windows close using their existing window-close path.
    dialog = tk.Toplevel(app)
    field = ttk.Entry(dialog)
    field.pack()
    dialog.wait_visibility()
    dialog.protocol('WM_DELETE_WINDOW', lambda: (calls.append('close'), dialog.destroy()))
    key(app, '<Escape>', field)
    assert calls[-1] == 'close' and not dialog.winfo_exists()
    # F11 retains native maximization/restoration.
    key(app, '<F11>')
    wait_until(app, lambda: app.chrome.maximized, 'F11 no maximizó')
    key(app, '<F11>')
    wait_until(app, lambda: not app.chrome.maximized, 'F11 no restauró')
    return {'ctrl_1_to_9': 9, 'ctrl_f': True, 'ctrl_n': True, 'enter': True,
            'delete_confirmation': True, 'delete_in_entry_safe': True, 'tab_visible': True,
            'escape_modal': True, 'escape_nonmodal': True, 'modal_isolation': True, 'f11': True}


def check_create_period(app):
    nav = app.navigation
    with patch.object(simpledialog, 'askinteger', return_value=2029):
        nav.period_menu.invoke(0)
    settle(app)
    assert_context(app, None, 2029, 'Sin mes', 'Sin mes')
    assert app.c.execute('SELECT 1 FROM anios WHERE anio=2029').fetchone()
    # Exercise the original new-month form, now opened by the header action.
    nav.new_button.invoke()
    app.update()
    dialog = next(w for w in app.winfo_children() if isinstance(w, tk.Toplevel) and w.winfo_exists())
    controls = list(nav.controls(dialog))
    combo = next(w for w in controls if isinstance(w, ttk.Combobox))
    combo.set('Enero')
    next(w for w in controls if isinstance(w, ttk.Button) and w.cget('text') == 'Crear mes').invoke()
    settle(app)
    row = app.c.execute("SELECT id FROM periodos WHERE anio=2029 AND mes='Enero'").fetchone()
    assert row is not None
    assert_context(app, row['id'], 2029, 'Enero', 'Abierto')
    return {'year_created': True, 'month_created_from_header': True}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--screenshots', required=True, type=Path)
    parser.add_argument('--report', required=True, type=Path)
    args = parser.parse_args()
    report = {'platform': platform.system(), 'passed': False}
    with tempfile.TemporaryDirectory(prefix='gpi-phase1-') as directory:
        os.environ['GPI_DATA_DIR'] = directory
        import storage
        storage.ROOT = Path(directory)
        connection = storage.connect()
        first = seed(connection, storage.uid)
        with connection:
            closed = connection.execute("INSERT INTO periodos(anio,mes,cerrado) VALUES(2026,'Diciembre',1)").lastrowid
            connection.execute('INSERT OR IGNORE INTO anios VALUES(2027)')
        before = tuple(connection.iterdump())
        connection.close()
        from ui.application import OfficeApp
        app = OfficeApp()
        errors = []
        app.report_callback_exception = lambda *error: errors.append(error[0].__name__)
        try:
            settle(app)
            assert not app.overrideredirect()
            report['period_context'] = check_periods(app, first, closed)
            report['keyboard'] = check_keyboard(app)
            layouts = []
            for width, height in ((1280, 780), (900, 650)):
                geometry(app, width, height)
                for module in MODULES:
                    app.navigation.buttons[module].invoke()
                    settle(app)
                    assert_active(app, module)
                    check_layout(app)
                app.show('Sueldos')
                settle(app)
                check_layout(app)
                screenshot(app, args.screenshots / f'GPI_V5_Fase1_{width}.png')
                old_width = app.navigation.side.winfo_width()
                app.navigation.toggle.invoke()
                settle(app)
                assert app.navigation.collapsed
                assert app.navigation.side.winfo_width() < old_width
                check_layout(app)
                screenshot(app, args.screenshots / f'GPI_V5_Fase1_{width}_contraido.png')
                app.navigation.toggle.invoke()
                settle(app)
                assert not app.navigation.collapsed
                layouts.append({'width': width, 'height': height, 'modules': len(MODULES),
                                'active_state': True, 'header_visible': True, 'collapse': True})
            geometry(app, 850, 550)
            check_layout(app)
            report['minimum_geometry'] = '850x550'
            report['resolutions'] = layouts
            assert tuple(app.c.iterdump()) == before, 'La navegación alteró la base de datos'
            report['database_unchanged_on_navigation'] = True
            report['period_creation'] = check_create_period(app)
            assert not errors, errors
            report['callback_errors'] = errors
            report['passed'] = True
        finally:
            app.stop_poll()
            app.c.close()
            app.destroy()
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
