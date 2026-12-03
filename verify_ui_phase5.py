"""Graphical acceptance of both themes, preferences and first-use behavior."""
import argparse
import json
import tempfile
from pathlib import Path
from unittest.mock import patch
import tkinter as tk
from tkinter import ttk, messagebox
import storage
from storage import get
from test_ui_inicio import demo_month
from ui.application import OfficeApp
from ui.kit import LIGHT, DARK, FormDialog, FieldSpec
from verify_ui_phase0 import screenshot
from verify_ui_phase1 import settle, geometry, check_layout
from ui.navigation import MODULES


def close(app):
    app.stop_poll()
    app.c.close()
    app.destroy()


def snapshot(c):
    return [line for line in c.iterdump() if not line.startswith('INSERT INTO "configuracion"')]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--screenshots', type=Path, required=True)
    parser.add_argument('--report', type=Path, required=True)
    args = parser.parse_args()
    args.screenshots.mkdir(parents=True, exist_ok=True)
    errors = []
    with tempfile.TemporaryDirectory(prefix='gpi-phase5-') as tmp:
        storage.ROOT = Path(tmp)
        app = OfficeApp()
        app.report_callback_exception = lambda *error: errors.append(error[0].__name__)
        settle(app)
        geometry(app, 900, 650)
        assert any(isinstance(w, ttk.Button) and w.cget('text') == 'Crear mi primer mes' for w in app.navigation.controls(app.body))
        screenshot(app, args.screenshots / 'Bienvenida_900.png')
        next(w for w in app.navigation.controls(app.body) if isinstance(w, ttk.Button) and w.cget('text') == 'Ocultar guía').invoke()
        assert get(app.c, 'ui_welcome_seen') == '1'
        close(app)
        c = storage.connect()
        demo_month(c)
        c.close()
        app = OfficeApp()
        app.report_callback_exception = lambda *error: errors.append(error[0].__name__)
        settle(app)
        before = snapshot(app.c)
        openings = 0
        for mode, palette in [('light', LIGHT), ('dark', DARK)]:
            app.show('Configuración')
            settle(app)
            target = 'Oscuro' if mode == 'dark' else 'Claro'
            radio = next(w for w in app.navigation.controls(app.body) if isinstance(w, ttk.Radiobutton) and w.cget('text') == target)
            radio.invoke()
            settle(app)
            assert app.palette == palette and get(app.c, 'ui_theme') == mode
            app._notice_toast.dismiss()
            for width, height in [(1280, 780), (900, 650)]:
                geometry(app, width, height)
                for module in MODULES:
                    app.show(module)
                    settle(app)
                    assert app.module == module
                    check_layout(app)
                    assert app.body.cget('bg') == palette.background
                    assert app.style.lookup('Treeview', 'background') == palette.surface
                    openings += 1
                    if module in ('Inicio', 'Sueldos', 'Configuración', 'Asistencia'):
                        screenshot(app, args.screenshots / f'{mode}_{width}_{module}.png')
            app.show('Sueldos')
            app.contextual_help()
            settle(app)
            helpwin = next(w for w in app.winfo_children() if isinstance(w, tk.Toplevel) and w.title().startswith('Ayuda'))
            screenshot(helpwin, args.screenshots / f'{mode}_ayuda.png')
            helpwin.destroy()
            form = FormDialog(app, 'Prueba de formulario', [FieldSpec('fecha', '2026-11-01', 'Fecha', 'date', required=True)])
            settle(app)
            screenshot(form.window, args.screenshots / f'{mode}_formulario.png')
            form.window.destroy()
            app.notice('Prueba', 'Operación completada.')
            settle(app)
            assert app._notice_toast.label.winfo_ismapped()
            app._notice_toast.dismiss()
            with patch.object(messagebox, 'showerror') as box:
                app.safe(lambda: (_ for _ in ()).throw(RuntimeError('TOKEN-privado')))
                assert 'TOKEN-privado' not in str(box.call_args)
        assert before == snapshot(app.c)
        close(app)
        app = OfficeApp()
        settle(app)
        assert app.theme_mode == 'dark' and app.palette == DARK
        assert before == snapshot(app.c)
        close(app)
    assert not errors, errors
    result = {'passed': True, 'module_openings': openings, 'themes': ['light','dark'], 'resolutions': ['1280x780','900x650'], 'persisted_after_restart': True, 'welcome_dismissed': True, 'toast': True, 'friendly_error': True, 'database_except_preferences_unchanged': True, 'callback_errors': errors}
    args.report.write_text(json.dumps(result, indent=2), encoding='utf-8')
    print(json.dumps(result))

if __name__ == '__main__':
    main()
