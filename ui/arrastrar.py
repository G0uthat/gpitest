"""Optional native file drop; plain Tk and the file picker remain supported."""
import tkinter as tk


def enable_file_drop(app, widget, callback):
    try:
        from tkinterdnd2 import TkinterDnD, DND_FILES
        if not getattr(app, '_drop_ready', False):
            TkinterDnD._require(app)
            app._drop_ready = True
        def dropped(event):
            callback(tuple(app.tk.splitlist(event.data)))
            return 'copy'
        # The package exposes these methods on Tk widgets when imported.
        widget.drop_target_register(DND_FILES)
        widget.dnd_bind('<<Drop>>', dropped)
        return True
    except (ImportError, AttributeError, RuntimeError, tk.TclError):
        return False
