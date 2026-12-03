"""Compatibilidad con los imports de V4; la UI vive en ui/."""
from ui.application import BaseApp as App

if __name__ == '__main__':
    App().mainloop()
