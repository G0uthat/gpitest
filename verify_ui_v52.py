"""Run visual/window regression on a disposable synthetic database."""
import json
import re
import subprocess
from pathlib import Path
import tempfile
from types import SimpleNamespace
import tkinter as tk
import storage
from storage import get
from test_ui_inicio import demo_month
from ui.application import OfficeApp
from ui.navigation import MODULES
from verify_ui_phase0 import screenshot, wait_until
from verify_ui_phase1 import settle, geometry, check_layout

OUT = Path('evidencias/v52')


def admin_snapshot(c):
    return tuple(line for line in c.iterdump()
                 if not line.startswith('INSERT INTO "configuracion"'))


def check_x11_frame(app, decorated):
    if app.tk.call('tk', 'windowingsystem') != 'x11':
        return
    info = subprocess.check_output(['xwininfo', '-id', hex(app.winfo_id()), '-tree'], text=True)
    client = re.search(r'Parent window id: (0x[0-9a-fA-F]+)', info)[1]
    extents = subprocess.check_output(['xprop', '-id', client, '_NET_FRAME_EXTENTS'], text=True)
    values = tuple(int(n) for n in re.findall(r'\d+', extents.split('=')[-1]))
    assert len(values) == 4 and (any(values) if decorated else values == (0, 0, 0, 0)), extents


def close(app):
    app.stop_poll()
    app.c.close()
    app.destroy()


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='gpi-v52-') as tmp:
        storage.ROOT = Path(tmp)
        c = storage.connect()
        demo_month(c)
        c.close()
        app = OfficeApp()
        errors = []
        app.report_callback_exception = lambda *e: errors.append(e[0].__name__)
        settle(app)
        before = admin_snapshot(app.c)
        chrome = app.chrome
        assert chrome.active and chrome.bar.winfo_ismapped()
        assert not app.overrideredirect()
        check_x11_frame(app, False)
        geometry(app, 900, 650)
        chrome.buttons['maximize'].invoke()
        wait_until(app, lambda: chrome.maximized, 'No maximizó')
        chrome.buttons['maximize'].invoke()
        wait_until(app, lambda: not chrome.maximized, 'No restauró')
        settle(app)
        geometry(app, 900, 650)
        x, y = app.winfo_x(), app.winfo_y()
        chrome.start_drag(SimpleNamespace(x_root=x+80, y_root=y+12))
        chrome.drag(SimpleNamespace(x_root=x+120, y_root=y+37))
        chrome.stop_drag()
        wait_until(app, lambda: (app.winfo_x(), app.winfo_y()) == (x+40, y+25), 'No se desplazó la ventana')
        chrome.buttons['minimize'].invoke()
        wait_until(app, lambda: app.state() == 'iconic', 'No minimizó')
        app.deiconify()
        wait_until(app, lambda: app.state() == 'normal' and chrome.bar.winfo_ismapped(), 'No volvió')
        settle(app)
        # Reversible option, including persistence after restart.
        chrome.choose(False)
        settle(app)
        assert not chrome.bar.winfo_ismapped() and get(app.c, 'ui_window_frame') == 'native'
        check_x11_frame(app, True)
        close(app)
        app = OfficeApp()
        app.report_callback_exception = lambda *e: errors.append(e[0].__name__)
        settle(app)
        assert not app.chrome.requested and not app.chrome.bar.winfo_ismapped()
        app.chrome.choose(True)
        settle(app)
        assert app.chrome.active and get(app.c, 'ui_window_frame') == 'modern'
        check_x11_frame(app, False)
        openings = 0
        for mode in ('light', 'dark'):
            app.apply_theme(mode, persist=True)
            settle(app)
            assert app.chrome.bar.cget('bg') == app.palette.surface
            assert app.navigation.side.cget('bg') == app.palette.background
            for width, height in ((1280, 780), (900, 650)):
                geometry(app, width, height)
                for module in MODULES:
                    app.show(module)
                    settle(app)
                    check_layout(app)
                    openings += 1
                    if module in ('Inicio', 'Sueldos', 'Configuración'):
                        screenshot(app, OUT / f'{mode}_{width}_{module}.png')
        assert admin_snapshot(app.c) == before
        assert not errors, errors
        close(app)
    result = {'passed': True, 'module_openings': openings, 'native_window_managed': True,
              'custom_title_controls': True, 'move_minimize_restore': True, 'x11_zero_frame_extents': True,
              'native_fallback_persisted': True, 'theme_and_data_preserved': True,
              'windows_native_verified': False, 'callback_errors': errors}
    (OUT / 'resultado.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    print(result)


if __name__ == '__main__':
    main()
