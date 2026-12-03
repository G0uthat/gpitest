"""Presentación: intercambio."""
from tkinter import filedialog, messagebox
import csv
from importer import inspect, importar
from motor import dec
import template_io as tpl


class BaseIntercambio:
    def import_file(self):
        if self.pid is None:
            self.new_period()
        if not self.open_period():
            return
        p = filedialog.askopenfilename(filetypes=[('Excel', '*.xlsx')])
        if not p:
            return
        try:
            w, s, rows = inspect(p)
            imgs = sum((len(x._images) for x in w if x.title not in ('CUMPLEAÑOS', 'Hoja14')))
            existing = self.c.execute('SELECT COUNT(*) FROM pagos WHERE periodo=?', (self.pid,)).fetchone()[0]
            if existing:
                self.warn('Importación', 'El periodo ya tiene registros. Usa un periodo vacío para evitar duplicados.')
                return
            if not messagebox.askyesno('Confirmar importación', (
                f"{len(rows)} registros, {imgs} imágenes.\nHoja: {s.title}\nEncabezado: {s['A4'].value}"
                f'\nDestino: {self.period.get()}\n¿Confirmas el periodo?'
            )):
                return
            n = importar(self.c, p, self.pid)
            self.show(self.module)
            self.notice('Importación', f'{n} registros importados. Revisa documentos y reglas.')
        except Exception as e:
            self.error('Error de importación', e)

    def export(self, xlsx=False):
        p = filedialog.asksaveasfilename(
            defaultextension='.xlsx' if xlsx else '.csv',
            filetypes=[('Excel', '*.xlsx')] if xlsx else [('CSV', '*.csv')]
        )
        if not p:
            return
        headers = list(self.tree['columns'])
        rows = [list(self.tree.item(i, 'values')) for i in self.tree.get_children()]
        if xlsx:
            from openpyxl import Workbook
            from openpyxl.styles import Font, PatternFill, Border, Side
            from openpyxl.utils import get_column_letter
            w = Workbook()
            s = w.active
            s.title = 'Sueldos'
            s.append(headers)
            for row in rows:
                s.append([
                    float(dec(v)) if headers[i] in ('Sueldo', 'Descuento', 'Adicional', 'A pagar') and v else v for i,
                    v in enumerate(row)
                ])
            for row in s:
                for c in row:
                    c.font = Font(name='Arial', color='FFFFFF' if c.row == 1 else '17324A', bold=c.row == 1)
                    c.fill = PatternFill('solid', fgColor='17324A' if c.row == 1 else 'EDF3F7' if c.row % 2 == 0 else 'FFFFFF')
                    c.border = Border(bottom=Side(style='thin', color='D5E0E8'))
                    c.number_format = '0.00' if c.row > 1 and headers[c.column - 1] in (
                        'Sueldo',
                        'Descuento',
                        'Adicional',
                        'A pagar'
                    ) else 'General'
            for i, h in enumerate(headers, 1):
                s.column_dimensions[get_column_letter(i)].width = min(
                    45,
                    max(15, len(h) + 4, max((len(str(r[i - 1])) + 2 for r in rows), default=0))
                )
            s.freeze_panes = 'A2'
            s.auto_filter.ref = s.dimensions
            w.save(p)
        else:
            with open(p, 'w', encoding='utf-8-sig', newline='') as f:
                csv.writer(f).writerows([headers] + rows)
        self.notice('Exportación', 'Archivo guardado.')


class AdminIntercambio:
    def import_file(self):
        super().import_file()
        self.refresh_companies()


class OfficeIntercambio:
    def import_file(self, path=None):
        if self.pid is None:
            self.notice('Importar', 'Crea o selecciona primero una carpeta de mes.')
            return
        if not self.open_period():
            return
        p = path or filedialog.askopenfilename(filetypes=[('Excel', '*.xlsx')])
        if not p:
            return

        def work():
            if tpl.is_template(p):
                if not messagebox.askyesno(
                    'Importar plantilla',
                    f'¿Importar o actualizar registros en {self.period.get()}? No se sobrescribirán asistencias diferentes.'
                ):
                    return
                counts = tpl.import_template(self.c, p, self.pid)
                confirmation = 'Filas procesadas:\n' + '\n'.join(f'{k}: {v}' for k, v in counts.items())
            else:
                from importer import inspect, importar
                w, s, rows = inspect(p)
                imgs = sum((len(x._images) for x in w if x.title not in ('CUMPLEAÑOS', 'Hoja14')))
                if not messagebox.askyesno('Excel original', (
                    f"{len(rows)} vínculos, {imgs} imágenes.\nHoja: {s.title}\nEncabezado: {s['A4'].value}"
                    f'\nDestino: {self.period.get()}\n¿Confirmas?'
                )):
                    return
                n = importar(self.c, p, self.pid)
                confirmation = f'{n} vínculos importados. Revisa documentos y reglas.'
            self.refresh_companies()
            self.show(self.module)
            self.notice('Importación', confirmation)
        self.safe(work)

    def export_template(self):
        if self.pid is None:
            self.notice('Plantilla', 'Selecciona un mes.')
            return
        p = filedialog.asksaveasfilename(
            defaultextension='.xlsx',
            initialfile=f"Plantilla_{self.year}_{self.period.get().split(' / ')[-1]}.xlsx",
            filetypes=[('Excel', '*.xlsx')]
        )
        if p:
            self.safe(lambda: (
                tpl.export_template(self.c, self.pid, p),
                self.notice('Plantilla', 'Excel guardado. Contiene datos personales; mantenlo protegido.')
            ))
