"""GUI acceptance, using only disposable fabricated records."""
import json
import tempfile
import time
from pathlib import Path
import tkinter as tk
from tkinter import ttk
import storage
from storage import get
from test_ui_inicio import demo_month
from ui.application import OfficeApp
from ui.guia import STEPS
from ui.kit import FormDialog, FieldSpec
from verify_ui_phase0 import screenshot, wait_until
from verify_ui_phase1 import settle, geometry, check_layout

OUT = Path('evidencias/guia')


def find(app, title):
    return next(w for w in app.navigation.controls(app.body)
                if isinstance(w, ttk.Button) and w.cget('text') == title)


def hover(app, widget):
    widget.event_generate('<Motion>', x=widget.winfo_width()//2, y=widget.winfo_height()//2, warp=True)
    app.update()
    widget.event_generate('<Enter>')
    wait_until(app, lambda: app.hover_help.popup is not None, 'No aparece la ayuda')
    app.update_idletasks()
    return app.hover_help.popup


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    errors = []
    with tempfile.TemporaryDirectory(prefix='gpi-guide-') as tmp:
        storage.ROOT = Path(tmp)
        app = OfficeApp()
        app.report_callback_exception = lambda *e: errors.append(e[0].__name__)
        settle(app)
        geometry(app, 900, 650)
        first = find(app, 'Abrir guía interactiva')
        first.invoke()
        settle(app)
        assert app._guided_tour.index == 0
        app._guided_tour.close()
        app.stop_poll(); app.c.close(); app.destroy()
        c = storage.connect(); demo_month(c); c.close()
        app = OfficeApp()
        app.report_callback_exception = lambda *e: errors.append(e[0].__name__)
        settle(app)
        before = tuple(line for line in app.c.iterdump() if not line.startswith('INSERT INTO "configuracion"'))
        tested = 0
        for mode in ('light', 'dark'):
            app.apply_theme(mode, persist=True)
            geometry(app, 1280 if mode == 'light' else 900, 780 if mode == 'light' else 650)
            app.show('Configuración'); settle(app)
            find(app, 'Abrir guía interactiva').invoke(); settle(app)
            guide = app._guided_tour
            assert guide is app.open_guided_tour()  # single instance
            assert app.grab_current() is None
            assert guide.back.instate(['disabled'])
            screenshot(app, OUT / f'guia_{mode}.png')
            for idx, step in enumerate(STEPS):
                assert guide.index == idx
                guide.open_screen(); settle(app)
                assert app.module == step.module
                check_layout(app)
                tested += 1
                if idx == 3:
                    guide.move(-1); assert guide.index == 2; guide.move(1)
                if idx != len(STEPS)-1:
                    guide.move(1)
            assert guide.next.cget('text') == 'Finalizar'
            guide.move(1); assert app._guided_tour is None
            app.show('Sueldos'); settle(app)
            popup = hover(app, app.navigation.emp)
            assert 'Filtra' in popup.winfo_children()[0].cget('text')
            # Capture the whole application and bubble, not a mockup.
            from PIL import ImageGrab
            x, y = app.winfo_rootx(), app.winfo_rooty()
            ImageGrab.grab(bbox=(x, y, x+app.winfo_width(), y+app.winfo_height())).save(OUT / f'ayuda_{mode}.png')
            app.navigation.emp.event_generate('<Leave>'); app.update()
            assert app.hover_help.popup is None
            calc = app.payroll_view.calc_button
            assert calc.instate(['disabled'])
            popup = hover(app, calc)
            assert 'Selecciona un vínculo' in popup.winfo_children()[0].cget('text')
            calc.event_generate('<Leave>'); app.update()
            assert app.hover_help.popup is None
            form = FormDialog(app, 'Prueba de ayuda', [FieldSpec('Sueldo', '2500', 'Sueldo', 'decimal'), FieldSpec('Fecha', '2026-11-01', 'Fecha', 'date')])
            settle(app)
            target = next(w for w in app.navigation.controls(form.window) if isinstance(w, ttk.Entry) and getattr(w, '_gpi_hint', '').startswith('Importe base'))
            popup = hover(app, target)
            assert 'Importe base' in popup.winfo_children()[0].cget('text')
            assert app.grab_current() is form.window
            x, y = form.window.winfo_rootx(), form.window.winfo_rooty()
            ImageGrab.grab(bbox=(x, y, x+form.window.winfo_width(), y+form.window.winfo_height())).save(OUT / f'campo_{mode}.png')
            assert not any(app.hover_help.text_for(w) for w in app.navigation.controls(form.window) if isinstance(w, ttk.Button) and w.cget('text') == 'Cancelar')
            form.window.destroy(); app.update(); assert app.hover_help.popup is None
            app.set_hover_help(False)
            app.navigation.emp.event_generate('<Enter>'); app.update(); assert app.hover_help.timer is None
            app.set_hover_help(True)
        assert before == tuple(line for line in app.c.iterdump() if not line.startswith('INSERT INTO "configuracion"'))
        app.set_hover_help(False)
        app.stop_poll(); app.c.close(); app.destroy()
        app = OfficeApp(); settle(app)
        assert get(app.c, 'ui_hover_help') == '0' and not app.hover_help_enabled
        app.stop_poll(); app.c.close(); app.destroy()
    assert not errors, errors
    result = {'passed': True, 'guide_steps_opened': tested, 'themes': 2, 'hover_in_main_and_modal': True, 'dismiss_on_leave_and_destroy': True, 'setting_persisted': True, 'unchanged_administrative_data': True, 'callback_errors': errors}
    (OUT / 'resultado.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    print(result)

if __name__ == '__main__':
    main()
