"""Presentación: papelera."""
from tkinter import messagebox, ttk
from ui.kit import Toast
from ui.papelera_datos import LABELS, trash_entries
from storage import audit
import services as svc


class BasePapelera:
    def trash_pay(self):
        if not self.open_period() or not messagebox.askyesno('Papelera', '¿Retirar registros seleccionados del periodo?'):
            return
        with self.c:
            for i in self.tree.selection():
                self.c.execute('UPDATE pagos SET eliminado=1 WHERE id=? AND periodo=?', (i, self.pid))
                audit(self.c, 'Papelera', i)
        self.show(self.module)

    def restore(self):
        i = self.selected()
        if not i:
            return
        r = self.pay(i)
        if not self.editable(r):
            return
        with self.c:
            self.c.execute('UPDATE pagos SET eliminado=0 WHERE id=?', (i,))
            audit(self.c, 'Recuperar', i)
        self.show(self.module)

    def _render_base_papelera(self):
        self.btn('Recuperar registro', self.restore)
        self.table(['Persona', 'Empresa', 'Periodo'], [300, 130, 120])
        for r in self.c.execute((
            'SELECT p.id,t.nombres,t.apellidos,p.empresa,q.mes,q.anio FROM pagos p JOIN personal t ON '
            'p.persona=t.id JOIN periodos q ON p.periodo=q.id WHERE p.eliminado=1'
        )):
            self.tree.insert(
                '',
                'end',
                iid=r['id'],
                values=(r['apellidos'] + ' ' + r['nombres'], r['empresa'], f"{r['mes']} {r['anio']}")
            )
        return


class AdminPapelera:
    def trash(self, table):
        ids = list(self.tree.selection())
        if not ids or not messagebox.askyesno('Papelera', f'¿Retirar {len(ids)} elementos? Podrás recuperarlos desde Papelera.'):
            return
        removed = []
        for key in ids:
            try:
                svc.delete_item(self.c, table, key)
                removed.append((table, key))
            except Exception:
                messagebox.showerror('No se pudo retirar', 'Comprueba que el periodo esté abierto y que no existan pagos dependientes. Los elementos ya retirados se pueden recuperar.', parent=self)
                break
        if removed:
            self._recent_trash = removed
        self.show(self.module)
        if removed:
            self.notice('Papelera', f'{len(removed)} elemento(s) retirados. Puedes recuperarlos o usar Deshacer.')
            Toast(self).show('Enviado a Papelera')

    def trash_pay(self):
        self.trash('pagos')

    def _recover(self, items):
        recovered = []
        for table, key in items:
            if table not in LABELS:
                continue
            try:
                row = self.c.execute(f'SELECT eliminado FROM {table} WHERE id=?', (key,)).fetchone()
                if row and row['eliminado']:
                    svc.delete_item(self.c, table, key, True)
                if row:
                    recovered.append((table, key))
            except Exception:
                messagebox.showerror('No se pudo recuperar', 'Reabre el periodo o el pago correspondiente si está cerrado o confirmado; vuelve a intentarlo desde Papelera.', parent=self)
                break
        self._recent_trash = [item for item in getattr(self, '_recent_trash', []) if item not in recovered]
        self.refresh_periods()
        self.show(self.module)
        if recovered:
            self.notice('Papelera', f'{len(recovered)} elemento(s) recuperados.')
            Toast(self).show('Recuperación completada')

    def undo_trash(self):
        items = list(getattr(self, '_recent_trash', []))
        if items:
            self._recover(items)

    def restore_item(self):
        selected = self.tree.selection()
        if selected:
            self._recover([tuple(key.split(':', 1)) for key in selected])

    def _render_papelera(self):
        ttk.Label(self.body, text='Registros retirados de todos los periodos. Recuperarlos no borra el historial.',
                  style='Muted.TLabel', wraplength=580).pack(anchor='w', pady=(0, 8))
        restore = self.btn('Recuperar', self.restore_item)
        restore.state(['disabled'])
        if getattr(self, '_recent_trash', None):
            self.btn('Deshacer', self.undo_trash)
        self.table(['Tipo', 'Persona / descripción', 'Periodo', 'Fecha de retiro (UTC)'], [130, 310, 120, 168])
        entries = trash_entries(self.c)
        for index, row in enumerate(entries):
            self.tree.insert('', 'end', iid=row.key,
                             values=(row.kind, row.description, row.period, row.deleted_at),
                             tags=('alt',) if index % 2 else ())
        self.tree.bind('<<TreeviewSelect>>', lambda _: restore.state(['!disabled' if self.tree.selection() else 'disabled']))
        if not entries:
            ttk.Label(self.body, text='La Papelera está vacía. Los registros retirados aparecerán aquí.',
                      style='Muted.TLabel', wraplength=540).pack(anchor='w', pady=8)
