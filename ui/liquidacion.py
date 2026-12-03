"""Payroll wizard, exclusively using the existing preview/apply service."""
import json
import tkinter as tk
from tkinter import ttk
from ui.kit import FieldSpec, FormDialog, button, restore_grab, status_label
import services as svc


def rule_fields(previous):
    specs = (
        ('dias', '', 'Días de la base salarial', 'decimal', True, 'Divisor aprobado para este vínculo. No necesariamente 30.'),
        ('jornada', '', 'Horas por jornada', 'decimal', True, 'Horas ordinarias aplicables al cálculo de la tarifa.'),
        ('tarifa', '', 'Tarifa extra por hora (S/)', 'decimal', False, 'Vacío = tarifa ordinaria. No presupone recargos.'),
        ('factor', '1', 'Multiplicador de horas extras', 'decimal', True, 'Usa el factor autorizado para este vínculo.'),
        ('trabajados', '', 'Días remunerados (opcional)', 'decimal', False, 'Vacío = base completa. Evita descontar dos veces una falta.'),
        ('asistencia', 'si', 'Usar asistencia aprobada', 'boolean', True, 'Desmarca solo si corresponde calcular sin la asistencia.'),
    )
    return [FieldSpec(key, str(previous.get(key, default) if previous.get(key, default) is not None else ''), label,
                      kind, required=required, help=hint) for key, default, label, kind, required, hint in specs]


def preview_rows(detail):
    v = detail['resultado']
    return [('Sueldo del periodo', v['base']), ('Descuento por asistencia', v['descuento']),
            ('Otros descuentos', v['otros']), ('Horas extras de asistencia', v['extra']),
            ('Otros ingresos', v['adicionales']), ('Total a pagar', v['pago'])]


def confirm_preview(app, detail):
    win = tk.Toplevel(app)
    win.title('Paso 2 de 2 · Revisar liquidación')
    win.transient(app)
    previous = app.grab_current()
    win.grab_set()
    result = []
    panel = ttk.Frame(win, padding=16)
    panel.pack(fill='both', expand=True)
    ttk.Label(panel, text='Vista previa del pago', font=('Segoe UI', 16, 'bold')).pack(anchor='w')
    ttk.Label(panel, text=f"Horas faltantes: {detail['faltas_h']}  ·  Horas extras: {detail['extras_h']}", wraplength=460).pack(anchor='w', pady=8)
    ttk.Label(panel, text=f"Tarifa ordinaria: S/ {detail['resultado']['tarifa']} / hora", wraplength=440).pack(anchor='w')
    table = ttk.Treeview(panel, columns=('concepto', 'importe'), show='headings', height=6)
    table.heading('concepto', text='Concepto')
    table.heading('importe', text='Importe (S/)')
    table.column('concepto', width=270)
    table.column('importe', width=125, anchor='e')
    table.tag_configure('total', background=app.palette.success_bg, foreground=app.palette.success, font=('Segoe UI', 10, 'bold'))
    for index, row in enumerate(preview_rows(detail)):
        table.insert('', 'end', values=row, tags=('total',) if index == 5 else ())
    table.pack(fill='x', pady=6)
    ttk.Label(panel, text=detail['aviso'] + '\nEl descuento histórico no se conserva automáticamente. Registra sus conceptos como ajustes cuando corresponda.', wraplength=440).pack(anchor='w', pady=6)
    if detail['pendientes']:
        status_label(panel, f"{detail['pendientes']} asistencias pendientes: revisa antes de guardar.", 'warning', wraplength=440).pack(fill='x')
    actions = ttk.Frame(panel)
    actions.pack(fill='x', pady=(12, 0))
    button(actions, 'Volver sin guardar', win.destroy).pack(side='left')
    def accept():
        result.append(True)
        win.destroy()
    save = button(actions, 'Aplicar y guardar', accept, 'primary')
    save.pack(side='right')
    if detail['pendientes']:
        save.state(['disabled'])
    win.bind('<Escape>', lambda e: win.destroy())
    try:
        app.wait_window(win)
    finally:
        restore_grab(previous)
    return bool(result)


def run_wizard(app, pay, record, relation=None):
    fields = rule_fields(json.loads(record['condicion'] or '{}'))
    values = FormDialog(app, 'Paso 1 de 2 · Condiciones del sueldo', fields).run()
    if values is None:
        return
    if relation:
        values.update(relation)
    def work():
        detail = svc.preview(app.c, pay, values)
        if confirm_preview(app, detail):
            svc.apply(app.c, pay, values)
            app.show(app.module)
            app.notice('Sueldos', 'Liquidación guardada y validada.')
    app.safe(work)
