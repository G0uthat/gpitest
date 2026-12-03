"""Vista de historial: reutiliza la tabla de sueldos sin cambiar su alcance."""


class AdminHistorial:
    def render_history(self):
        return self._render_payroll('Historial')
