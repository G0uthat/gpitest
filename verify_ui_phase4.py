"""End-to-end UI checks on disposable demo records. No real data in screenshots."""
import argparse
import io
import json
import os
from pathlib import Path
import tempfile
import tkinter as tk
from tkinter import ttk, filedialog, messagebox
from unittest.mock import patch

import services as svc
from storage import uid, documento
from test_ui_inicio import demo_month
from ui.kit import FormDialog, DatePicker
from verify_ui_phase0 import MODULES, screenshot, wait_until
from verify_ui_phase1 import geometry, settle, check_layout, assert_active
from verification import fict_image


def controls(app, window):
    return list(app.navigation.controls(window))


def click(app, window, name):
    widget = next(w for w in controls(app, window) if isinstance(w, ttk.Button) and w.cget('text') == name)
    assert not widget.instate(['disabled']), name
    widget.invoke()
    return widget


def dialog(app, prefix):
    return next(w for w in app.winfo_children() if isinstance(w, tk.Toplevel) and w.winfo_exists() and w.title().startswith(prefix))


def screenshot_dialog(app, win, path):
    settle(app)
    screenshot(win, path)


def edit_with_values(app, action, values, output=None, cancel=False):
    original = FormDialog.run
    def run(form):
        settle(app)
        if output:
            screenshot_dialog(app, form.window, output)
        if cancel:
            form.window.destroy()
        else:
            for key, value in values.items():
                form.values[key].set(value)
            click(app, form.window, 'Confirmar')
        return original(form)
    with patch.object(FormDialog, 'run', run):
        action()
    settle(app)


def create_period(app, month, mode, source=None, path=None, capture=None):
    app.new_period()
    settle(app)
    win = dialog(app, 'Nuevo mes')
    combos = [w for w in controls(app, win) if isinstance(w, ttk.Combobox)]
    combos[0].set(month)
    options = {'empty': 'Mes vacío', 'import': 'Importar Excel', 'all': 'Copiar estructura', 'active': 'Copiar solo activos'}
    radio = next(w for w in controls(app, win) if isinstance(w, ttk.Radiobutton) and w.cget('text') == options[mode])
    radio.invoke()
    if source:
        combos[1].set(source)
    if capture:
        screenshot_dialog(app, win, capture)
    with patch.object(filedialog, 'askopenfilename', return_value=str(path) if path else ''), patch.object(messagebox, 'askyesno', return_value=True), patch.object(messagebox, 'showinfo'):
        click(app, win, 'Crear mes')
    settle(app)
    return app.pid


