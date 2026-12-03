"""Regression for the spotlight tour, drag coalescing and UI lifetime.
Linux tests use a synthetic database; no personal information is written.
"""
import gc
import json
import tempfile
from pathlib import Path
from types import SimpleNamespace
import tkinter as tk
import storage
from test_ui_inicio import demo_month
from ui.application import OfficeApp
from ui.guia import STEPS, intersection
from ui.kit import FieldSpec, FormDialog
from verify_ui_phase0 import screenshot, wait_until
from verify_ui_phase1 import geometry, settle
from ui.navigation import MODULES

OUT = Path('evidencias/v53')


def rss():
    # Optional measurement on Linux. No extra dependency in the application.
    try:
        return int(next(s.split()[1] for s in Path('/proc/self/status').read_text().splitlines() if s.startswith('VmRSS:')))
    except (OSError, StopIteration):
        return None


def resources(app):
    gc.collect()
    app.update()
    return {'rss_kib': rss(), 'tcl_commands': len(app.tk.call('info', 'commands')),
            'timers': len(app.tk.call('after', 'info')),
            'images': len(app.tk.call('image', 'names'))}


def drag(app, n=200):
    chrome = app.chrome
    x, y = app.winfo_x(), app.winfo_y()
    chrome.start_drag(SimpleNamespace(x_root=x+90, y_root=y+10))
    for i in range(n):
        dx = 10 + i % 36
        chrome.drag(SimpleNamespace(x_root=x+90+dx, y_root=y+20))
    assert chrome._move_job is not None
    chrome.drag(SimpleNamespace(x_root=x+130, y_root=y+35))
    chrome.stop_drag()
    assert chrome._move_job is None and chrome._pending_position is None
    wait_until(app, lambda: (app.winfo_x(), app.winfo_y()) == (x+40, y+25), 'Movimiento final incorrecto')
    app.geometry(f'+{x}+{y}')
    wait_until(app, lambda: (app.winfo_x(), app.winfo_y()) == (x, y), 'No vuelve a posición inicial')


def cycle(app, loops):
    for _ in range(loops):
        app.show('Sueldos')
        app.update()
        app.show('Personal')
        app.update()
        form = FormDialog(app, 'Datos ficticios', [FieldSpec('Sueldo', '2500', kind='decimal')])
        value = form.values['Sueldo']
        assert value.trace_info()
        form.window.destroy()
        assert not value.trace_info(), 'Observador Tcl retenido'
        app.update()
        app.show('Configuración')
        app.update()
        guide = app.open_guided_tour()
        guide.close()
        app.update()
        assert not any(w.winfo_exists() for w in guide.edges)
        drag(app)
    app.show('Sueldos')
    settle(app)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    errors = []
    with tempfile.TemporaryDirectory(prefix='gpi-v53-') as tmp:
        storage.ROOT = Path(tmp)
        c = storage.connect()
        demo_month(c)
        c.close()
        app = OfficeApp()
        app.report_callback_exception = lambda *e: errors.append(e[0].__name__)
        settle(app)
        before = tuple(app.c.iterdump())
        total = 0
        for theme in ('light', 'dark'):
            app.apply_theme(theme)
            for w, h in ((1280, 780), (900, 650)):
                geometry(app, w, h)
                guide = app.open_guided_tour()
                for i, step in enumerate(STEPS):
                    settle(app)
                    assert app.module == step.module and guide.index == i
                    assert guide.target is not None and guide.target.winfo_viewable() and guide.hole
                    assert all(edge.winfo_ismapped() for edge in guide.edges)
                    if i in (0, 1, 6):
                        screenshot(app, OUT / f'{theme}_{w}_{i+1}.png')
                    if i == 1:
                        x, y = app.winfo_rootx(), app.winfo_rooty()
                        card = guide.window
                        bounds = (card.winfo_rootx()-x, card.winfo_rooty()-y,
                                  card.winfo_rootx()-x+card.winfo_width(), card.winfo_rooty()-y+card.winfo_height())
                        assert not intersection(bounds, guide.hole), 'La tarjeta cubre el botón'
                    total += 1
                    guide.move(1)
                assert app._guided_tour is None
        geometry(app, 900, 650)
        cycle(app, 4)
        warm = resources(app)
        cycle(app, 12)
        middle = resources(app)
        cycle(app, 12)
        final = resources(app)
        assert final['timers'] <= warm['timers'] + 2
        assert final['images'] == warm['images']
        assert final['tcl_commands'] <= middle['tcl_commands'] + 8, (warm, middle, final)
        assert tuple(app.c.iterdump()) == before
        assert not errors, errors
        app.stop_poll()
        app.c.close()
        app.destroy()
    result = {'passed': True, 'spotlight_steps': total, 'drag_cycles': 28,
              'motion_events_per_cycle': 201, 'form_guide_cycles': 28,
              'warm': warm, 'middle': middle, 'final': final,
              'errors': errors, 'windows_native_verified': False}
    (OUT / 'resultado.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    print(result)


if __name__ == '__main__':
    main()
