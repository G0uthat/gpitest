"""Exercise dashboard actions and layout using disposable synthetic data."""
import argparse
import json
import os
from pathlib import Path
import tempfile
import tkinter as tk
from tkinter import ttk, messagebox
from unittest.mock import patch

from test_ui_inicio import demo_month
from verify_ui_phase0 import MODULES, screenshot
from verify_ui_phase1 import settle, geometry, select_combo, check_layout, assert_active


def check_actions(app, ids):
    expected = {'pending0': ('Sueldos', ids['third']),
                'pending1': ('Asistencia', ids['pending_att']),
                'pending2': ('Lectura de documentos', None),
                'pending3': ('Sueldos', ids['first']),
                'stage2': ('Asistencia', ids['pending_att']),
                'stage3': ('Sueldos', ids['third']),
                'stage4': ('Sueldos', ids['third']),
                'stage5': ('Sueldos', ids['first'])}
    for action, (module, selected) in expected.items():
        app.show('Inicio')
        settle(app)
        pending_docs = app.month_data.documents_pending
        app.dashboard_actions[action].invoke()
        settle(app)
        assert app.module == module
        if selected is not None:
            assert app.tree.selection() == (selected,), (action, app.tree.selection())
        else:
            assert app.tree.selection()[0] in pending_docs
    with patch.object(app, 'import_file') as import_action:
        app.show('Inicio')
        settle(app)
        app.dashboard_actions['stage1'].invoke()
        import_action.assert_called_once()
    return len(expected) + 1


def closure_dialog(app):
    app.dashboard_actions['pending4'].invoke()
    settle(app)
    return next(w for w in app.winfo_children() if isinstance(w, tk.Toplevel) and w.title() == 'Revisión de cierre')


def dialog_action(app, dialog, text):
    return next(w for w in app.navigation.controls(dialog) if isinstance(w, ttk.Button) and w.cget('text') == text)


def check_close(app, ids):
    app.show('Inicio')
    select_combo(app, app.navigation.emp, 'GPI')
    win = closure_dialog(app)
    labels = [w.cget('text') for w in app.navigation.controls(win) if isinstance(w, ttk.Label)]
    assert '3 vínculos · 1 sin importe' in labels, labels
    assert any('todas las empresas' in label for label in labels)
    dialog_action(app, win, 'Volver').invoke()
    settle(app)
    win = closure_dialog(app)
    with patch.object(messagebox, 'askyesno', return_value=False) as confirm:
        dialog_action(app, win, 'Continuar al cierre').invoke()
        confirm.assert_called_once()
    assert app.c.execute('SELECT cerrado FROM periodos WHERE id=?', (ids['period'],)).fetchone()[0] == 0
    win = closure_dialog(app)
    with patch.object(messagebox, 'askyesno', return_value=True):
        dialog_action(app, win, 'Continuar al cierre').invoke()
    settle(app)
    assert app.month_data.closed
    assert app.navigation.badge.cget('text') == 'Cerrado'
    assert app.dashboard_actions['stage1'].instate(['disabled'])
    win = closure_dialog(app)
    assert not any(isinstance(w, ttk.Button) and w.cget('text') == 'Continuar al cierre' for w in app.navigation.controls(win))
    dialog_action(app, win, 'Volver').invoke()
    settle(app)
    assert app.c.execute('SELECT COUNT(*) FROM auditoria WHERE accion=?', ('Cambio de cierre',)).fetchone()[0] == 1
    return True


def layout_checks(app, destination):
    result = []
    for width, height in ((1280, 780), (900, 650), (850, 550)):
        geometry(app, width, height)
        for module in MODULES:
            app.navigation.buttons[module].invoke()
            settle(app)
            assert_active(app, module)
            check_layout(app)
        app.show('Inicio')
        settle(app)
        root = app.dashboard_root
        for control in app.dashboard_actions.values():
            assert control.winfo_rootx() >= root.winfo_rootx()
            assert control.winfo_rootx() + control.winfo_width() <= root.winfo_rootx() + root.winfo_width(), control.cget('text')
            app.dashboard_scroll.reveal(control)
            settle(app)
            canvas = app.dashboard_scroll.canvas
            assert control.winfo_rooty() >= canvas.winfo_rooty() - 1
            assert control.winfo_rooty() + control.winfo_height() <= canvas.winfo_rooty() + canvas.winfo_height() + 1, control.cget('text')
        app.dashboard_scroll.canvas.yview_moveto(0)
        settle(app)
        if width != 850:
            screenshot(app, destination / f'GPI_V5_Fase2_{width}.png')
            app.dashboard_scroll.reveal(app.dashboard_actions['pending4'])
            settle(app)
            screenshot(app, destination / f'GPI_V5_Fase2_{width}_pendientes.png')
        result.append({'width': width, 'height': height, 'modules': len(MODULES), 'all_dashboard_actions_reachable': True})
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--screenshots', required=True, type=Path)
    parser.add_argument('--report', required=True, type=Path)
    args = parser.parse_args()
    result = {'passed': False}
    with tempfile.TemporaryDirectory(prefix='gpi-phase2-') as directory:
        os.environ['GPI_DATA_DIR'] = directory
        import storage
        storage.ROOT = Path(directory)
        connection = storage.connect()
        ids = demo_month(connection)
        before = tuple(connection.iterdump())
        connection.close()
        from ui.application import OfficeApp
        app = OfficeApp()
        errors = []
        app.report_callback_exception = lambda *error: errors.append(error[0].__name__)
        try:
            settle(app)
            assert app.month_data.links == 3
            result['actions'] = check_actions(app, ids)
            app.show('Inicio')
            select_combo(app, app.navigation.emp, 'ERCON')
            assert app.month_data.links == 1 and app.month_data.invalid == ()
            select_combo(app, app.navigation.emp, 'Todas')
            select_combo(app, app.navigation.month, 'Diciembre')
            assert app.month_data.closed and app.month_data.links == 0
            assert app.dashboard_actions['stage1'].instate(['disabled'])
            select_combo(app, app.navigation.year, '2027')
            assert app.month_data.period is None
            assert app.dashboard_actions['stage2'].instate(['disabled'])
            with patch.object(app, 'new_period') as new:
                app.show('Inicio')
                app.dashboard_actions['stage1'].invoke()
                new.assert_called_once()
            app.navigation.select(2026, ids['period'])
            settle(app)
            result['company_period_refresh'] = True
            result['layouts'] = layout_checks(app, args.screenshots)
            assert tuple(app.c.iterdump()) == before, 'Dashboard navigation modified records'
            result['read_only_navigation'] = True
            geometry(app, 1280, 780)
            result['close_preview_and_confirmation'] = check_close(app, ids)
            assert not errors, errors
            result['callback_errors'] = errors
            result['passed'] = True
        finally:
            app.stop_poll()
            app.c.close()
            app.destroy()
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
