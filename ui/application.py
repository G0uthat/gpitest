"""Composición de las capas de interfaz. No define reglas de negocio."""
import tkinter as tk
from ui.window import enable_dpi_awareness
from ui.experiencia import Experience
from ui.shell import BaseShell
from ui.periodos import BasePeriodos
from ui.sueldos import BaseSueldos
from ui.inicio import BaseInicio
from ui.intercambio import BaseIntercambio
from ui.componentes import BaseComponentes
from ui.asistencia import BaseAsistencia
from ui.documentos import BaseDocumentos
from ui.papelera import BasePapelera
from ui.configuracion import BaseConfiguracion
from ui.shell import AdminShell
from ui.periodos import AdminPeriodos
from ui.sueldos import AdminSueldos
from ui.inicio import AdminInicio
from ui.intercambio import AdminIntercambio
from ui.personal import AdminPersonal
from ui.asistencia import AdminAsistencia
from ui.ajustes import AdminAjustes
from ui.papelera import AdminPapelera
from ui.documentos import AdminDocumentos
from ui.reportes import AdminReportes
from ui.historial import AdminHistorial
from ui.configuracion import AdminConfiguracion
from ui.periodos import OfficePeriodos
from ui.shell import OfficeShell
from ui.intercambio import OfficeIntercambio
from ui.personal import OfficePersonal
from ui.calendario import OfficeCalendario


class BaseApp(
    Experience,
    BaseShell,
    BasePeriodos,
    BaseSueldos,
    BaseInicio,
    BaseIntercambio,
    BaseComponentes,
    BaseAsistencia,
    BaseDocumentos,
    BasePapelera,
    BaseConfiguracion,
    tk.Tk,
):
    """Interfaz compuesta por módulos independientes."""
    def __init__(self):
        enable_dpi_awareness()
        super().__init__()


class App(
    AdminShell,
    AdminPeriodos,
    AdminSueldos,
    AdminInicio,
    AdminIntercambio,
    AdminPersonal,
    AdminAsistencia,
    AdminAjustes,
    AdminPapelera,
    AdminDocumentos,
    AdminReportes,
    AdminHistorial,
    AdminConfiguracion,
    BaseApp,
):
    """Interfaz compuesta por módulos independientes."""
    pass


class OfficeApp(
    OfficePeriodos,
    OfficeShell,
    OfficeIntercambio,
    OfficePersonal,
    OfficeCalendario,
    App,
):
    """Interfaz compuesta por módulos independientes."""
    pass
