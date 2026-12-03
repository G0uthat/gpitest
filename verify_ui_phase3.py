"""Exercise the redesigned payroll and trash views with synthetic records only."""
import argparse
import csv
from types import SimpleNamespace
import json
import os
from pathlib import Path
import tempfile
from unittest.mock import patch
from tkinter import messagebox, filedialog

from test_ui_inicio import demo_month
from openpyxl import load_workbook
from verify_ui_phase0 import MODULES, screenshot
from verify_ui_phase1 import settle, geometry, check_layout, assert_active


def run(app, ids, screenshots):
    before = tuple(app.c.iterdump())
    results = {}
    for width, height in ((1280, 780), (900, 650)):
        geometry(app, width, height)
        for module in MODULES:
            app.show(module)
            settle(app)
            assert_active(app, module)
            check_layout(app)
        app.show('Sueldos')
        settle(app)
        view = app.payroll_view
        assert view.calc_button.instate(['disabled'])
        assert view.pay_button.instate(['disabled'])
        app.tree.selection_set(ids['first'])
        settle(app)
        assert not view.pay_button.instate(['disabled'])
        assert view.enabled['Editar']
        assert view.values['monto'].cget('text') == 'S/ 2,509.26'
        assert view.detail.winfo_ismapped()
        screenshot(app, screenshots / f'GPI_V5_Fase3_{width}.png')
        if width == 900:
            view.more_detail.invoke()
            settle(app)
            assert view.entry.winfo_ismapped()
            screenshot(app, screenshots / 'GPI_V5_Fase3_900_detalle.png')
            view.more_detail.invoke()
            settle(app)
            assert app.tree.winfo_ismapped()
        app.tree.selection_set(ids['second'])
        settle(app)
        assert view.enabled['Reabrir pago'] and not view.enabled['Editar']
        app.tree.selection_set(ids['third'])
        settle(app)
        assert view.pay_button.instate(['disabled'])
        assert view.valid_badge.cget('text') == 'Sin importe'
        original_cols = tuple(app.tree['columns'])
        view.column_vars['Sueldo'].set(True)
        view.apply_columns()
        assert 'Sueldo' in app.tree['displaycolumns']
        assert tuple(app.tree['columns']) == original_cols
        view.reset_columns()
        app.sort('A pagar')
        assert app.tree.heading('A pagar', 'text').endswith('↑')
        app.sort('A pagar')
        assert app.tree.heading('A pagar', 'text').endswith('↓')
        app.search.set('sin coincidencia demo')
        app.fill_pay()
        settle(app)
        assert view.empty_label.winfo_ismapped()
        assert view.pay_button.instate(['disabled'])
        app.search.set('')
        app.fill_pay()
        settle(app)
        app.show('Papelera')
        settle(app)
        assert len(app.tree.get_children()) == 3
        assert any('Demo Eliminado' in app.tree.item(key, 'values')[1] for key in app.tree.get_children())
        if width == 1280:
            screenshot(app, screenshots / 'GPI_V5_Fase3_papelera.png')
    # Check right-click selects the correct row, rather than operating on a stale selection.
    geometry(app, 1280, 780)
    app.show('Sueldos')
    settle(app)
    view = app.payroll_view
    app.tree.selection_set(ids['first'])
    settle(app)
    x, y, w, h = app.tree.bbox(ids['second'])
    event = SimpleNamespace(y=y + h // 2, x_root=app.tree.winfo_rootx() + x + 5,
                            y_root=app.tree.winfo_rooty() + y + h // 2)
    with patch.object(view.context, 'tk_popup') as popup:
        view.context_menu(event)
        popup.assert_called_once()
    settle(app)
    assert app.tree.selection() == (ids['second'],)
    assert not view.enabled['Editar'] and view.enabled['Reabrir pago']
    # Hidden display columns must not alter the original export schema or values.
    view.column_vars['Sueldo'].set(False)
    view.apply_columns()
    headers = list(app.tree['columns'])
    rows = [list(app.tree.item(key, 'values')) for key in app.tree.get_children()]
    with tempfile.TemporaryDirectory(prefix='gpi-phase3-export-') as folder:
        target = Path(folder) / 'demo.csv'
        with patch.object(filedialog, 'asksaveasfilename', return_value=str(target)), patch.object(messagebox, 'showinfo'):
            app.export()
        with target.open(encoding='utf-8-sig', newline='') as file:
            assert list(csv.reader(file)) == [headers] + rows
        target = Path(folder) / 'demo.xlsx'
        with patch.object(filedialog, 'asksaveasfilename', return_value=str(target)), patch.object(messagebox, 'showinfo'):
            app.export(True)
        workbook = load_workbook(target, read_only=True)
        try:
            sheet = workbook.active
            assert list(next(sheet.values)) == headers
            assert sheet.max_row == len(rows) + 1
        finally:
            workbook.close()
    results['context_menu_correct_selection'] = True
    results['export_original_columns'] = True
    assert tuple(app.c.iterdump()) == before, 'Navigation changed data'
    results['read_only_navigation'] = True
    results['module_openings'] = 22
    results['selection_columns_sort_empty'] = True
    geometry(app, 1280, 780)
    app.show('Sueldos')
    app.tree.selection_set(ids['first'])
    settle(app)
    view = app.payroll_view
    # Cancellation and validation keep all data unchanged.
    view.field.set('Sueldo')
    view.value.set('no es un sueldo')
    view.save.invoke()
    assert view.quick_error.cget('text')
    view.value.set('2600')
    with patch.object(messagebox, 'askyesno', return_value=False):
        view.save.invoke()
    assert tuple(app.c.iterdump()) == before
    with patch.object(messagebox, 'askyesno', return_value=True):
        view.save.invoke()
    settle(app)
    row = app.pay(ids['first'])
    assert row['sueldo'] == '2600' and row['monto'] == '2509.26' and not row['importe_validado']
    assert app.payroll_view.pay_button.instate(['disabled'])
    with patch.object(messagebox, 'askyesno', return_value=False):
        app.trash_pay()
    assert not app.pay(ids['first'])['eliminado']
    with patch.object(messagebox, 'askyesno', return_value=True):
        app.trash_pay()
    settle(app)
    assert app.pay(ids['first'])['eliminado']
    assert app.payroll_view.undo_button.winfo_ismapped()
    app.payroll_view.undo_button.invoke()
    settle(app)
    assert not app.pay(ids['first'])['eliminado']
    assert app.pay(ids['first'])['monto'] == '2509.26'
    # Historical validation and payment still follow the original handlers.
    app.tree.selection_set(ids['first'])
    settle(app)
    with patch.object(messagebox, 'askyesno', return_value=True):
        assert app.payroll_view.invoke('Validar histórico')
    settle(app)
    app.tree.selection_set(ids['first'])
    settle(app)
    assert app.pay(ids['first'])['importe_validado']
    with patch.object(messagebox, 'askyesno', return_value=True):
        app.payroll_view.pay_button.invoke()
    settle(app)
    assert app.pay(ids['first'])['estado'] == 'PAGADO'
    app.tree.selection_set(ids['first'])
    settle(app)
    with patch.object(messagebox, 'askyesno', return_value=True):
        assert app.payroll_view.invoke('Reabrir pago')
    assert app.pay(ids['first'])['estado'] == 'Pendiente'
    assert app.pay(ids['first'])['monto'] == '2509.26'
    results['existing_validation_mark_reopen'] = True
    results['quick_edit_cancel_validation_and_invalidation'] = True
    results['trash_cancel_delete_undo'] = True
    return results


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--screenshots', required=True, type=Path)
    parser.add_argument('--report', required=True, type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='gpi-phase3-') as directory:
        os.environ['GPI_DATA_DIR'] = directory
        import storage
        storage.ROOT = Path(directory)
        c = storage.connect()
        ids = demo_month(c)
        c.close()
        from ui.application import OfficeApp
        app = OfficeApp()
        errors = []
        app.report_callback_exception = lambda *error: errors.append(error[0].__name__)
        try:
            settle(app)
            results = run(app, ids, args.screenshots)
            assert not errors, errors
            results['callback_errors'] = errors
            results['passed'] = True
        finally:
            app.stop_poll()
            app.c.close()
            app.destroy()
    args.report.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(results, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
