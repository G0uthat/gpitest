"""Presentación: reportes."""
from tkinter import filedialog, messagebox


class AdminReportes:
    def render_reports(self):
        return self._render_payroll('Reportes')

    def export_pdf(self):
        p = filedialog.asksaveasfilename(defaultextension='.pdf', filetypes=[('PDF', '*.pdf')])
        if not p:
            return

        def work():
            from reportlab.lib import colors
            from reportlab.lib.pagesizes import A4, landscape
            from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
            from reportlab.lib.styles import getSampleStyleSheet
            from xml.sax.saxutils import escape
            cols = list(self.tree['columns'])
            rows = [list(self.tree.item(i, 'values')) for i in self.tree.get_children()]
            styles = getSampleStyleSheet()
            style = styles['BodyText']
            style.fontSize = 7
            style.leading = 9
            head = styles['Heading4']
            head.fontSize = 7
            head.textColor = colors.white
            cells = [
                [Paragraph(escape(str(x)), head if idx == 0 else style) for x in line] for idx,
                line in enumerate([cols] + rows)
            ]
            doc = SimpleDocTemplate(p, pagesize=landscape(A4), leftMargin=26, rightMargin=26, topMargin=24, bottomMargin=24)
            t = Table(cells, colWidths=[doc.width / len(cols)] * len(cols), repeatRows=1)
            t.setStyle(TableStyle([
                ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#17324a')),
                ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#edf3f7')]),
                ('GRID', (0, 0), (-1, -1), 0.25, colors.HexColor('#cbd5e1')),
                ('VALIGN', (0, 0), (-1, -1), 'TOP')
            ]))
            doc.build([
                Paragraph('GPI &amp; ERCON | ' + escape(self.module), styles['Title']),
                Paragraph(escape(self.period.get() + ' · ' + self.emp.get()), styles['Normal']),
                Spacer(1, 12),
                t
            ])
            self.notice('Exportación', 'PDF guardado')
        self.safe(work)
