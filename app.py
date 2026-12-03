"""Punto de entrada de escritorio y compilación PyInstaller."""
import sys
from ui.application import App, OfficeApp

if __name__ == '__main__':
    if '--self-test' in sys.argv:
        from verification import main
        sys.exit(main())
    OfficeApp().mainloop()
