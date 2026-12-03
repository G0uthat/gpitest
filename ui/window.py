"""Managed window with native fallback and optional custom title bar."""
import sys


def enable_dpi_awareness():
    """Request per-monitor DPI awareness before creating the first Tk window.

    Do not override an awareness mode already set by a Windows manifest.
    Linux and other platforms use Tk's normal scaling.
    """
    if sys.platform != 'win32':
        return 'platform-default'
    import ctypes
    user32 = ctypes.WinDLL('user32', use_last_error=True)
    try:
        set_context = user32.SetProcessDpiAwarenessContext
        set_context.argtypes = [ctypes.c_void_p]
        set_context.restype = ctypes.c_int
        if set_context(ctypes.c_void_p(-4)):
            return 'per-monitor-v2'
        if ctypes.get_last_error() == 5:
            return 'already-configured'
    except (AttributeError, OSError):
        pass
    try:
        result = ctypes.windll.shcore.SetProcessDpiAwareness(2)
        if result == 0:
            return 'per-monitor'
        if result & 0xFFFFFFFF == 0x80070005:
            return 'already-configured'
    except (AttributeError, OSError):
        pass
    try:
        if user32.SetProcessDPIAware():
            return 'system-aware'
    except (AttributeError, OSError):
        pass
    return 'platform-default'


class NativeWindow:
    """Thin compatibility adapter for the V4 F11 maximize/restore shortcut."""

    def __init__(self, root):
        self.root = root
        root.overrideredirect(False)
        root.resizable(True, True)
        root.bind('<F11>', self.on_f11, add='+')

    @property
    def maximized(self):
        if self.root.tk.call('tk', 'windowingsystem') == 'x11':
            return bool(self.root.attributes('-zoomed'))
        return self.root.state() == 'zoomed'

    def toggle_max(self):
        if self.root.tk.call('tk', 'windowingsystem') == 'x11':
            self.root.attributes('-zoomed', not self.maximized)
        else:
            self.root.state('normal' if self.maximized else 'zoomed')

    def on_f11(self, event=None):
        self.toggle_max()
        return 'break'

    def minimize(self):
        self.root.iconify()


# Keep the native top-level window registered with the window manager. Removing
# its visual decoration is different from overrideredirect, which bypasses it.
def _windows_frame(root, decorated):
    import ctypes
    from ctypes import wintypes

    user = ctypes.WinDLL('user32', use_last_error=True)
    user.GetAncestor.argtypes = [wintypes.HWND, wintypes.UINT]
    user.GetAncestor.restype = wintypes.HWND
    hwnd = user.GetAncestor(root.winfo_id(), 2)
    if not hwnd:
        return False
    user.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
    user.GetWindowLongW.restype = ctypes.c_long
    user.SetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_long]
    user.SetWindowLongW.restype = ctypes.c_long
    user.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int,
                                 ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
    user.SetWindowPos.restype = wintypes.BOOL
    style = user.GetWindowLongW(hwnd, -16)
    caption = 0x00C00000
    new_style = (style | caption) if decorated else (style & ~caption)
    # Keep WS_THICKFRAME, WS_SYSMENU, minimize/maximize boxes and native taskbar.
    ctypes.set_last_error(0)
    previous = user.SetWindowLongW(hwnd, -16, new_style)
    if not previous and ctypes.get_last_error():
        return False
    if not user.SetWindowPos(hwnd, None, 0, 0, 0, 0, 0x0037):
        user.SetWindowLongW(hwnd, -16, style)
        user.SetWindowPos(hwnd, None, 0, 0, 0, 0, 0x0037)
        return False
    try:
        dwm = ctypes.WinDLL('dwmapi')
        dwm.DwmSetWindowAttribute.argtypes = [wintypes.HWND, wintypes.DWORD,
                                             ctypes.c_void_p, wintypes.DWORD]
        color = wintypes.DWORD(0xFFFFFFFF if decorated else 0xFFFFFFFE)
        dwm.DwmSetWindowAttribute(hwnd, 34, ctypes.byref(color), ctypes.sizeof(color))
    except (AttributeError, OSError):
        pass  # Older Windows may retain a thin system resize outline.
    return True


