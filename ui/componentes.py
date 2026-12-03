"""Presentación: componentes."""
from tkinter import ttk
from motor import dec


class BaseComponentes:
    def btn(self, t, fn):
        from ui.kit import FlowBar
        flow = getattr(self.bar, '_flow', None)
        if flow is None:
            flow = self.bar._flow = FlowBar(self.bar)
            flow.pack(side='top', fill='x')
        return flow.add(t, fn)

    def table(self, cols, widths):
        frame = ttk.Frame(self.body)
        frame.pack(fill='both', expand=True)
        self.tree = ttk.Treeview(frame, columns=cols, show='headings', selectmode='extended')
        y = ttk.Scrollbar(frame, orient='vertical', command=self.tree.yview)
        x = ttk.Scrollbar(frame, orient='horizontal', command=self.tree.xview)
        self.tree.configure(yscrollcommand=y.set, xscrollcommand=x.set)
        y.pack(side='right', fill='y')
        x.pack(side='bottom', fill='x')
        self.tree.pack(fill='both', expand=True)
        self.tree.tag_configure('alt', background=self.palette.button)
        for col, w in zip(cols, widths):
            self.tree.heading(col, text=col, command=lambda c=col: self.sort(c))
            self.tree.column(col, width=w, minwidth=65, stretch=False)

    def sort(self, col):
        tree = self.tree
        prior, descending = getattr(tree, '_sort_state', (None, False))
        descending = not descending if prior == col else False
        tree._sort_state = (col, descending)
        pairs = [(tree.set(k, col), k) for k in tree.get_children()]
        try:
            pairs.sort(key=lambda p: dec(p[0]), reverse=descending)
        except (ValueError, ArithmeticError):
            pairs.sort(key=lambda p: p[0].casefold(), reverse=descending)
        for i, (_, k) in enumerate(pairs):
            tree.move(k, '', i)
        for heading in tree['columns']:
            arrow = (' ↓' if descending else ' ↑') if heading == col else ''
            tree.heading(heading, text=heading + arrow)

    def selected(self):
        s = self.tree.selection()
        return s[0] if s else None

    def form(self, title, fields):
        from ui.formularios import typed_form
        return typed_form(self, title, fields)