def run(app, ids, output, temp):
    # Isolate the navigation checks: merely opening the calendar and forms is read-only.
    with app.c:
        svc.save_att(app.c, ids['first'], '2026-11-05', ['08:00', '17:00'], 0, 540, 'Marcado', False)
        svc.save_att(app.c, ids['first'], '2026-11-06', ['08:00', '16:00'], 0, 540, 'Marcado', False)
    before = tuple(app.c.iterdump())
    for width, height in ((1280, 780), (900, 650)):
        geometry(app, width, height)
        for name in MODULES:
            app.show(name)
            settle(app)
            assert_active(app, name)
            check_layout(app)
        app.show('Asistencia')
        settle(app)
        view = app.attendance_view
        view.combo.current(next(i for i,r in enumerate(view.links) if r['id'] == ids['first']))
        view.change_worker()
        settle(app)
        assert view.notebook.select() == str(view.calendar)
        assert len(view.day_buttons) == 30
        assert all(w.winfo_ismapped() and w.winfo_height() >= 25 for w in view.day_buttons.values())
        assert view.batch_button.winfo_ismapped()
        assert view.batch_button.winfo_height() >= view.batch_button.winfo_reqheight()
        assert view.batch_button.winfo_rooty()+view.batch_button.winfo_height() <= view.calendar.winfo_rooty()+view.calendar.winfo_height()
        assert all(w.winfo_y()+w.winfo_height() <= view.board.winfo_height() for w in view.day_buttons.values())
        screenshot(app, output / f'GPI_V5_Fase4_Asistencia_{width}.png')
        edit_with_values(app, lambda: view.day_buttons['2026-11-07'].invoke(), {}, output / f'GPI_V5_Fase4_Jornada_{width}.png', cancel=True)
    assert tuple(app.c.iterdump()) == before
    # Calendar click edits the exact day, using the original service.
    app.show('Asistencia')
    settle(app)
    view = app.attendance_view
    view.combo.current(next(i for i,r in enumerate(view.links) if r['id'] == ids['first']))
    view.change_worker()
    values = {'Marcaciones HH:MM separadas por espacio':'08:00 17:00', 'Minutos esperados':'540', 'Aprobar (si/no)':'si'}
    edit_with_values(app, lambda: view.day_buttons['2026-11-07'].invoke(), values)
    saved = app.c.execute("SELECT * FROM asistencia WHERE pago=? AND fecha='2026-11-07'", (ids['first'],)).fetchone()
    assert saved['aprobado'] and saved['minutos'] == 540
    # Batch dialog: approve exactly two selected rows and preserve effective minutes.
    view = app.attendance_view
    view.batch()
    settle(app)
    win = dialog(app, 'Aprobar jornadas')
    tree = next(w for w in controls(app, win) if isinstance(w, ttk.Treeview))
    tree.selection_set(tree.get_children())
    assert len(tree.selection()) == 2
    with patch.object(messagebox, 'askyesno', return_value=True):
        click(app, win, 'Aprobar selección')
    settle(app)
    assert app.c.execute('SELECT COUNT(*) FROM asistencia WHERE pago=? AND aprobado=1 AND eliminado=0', (ids['first'],)).fetchone()[0] == 4
    # Quick adjustment template, leaving calculation to svc.adjustment.
    app.show('Descuentos y horas extras')
    with patch.object(app, 'choose_pay', return_value=ids['first']):
        edit_with_values(app, lambda: app.add_adjustment(('Horas extra','Hora extra')), {'Cantidad':'2'}, output / 'GPI_V5_Fase4_Ajuste.png')
    assert app.c.execute("SELECT COUNT(*) FROM ajustes WHERE pago=? AND tipo='Horas extra' AND cantidad='2'", (ids['first'],)).fetchone()[0] == 1
    # Real salary wizard and preview: preview cancellation changes no data, apply via existing engine.
    app.show('Sueldos')
    settle(app)
    app.tree.selection_set(ids['first'])
    rule = dict(dias='30', jornada='9', tarifa='', factor='1', trabajados='', asistencia='si')
    expected = svc.preview(app.c, ids['first'], rule)['resultado']['pago']
    original = FormDialog.run
    def wizard(confirm, capture):
        def run_form(form):
            for key, value in rule.items():
                form.values[key].set(value)
            screenshot_dialog(app, form.window, output / 'GPI_V5_Fase4_Regla.png')
            click(app, form.window, 'Confirmar')
            def accept():
                win = dialog(app, 'Paso 2 de 2')
                if capture:
                    screenshot_dialog(app, win, output / 'GPI_V5_Fase4_Liquidacion.png')
                click(app, win, 'Aplicar y guardar' if confirm else 'Volver sin guardar')
            app.after(200, accept)
            return original(form)
        with patch.object(FormDialog, 'run', run_form):
            app.calc()
        settle(app)
    before = tuple(app.c.iterdump())
    wizard(False, False)
    assert tuple(app.c.iterdump()) == before
    wizard(True, True)
    assert app.pay(ids['first'])['monto'] == expected and app.pay(ids['first'])['importe_validado']
    # Four month creation paths. No amounts/attendance copied.
    with app.c:
        app.c.execute("UPDATE pagos SET estado_laboral='Inactivo' WHERE id=?", (ids['third'],))
    app.year = 2027
    app.pid = None
    app.refresh_periods()
    app.show('Inicio')
    empty = create_period(app, 'Enero', 'empty', capture=output / 'GPI_V5_Fase4_Periodo.png')
    assert app.c.execute('SELECT COUNT(*) FROM pagos WHERE periodo=?', (empty,)).fetchone()[0] == 0
    all_month = create_period(app, 'Febrero', 'all', '2026 / Noviembre')
    active_month = create_period(app, 'Marzo', 'active', '2026 / Noviembre')
    assert app.c.execute('SELECT COUNT(*) FROM pagos WHERE periodo=?', (all_month,)).fetchone()[0] == 3
    assert app.c.execute('SELECT COUNT(*) FROM pagos WHERE periodo=?', (active_month,)).fetchone()[0] == 2
    assert not app.c.execute("SELECT 1 FROM pagos WHERE periodo IN (?,?) AND (monto<>'' OR descuento<>'0' OR extra<>'0' OR estado<>'Pendiente')", (all_month, active_month)).fetchone()
    # Create a minimal valid fictional workbook using the existing interchange schema.
    from openpyxl import Workbook
    from template_io import SCHEMA
    book = Workbook()
    book.remove(book.active)
    for key, headers in SCHEMA.items():
        book.create_sheet(key).append(headers)
    book['Periodo'].append([2027, 'Abril'])
    book['Personal'].append(['DEMO_P4', 'Demo', 'OCR', '', '', ''])
    book['Vinculos'].append(['DEMO_V4', 'DEMO_P4', 'GPI', 'Planilla', 'Asistente', 'Oficina', '2500', 'Activo'])
    path = temp / 'demo.xlsx'
    book.save(path)
    imported = create_period(app, 'Abril', 'import', path=path)
    pay = app.c.execute('SELECT id FROM pagos WHERE periodo=?', (imported,)).fetchone()[0]
    # Standard file picker (mandatory fallback); the optional drag extension is not needed.
    image_path = temp / 'demo marcaciones.png'
    fict_image().save(image_path)
    app.show('Lectura de documentos')
    with patch.object(app, 'choose_pay', return_value=pay), patch.object(filedialog, 'askopenfilenames', return_value=(str(image_path),)):
        app.add_doc()
    settle(app)
    doc = app.c.execute('SELECT id FROM documentos WHERE pago=?', (pay,)).fetchone()[0]
    app.tree.selection_set(doc)
    app.review_doc()
    settle(app)
    win = dialog(app, 'Revisión documental')
    ocr = click(app, win, 'OCR local / recorte')
    wait_until(app, lambda: not ocr.instate(['disabled']), 'OCR no completado', timeout=30)
    settle(app)
    tree = next(w for w in controls(app, win) if isinstance(w, ttk.Treeview))
    assert len(tree.get_children()) == 5
    screenshot_dialog(app, win, output / 'GPI_V5_Fase4_OCR_900.png')
    with patch.object(messagebox, 'askyesno', return_value=True):
        click(app, win, 'Crear asistencia pendiente')
    settle(app)
    assert app.c.execute('SELECT COUNT(*) FROM asistencia WHERE pago=? AND aprobado=0', (pay,)).fetchone()[0] == 5
    assert app.pay(pay)['monto'] == '' and not app.pay(pay)['importe_validado']
    return {'module_openings':22, 'calendar_day_edit':True, 'batch_approval':True,
            'quick_adjustment':True, 'preview_cancel_and_apply':True, 'all_four_period_modes':True,
            'file_picker_and_ocr_drafts':True, 'ocr_rows':5, 'navigation_read_only':True}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--screenshots', required=True, type=Path)
    parser.add_argument('--report', required=True, type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='gpi-phase4-') as directory:
        os.environ['GPI_DATA_DIR'] = directory
        import storage
        storage.ROOT = Path(directory)
        connection = storage.connect()
        ids = demo_month(connection)
        connection.close()
        from ui.application import OfficeApp
        app = OfficeApp()
        errors = []
        def callback_error(*error):
            errors.append(str(error[1]))
            import traceback
            traceback.print_exception(*error)
        app.report_callback_exception = callback_error
        def fail(*args, **kwargs):
            raise AssertionError(str(args))
        try:
            settle(app)
            with patch.object(messagebox, 'showerror', fail), patch.object(messagebox, 'showwarning', fail):
                result = run(app, ids, args.screenshots, Path(directory))
            assert not errors, errors
            result['passed'] = True
            result['callback_errors'] = errors
        finally:
            app.stop_poll()
            app.c.close()
            app.destroy()
    args.report.write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding='utf-8')
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == '__main__':
    main()