def _x11_frame(root, decorated):
    """Set Motif decoration hints on the managed Tk X11 client wrapper."""
    import ctypes as c
    from ctypes.util import find_library

    library = find_library('X11')
    if not library:
        return False
    x11 = c.CDLL(library)
    x11.XOpenDisplay.argtypes = [c.c_char_p]
    x11.XOpenDisplay.restype = c.c_void_p
    x11.XQueryTree.argtypes = [c.c_void_p, c.c_ulong, c.POINTER(c.c_ulong),
                             c.POINTER(c.c_ulong), c.POINTER(c.c_void_p), c.POINTER(c.c_uint)]
    x11.XQueryTree.restype = c.c_int
    x11.XFree.argtypes = [c.c_void_p]
    x11.XInternAtom.argtypes = [c.c_void_p, c.c_char_p, c.c_int]
    x11.XInternAtom.restype = c.c_ulong
    x11.XChangeProperty.argtypes = [c.c_void_p, c.c_ulong, c.c_ulong, c.c_ulong,
                                    c.c_int, c.c_int, c.c_void_p, c.c_int]
    x11.XCloseDisplay.argtypes = [c.c_void_p]
    display = x11.XOpenDisplay(None)
    if not display:
        return False
    try:
        server_root, wrapper = c.c_ulong(), c.c_ulong()
        children, count = c.c_void_p(), c.c_uint()
        if not x11.XQueryTree(display, root.winfo_id(), c.byref(server_root),
                              c.byref(wrapper), c.byref(children), c.byref(count)):
            return False
        if children.value:
            x11.XFree(children)
        if not wrapper.value or wrapper.value == server_root.value:
            return False
        atom = x11.XInternAtom(display, b'_MOTIF_WM_HINTS', 0)
        hints = (c.c_ulong * 5)(2, 0, 1 if decorated else 0, 0, 0)
        # The property type must be _MOTIF_WM_HINTS, not CARDINAL.
        x11.XChangeProperty(display, wrapper, atom, atom, 32, 0,
                            c.cast(hints, c.c_void_p), 5)
        return True
    finally:
        x11.XCloseDisplay(display)


