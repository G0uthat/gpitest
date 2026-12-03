"""Synthetic UI check of review, cancellation, sequential validation and evidence."""
import io
import json
import tempfile
from pathlib import Path
from unittest.mock import patch
import tkinter as tk
from tkinter import ttk, messagebox
from PIL import ImageGrab
import storage
from test_ui_inicio import demo_month
from ui.application import OfficeApp
from verification import fict_image
from verify_ui_phase0 import MODULES
from verify_ui_phase1 import geometry, settle, check_layout


def windows(app):
    return [w for w in app.winfo_children() if isinstance(w,tk.Toplevel) and w.winfo_exists() and w.title() == 'Revisar sueldo']


def button(win,text):
    for child in win.winfo_children():
        if isinstance(child,ttk.Button) and child.cget('text') == text:
            return child
        found = button(child,text)
        if found is not None:
            return found
    return None


def capture(win,path):
    x,y=win.winfo_rootx(),win.winfo_rooty()
    ImageGrab.grab(bbox=(x,y,x+win.winfo_width(),y+win.winfo_height())).save(path)


def main():
    output=Path('evidencias/v54');output.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='gpi-v54-') as tmp:
        storage.ROOT=Path(tmp)
        c=storage.connect();ids=demo_month(c)
        image=io.BytesIO();fict_image().save(image,format='PNG')
        with c:
            c.execute('UPDATE pagos SET importe_validado=0 WHERE id=?',(ids['first'],))
            c.execute('UPDATE pagos SET monto=? WHERE id=?',('1500',ids['third']))
            c.execute('UPDATE documentos SET contenido=? WHERE id=?',(image.getvalue(),ids['pending_doc']))
        c.close()
        app=OfficeApp();errors=[];app.report_callback_exception=lambda *e:errors.append(e[0].__name__)
        app.pid=ids['period'];app.refresh_periods();app.refresh_companies();settle(app)
        before=tuple(app.c.iterdump())
        for theme,width,height in (("light",1280,780),("light",900,650),("dark",1280,780),("dark",900,650)):
            app.apply_theme(theme)
            geometry(app,width,height)
            for name in MODULES:
                app.show(name);settle(app);check_layout(app)
            app.show('Sueldos');settle(app)
            assert app.payroll_view.review_button.instate(['disabled'])
            app.tree.selection_set(ids['third']);settle(app)
            app.payroll_view.review_button.invoke();settle(app)
            win=windows(app)[0]
            capture(win,output/f'revision_{theme}_{width}.png')
            for label in ('Cerrar','Siguiente pendiente','Calcular','Validar y revisar siguiente'):
                w=button(win,label);assert w is not None and w.winfo_ismapped()
                assert w.winfo_rootx()+w.winfo_width() <= win.winfo_rootx()+win.winfo_width(),label
            notebook=next(w for f in win.winfo_children() for w in f.winfo_children() if isinstance(w,ttk.Notebook))
            notebook.select(3);settle(app)
            capture(win,output/f'documentos_{theme}_{width}.png')
            button(win,'Cerrar').invoke();settle(app)
            assert not windows(app)
        assert tuple(app.c.iterdump())==before
        app.show('Sueldos');app.tree.selection_set(ids['first']);settle(app)
        app.payroll_view.review_button.invoke();settle(app)
        with patch.object(messagebox,'askyesno',return_value=False):
            button(windows(app)[0],'Validar y revisar siguiente').invoke();settle(app)
        assert app.tree.selection()==(ids['first'],)
        assert not app.pay(ids['first'])['importe_validado']
        with patch.object(messagebox,'askyesno',return_value=True):
            button(windows(app)[0],'Validar y revisar siguiente').invoke();settle(app)
        assert app.pay(ids['first'])['importe_validado']
        assert app.tree.selection()==(ids['third'],)
        assert len(windows(app))==1
        assert app.pay(ids['first'])['estado']!='PAGADO'
        button(windows(app)[0],'Cerrar').invoke()
        assert not errors,errors
        app.stop_poll();app.c.close();app.destroy()
    print('Review GUI: 44 modules, two widths and themes, read-only preview, cancellation, next validation: PASS')

if __name__=='__main__':
    main()