class ModernWindow(NativeWindow):
    """Compact title bar, managed by the OS, with a recoverable native-frame option."""

    def __init__(self, root):
        import tkinter as tk
        from ui.ayudas import hint
        from storage import get

        super().__init__(root)
        self.requested = get(root.c, 'ui_window_frame', 'modern') == 'modern'
        self.active = False
        self._drag = None
        self._move_job = None
        self._pending_position = None
        self._drag_started = False
        self._map_job = None
        self._max_state = None
        self._win_move = None
        self.bar = tk.Frame(root, bd=0, highlightthickness=0, height=max(32, round(root.winfo_fpixels('24p'))))
        self.bar.pack_propagate(False)
        self.title = tk.Label(self.bar, text='GPI & ERCON', font=('Segoe UI', 10, 'bold'),
                              anchor='w', padx=12)
        self.title.pack(side='left')
        self.subtitle = tk.Label(self.bar, text='Gestión administrativa', font=('Segoe UI', 9), anchor='w')
        self.subtitle.pack(side='left')
        self.buttons = {}
        for name, symbol, action in (('close', '×', root.on_exit),
                                     ('maximize', '□', self.toggle_max),
                                     ('minimize', '−', self.minimize)):
            control = tk.Button(self.bar, text=symbol, command=action, width=4, bd=0,
                                highlightthickness=0, relief='flat', cursor='hand2',
                                font=('Segoe UI', 13), padx=0, pady=0, takefocus=True)
            control.pack(side='right', fill='y')
            self.buttons[name] = control
        hint(self.buttons['maximize'], 'Maximiza o restaura la ventana (F11).')
        hint(self.buttons['minimize'], 'Minimiza la ventana sin cerrar el programa.')
        for target in (self.bar, self.title, self.subtitle):
            target.bind('<ButtonPress-1>', self.start_drag)
            target.bind('<B1-Motion>', self.drag)
            target.bind('<ButtonRelease-1>', self.stop_drag)
            target.bind('<Double-Button-1>', self.double_click)
        root.bind('<Configure>', self.update_controls, add='+')
        root.bind('<Map>', self.on_map, add='+')
        root.bind('<Unmap>', self.on_unmap, add='+')
        root.bind('<Destroy>', self.on_destroy, add='+')
        self.retheme()

    def on_map(self, event):
        if event.widget is self.root and self.requested and not self.active and self._map_job is None:
            self._map_job = self.root.after_idle(self._mapped)

    def _mapped(self):
        self._map_job = None
        if not self.active:
            self.apply()

    def on_unmap(self, event):
        if event.widget is self.root:
            self.stop_drag(flush=False)

    def on_destroy(self, event):
        if event.widget is self.root:
            self.stop_drag(flush=False)
            if self._map_job is not None:
                self.root.after_cancel(self._map_job)
                self._map_job = None

    def apply(self):
        if not self.root.winfo_ismapped():
            return
        try:
            if sys.platform == 'win32':
                ok = _windows_frame(self.root, not self.requested)
            elif self.root.tk.call('tk', 'windowingsystem') == 'x11':
                ok = _x11_frame(self.root, not self.requested)
            else:
                ok = False
        except (OSError, ValueError):
            ok = False
        self.active = self.requested and ok
        if self.active:
            if not self.bar.winfo_manager():
                self.bar.pack(side='top', fill='x', before=self.root.navigation.side)
        else:
            self.bar.pack_forget()
        self.update_controls()

    def choose(self, modern):
        from storage import setval
        self.stop_drag(flush=False)
        self.requested = modern
        self.apply()
        with self.root.c:
            setval(self.root.c, 'ui_window_frame', 'modern' if modern else 'native')
        if modern and not self.active:
            self.root.warn('Ventana', 'Este sistema no permite ocultar el marco. Se conserva la ventana del sistema.')

    def retheme(self):
        p = self.root.palette
        self.bar.configure(bg=p.surface)
        self.title.configure(bg=p.surface, fg=p.text)
        self.subtitle.configure(bg=p.surface, fg=p.muted)
        for name, control in self.buttons.items():
            control.configure(bg=p.surface, fg=p.text,
                              activebackground=p.danger_bg if name == 'close' else p.hover,
                              activeforeground=p.danger if name == 'close' else p.text)

    def update_controls(self, event=None):
        # Tk's toplevel bindtag also receives Configure from descendants.
        if event is not None and event.widget is not self.root:
            return
        maximized = self.maximized
        if maximized != self._max_state:
            self._max_state = maximized
            self.buttons['maximize'].configure(text='❐' if maximized else '□')

    def toggle_max(self):
        super().toggle_max()
        self.update_controls()

    def double_click(self, _event):
        self.stop_drag()
        self.toggle_max()
        return 'break'

    def _windows_mover(self):
        """Resolve Win32 functions once, with pointer-sized handle signatures."""
        if self._win_move is None:
            import ctypes
            from ctypes import wintypes
            user = ctypes.WinDLL('user32', use_last_error=True)
            user.GetAncestor.argtypes = [wintypes.HWND, wintypes.UINT]
            user.GetAncestor.restype = wintypes.HWND
            user.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
            user.GetWindowRect.restype = wintypes.BOOL
            user.GetCursorPos.argtypes = [ctypes.POINTER(wintypes.POINT)]
            user.GetCursorPos.restype = wintypes.BOOL
            user.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int,
                                         ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
            user.SetWindowPos.restype = wintypes.BOOL
            self._win_move = (user, ctypes, wintypes)
        return self._win_move

    def _coordinates(self, event):
        if sys.platform == 'win32':
            user, ctypes, types = self._windows_mover()
            point, rect = types.POINT(), types.RECT()
            hwnd = user.GetAncestor(self.root.winfo_id(), 2)
            if hwnd and user.GetCursorPos(ctypes.byref(point)) and user.GetWindowRect(hwnd, ctypes.byref(rect)):
                return point.x, point.y, rect.left, rect.top
        return event.x_root, event.y_root, self.root.winfo_x(), self.root.winfo_y()

    def start_drag(self, event):
        self.stop_drag(flush=False)
        hover = getattr(self.root, 'hover_help', None)
        if hover:
            hover.dismiss()
        self._drag = self._coordinates(event)
        self._drag_started = False
        guide = getattr(self.root, '_guided_tour', None)
        if guide:
            guide.hide()

    def stop_drag(self, _event=None, *, flush=True):
        if self._move_job is not None:
            self.root.after_cancel(self._move_job)
            self._move_job = None
        if flush and self._pending_position is not None:
            self._flush_move()
        self._pending_position = None
        was_dragging = self._drag is not None
        self._drag = None
        self._drag_started = False
        guide = getattr(self.root, '_guided_tour', None)
        if was_dragging and flush and guide:
            guide.schedule()

    def drag(self, event):
        if self._drag is None:
            return
        pointer_x, pointer_y, _, _ = self._coordinates(event)
        start_x, start_y, x, y = self._drag
        dx, dy = pointer_x - start_x, pointer_y - start_y
        if not self._drag_started and abs(dx) + abs(dy) < 4:
            return
        self._drag_started = True
        if self.maximized:
            # Restore using the normal OS command, without entering a nested
            # Win32 message loop. The next drag begins in the restored window.
            self.stop_drag(flush=False)
            self.toggle_max()
            return
        self._pending_position = (x + dx, y + dy)
        if self._move_job is None:
            self._move_job = self.root.after(16, self._flush_move)

    def _flush_move(self):
        self._move_job = None
        position, self._pending_position = self._pending_position, None
        if position is None:
            return
        x, y = position
        if sys.platform == 'win32':
            user, _, _ = self._windows_mover()
            hwnd = user.GetAncestor(self.root.winfo_id(), 2)
            # NOSIZE | NOZORDER | NOACTIVATE | NOOWNERZORDER. No SendMessage,
            # no ReleaseCapture, no nested modal move loop, no new images.
            if hwnd and user.SetWindowPos(hwnd, None, x, y, 0, 0, 0x0215):
                return
        self.root.geometry(f'+{x}+{y}')
