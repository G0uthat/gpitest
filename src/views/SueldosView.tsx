import React, { useMemo, useRef, useState, useEffect } from 'react';
import {
  Banknote,
  Calculator,
  Check,
  ChevronDown,
  Columns,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  ImagePlus,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import { MONTHS } from '../types';
import type { PayLink, PaymentReceipt } from '../types';
import {
  ALL_PAYROLL_COLUMNS,
  DEFAULT_PAYROLL_COLUMNS,
  useApp,
} from '../store';
import {
  addAdjustment,
  addAudit,
  attachPaymentReceipt,
  computePaymentActions,
  deleteOrRestoreItem,
  getPaymentReceipt,
  getWritablePay,
  uid,
} from '../services';
import { dec, formatMoney, moneyStr } from '../motor';
import {
  exportTableCsv,
  exportTablePdf,
  exportTableXlsx,
  exportTemplateV3,
} from '../excel';
import { Button, Modal, PageHelpButton, StatusBadge } from '../components/UI';
import { CompanyLogo, KNOWN_COMPANIES } from '../components/CompanyLogo';
import { MonthlyWorkerSelect } from '../components/WorkerLinkSelect';

type QuickTab = 'all' | 'review' | 'ready' | 'paid' | 'missing';

export function SueldosView({
  mode = 'Sueldos',
  onOpenImport,
  onOpenExport,
  onCalculate,
  onOpenPersonProfile,
}: {
  mode?: 'Sueldos' | 'Historial' | 'Reportes';
  onOpenImport: () => void;
  onOpenExport: () => void;
  onCalculate: (payId: string, relation?: { origen: string; total_acordado: string } | null) => void;
  onOpenPersonProfile: (personId: string) => void;
}) {
  const {
    db,
    mutate,
    company,
    pid,
    payrollColumns,
    setPayrollColumns,
    selectedPayId,
    setSelectedPayId,
    setReviewPayId,
    setReviewQueue,
    recentTrash,
    setRecentTrash,
    confirm,
    toast,
    alertError,
    notify,
    requestWorkerAuth,
    recordWorkerLog,
  } = useApp();

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [quickTab, setQuickTab] = useState<QuickTab>('all');
  const [search, setSearch] = useState('');
  const [filterProject, setFilterProject] = useState('Todos');
  const [filterRegime, setFilterRegime] = useState('Todos');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDesc, setSortDesc] = useState(false);

  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [colsMenuOpen, setColsMenuOpen] = useState(false);
  const menusRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  const [quickField, setQuickField] = useState<'proyecto' | 'cargo' | 'sueldo'>('proyecto');
  const [quickValue, setQuickValue] = useState('');
  const [quickError, setQuickError] = useState('');

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [detailModalPay, setDetailModalPay] = useState<PayLink | null>(null);
  const [combinedModalPay, setCombinedModalPay] = useState<PayLink | null>(null);

  const [payConfirmOpen, setPayConfirmOpen] = useState(false);
  const [payReceiptDraft, setPayReceiptDraft] = useState<PaymentReceipt | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<{ title: string; receipt: PaymentReceipt } | null>(null);
  const receiptFileRef = useRef<HTMLInputElement>(null);
  const receiptTargetModeRef = useRef<'draft' | 'single'>('single');

  const [adelantoOpen, setAdelantoOpen] = useState(false);
  const [adelantoForm, setAdelantoForm] = useState({
    fecha: '',
    concepto: 'Adelanto',
    monto: '',
    nota: '',
  });

  const [newForm, setNewForm] = useState({
    apellidos: '',
    nombres: '',
    dni: '',
    empresa: 'GPI',
    regimen: 'Planilla',
    cargo: '',
    proyecto: '',
    sueldo: '',
    estado_laboral: 'Activo',
  });
  const [editForm, setEditForm] = useState({
    empresa: '',
    regimen: '',
    cargo: '',
    proyecto: '',
    sueldo: '',
    estado_laboral: '',
  });
  const [combinedOriginIdx, setCombinedOriginIdx] = useState(0);
  const [combinedTotal, setCombinedTotal] = useState('');

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menusRef.current && !menusRef.current.contains(target)) {
        setExportMenuOpen(false);
        setColsMenuOpen(false);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(target)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  useEffect(() => {
    if (selectedPayId && !selectedIds.includes(selectedPayId)) {
      setSelectedIds([selectedPayId]);
    }
  }, [selectedPayId]);

  useEffect(() => {
    if (!selectedPayId) {
      setSelectedIds([]);
      return;
    }
    const match = db.pays.find((p) => p.id === selectedPayId && !p.eliminado);
    if (!match || (mode !== 'Historial' && match.periodo !== pid)) {
      setSelectedIds([]);
    }
  }, [pid, mode]);

  const currentPeriod = db.periods.find((p) => p.id === pid && !p.eliminado) || null;
  const opened = Boolean(currentPeriod && !currentPeriod.cerrado);
  const isAllPeriods = mode === 'Historial';

  const baseRows = useMemo(() => {
    return db.pays
      .filter((p) => {
        if (p.eliminado) return false;
        const per = db.periods.find((q) => q.id === p.periodo && !q.eliminado);
        if (!per) return false;
        if (!isAllPeriods && p.periodo !== pid) return false;
        if (company !== 'Todas' && p.empresa !== company) return false;
        return true;
      })
      .map((p) => {
        const person = db.people.find((t) => t.id === p.persona);
        const per = db.periods.find((q) => q.id === p.periodo);
        return {
          pay: p,
          apellidos: person?.apellidos || '',
          nombres: person?.nombres || '',
          dni: person?.dni || '',
          periodLabel: per ? `${per.mes} ${per.anio}` : '',
        };
      })
      .sort((a, b) =>
        `${a.apellidos} ${a.nombres} ${a.pay.regimen}`.localeCompare(
          `${b.apellidos} ${b.nombres} ${b.pay.regimen}`
        )
      );
  }, [db, pid, company, isAllPeriods]);

  const tabCounts = useMemo(() => {
    const isPaid = (p: PayLink) => (p.estado || '').toUpperCase() === 'PAGADO';
    const hasAmt = (p: PayLink) => p.monto !== '' && p.monto !== null;
    return {
      all: baseRows.length,
      review: baseRows.filter((r) => !r.pay.importe_validado || !hasAmt(r.pay)).length,
      ready: baseRows.filter((r) => !isPaid(r.pay) && Boolean(r.pay.importe_validado) && hasAmt(r.pay)).length,
      paid: baseRows.filter((r) => isPaid(r.pay)).length,
      missing: baseRows.filter((r) => !hasAmt(r.pay)).length,
    };
  }, [baseRows]);

  const projectOptions = useMemo(
    () => ['Todos', ...Array.from(new Set(baseRows.map((r) => r.pay.proyecto).filter(Boolean))).sort()],
    [baseRows]
  );
  const regimeOptions = useMemo(
    () => ['Todos', ...Array.from(new Set(baseRows.map((r) => r.pay.regimen).filter(Boolean))).sort()],
    [baseRows]
  );

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const isPaid = (p: PayLink) => (p.estado || '').toUpperCase() === 'PAGADO';
    const hasAmt = (p: PayLink) => p.monto !== '' && p.monto !== null;

    const filtered = baseRows.filter((item) => {
      if (quickTab === 'review' && (item.pay.importe_validado && hasAmt(item.pay))) return false;
      if (quickTab === 'ready' && (isPaid(item.pay) || !item.pay.importe_validado || !hasAmt(item.pay))) return false;
      if (quickTab === 'paid' && !isPaid(item.pay)) return false;
      if (quickTab === 'missing' && hasAmt(item.pay)) return false;

      if (filterProject !== 'Todos' && item.pay.proyecto !== filterProject) return false;
      if (filterRegime !== 'Todos' && item.pay.regimen !== filterRegime) return false;
      if (q) {
        const hay = [
          item.apellidos,
          item.nombres,
          item.pay.empresa,
          item.pay.regimen,
          item.pay.proyecto,
          item.pay.cargo,
          item.pay.estado,
          item.periodLabel,
          item.dni,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!sortCol) return filtered;
    return [...filtered].sort((a, b) => {
      const getVal = (it: typeof a): string | number => {
        switch (sortCol) {
          case 'Apellidos': return it.apellidos;
          case 'Nombres': return it.nombres;
          case 'Empresa': return it.pay.empresa;
          case 'Régimen': return it.pay.regimen;
          case 'Proyecto': return it.pay.proyecto;
          case 'Sueldo': return dec(it.pay.sueldo);
          case 'Descuento': return dec(it.pay.descuento);
          case 'Adicional': return dec(it.pay.extra);
          case 'A pagar': return dec(it.pay.monto);
          case 'Estado': return it.pay.estado;
          case 'Validación': return it.pay.importe_validado ? 'Validado' : 'Por revisar';
          case 'Periodo': return it.periodLabel;
          case 'Cargo': return it.pay.cargo;
          case 'Estado laboral': return it.pay.estado_laboral;
          case 'DNI': return it.dni;
          default: return '';
        }
      };
      const va = getVal(a);
      const vb = getVal(b);
      const cmp =
        typeof va === 'number' && typeof vb === 'number'
          ? va - vb
          : String(va).localeCompare(String(vb));
      return sortDesc ? -cmp : cmp;
    });
  }, [baseRows, quickTab, filterProject, filterRegime, search, sortCol, sortDesc]);

  const selectedPayRows = visibleRows
    .filter((r) => selectedIds.includes(r.pay.id))
    .map((r) => r.pay);
  const singleSelected = selectedPayRows.length === 1 ? selectedPayRows[0] : null;
  const singlePerson = singleSelected
    ? db.people.find((t) => t.id === singleSelected.persona)
    : null;
  const singleReceipt = singleSelected ? getPaymentReceipt(singleSelected) : null;
  const singleAdelantos = useMemo(() => {
    if (!singleSelected) return { count: 0, total: 0 };
    const rows = db.adjustments.filter(
      (a) =>
        !a.eliminado &&
        a.pago === singleSelected.id &&
        (a.tipo === 'Adelanto' || (a.tipo === 'Descuento fijo' && /adelanto/i.test(a.concepto)))
    );
    return {
      count: rows.length,
      total: rows.reduce((acc, a) => acc + dec(a.cantidad), 0),
    };
  }, [db.adjustments, singleSelected]);

  const enabled = computePaymentActions(selectedPayRows, opened, pid);

  useEffect(() => {
    if (singleSelected) {
      setQuickValue(singleSelected[quickField] || '');
      setQuickError('');
    }
  }, [singleSelected?.id, quickField]);

  const totalNet = visibleRows.reduce((acc, r) => acc + dec(r.pay.monto), 0);

  const cellValue = (item: (typeof visibleRows)[number], col: string): string => {
    const p = item.pay;
    switch (col) {
      case 'Apellidos': return item.apellidos;
      case 'Nombres': return item.nombres;
      case 'Empresa': return p.empresa;
      case 'Régimen': return p.regimen;
      case 'Proyecto': return p.proyecto;
      case 'Sueldo': return p.sueldo !== '' ? moneyStr(p.sueldo) : '—';
      case 'Descuento': return p.descuento !== '' ? moneyStr(p.descuento) : '0.00';
      case 'Adicional': return p.extra !== '' ? moneyStr(p.extra) : '0.00';
      case 'A pagar': return p.monto !== '' ? moneyStr(p.monto) : '—';
      case 'Estado': return p.estado;
      case 'Validación': return p.importe_validado ? 'Validado' : 'Por revisar';
      case 'Periodo': return item.periodLabel;
      case 'Cargo': return p.cargo;
      case 'Estado laboral': return p.estado_laboral;
      case 'DNI': return item.dni ? `••••${item.dni.slice(-4)}` : '—';
      default: return '';
    }
  };

  const visibleColumns =
    mode === 'Sueldos' ? payrollColumns : ALL_PAYROLL_COLUMNS.slice(0, 12);

  const handleSort = (col: string) => {
    if (sortCol === col) setSortDesc((d) => !d);
    else {
      setSortCol(col);
      setSortDesc(false);
    }
  };

  const toggleCheck = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleRowClick = (id: string, e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey) {
      toggleCheck(id);
    } else {
      setSelectedIds([id]);
      setSelectedPayId(id);
    }
  };

  const handleCreateLink = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (!pid || !opened) throw new Error('Selecciona un periodo abierto.');
      if (
        !newForm.nombres.trim() ||
        !newForm.apellidos.trim() ||
        !newForm.empresa.trim() ||
        !newForm.regimen.trim() ||
        newForm.sueldo === '' ||
        dec(newForm.sueldo) < 0
      ) {
        throw new Error('Completa nombre, empresa, régimen y sueldo válido');
      }
      const fullName = `${newForm.apellidos.trim()} ${newForm.nombres.trim()}`.trim();
      const cleanSueldo = moneyStr(newForm.sueldo);

      requestWorkerAuth(
        `Crear vínculo ${newForm.empresa.trim()} (${newForm.regimen.trim()}) para ${fullName}`,
        async () => {
          let createdPersonId = '';
          mutate((d) => {
            let person = d.people.find(
              (p) =>
                newForm.dni.trim() &&
                p.dni === newForm.dni.trim() &&
                p.apellidos.toLowerCase() === newForm.apellidos.trim().toLowerCase() &&
                p.nombres.toLowerCase() === newForm.nombres.trim().toLowerCase()
            );
            if (!person) {
              person = {
                id: uid(),
                dni: newForm.dni.trim(),
                apellidos: newForm.apellidos.trim(),
                nombres: newForm.nombres.trim(),
              };
              d.people.push(person);
            }
            createdPersonId = person.id;
            const id = uid();
            d.pays.push({
              id,
              periodo: pid,
              persona: person.id,
              empresa: newForm.empresa.trim(),
              regimen: newForm.regimen.trim(),
              cargo: newForm.cargo.trim(),
              proyecto: newForm.proyecto.trim(),
              sueldo: cleanSueldo,
              descuento: '0',
              extra: '0',
              monto: '',
              estado: 'Pendiente',
              datos: '{}',
              regla: '',
              eliminado: 0,
              vinculo: id,
              condicion: '',
              estado_laboral: newForm.estado_laboral.trim() || 'Activo',
              importe_validado: 0,
            });
            addAudit(d, 'Crear vínculo', id);
          });
          await recordWorkerLog({
            accion: 'Crear vínculo salarial',
            trabajador: fullName,
            personaId: createdPersonId,
            categoria: 'sueldo',
            empresa: newForm.empresa.trim(),
            detalle: `${newForm.empresa.trim()} · ${newForm.regimen.trim()} · S/ ${cleanSueldo}`,
          });
          setNewModalOpen(false);
          toast('Vínculo creado');
        }
      );
    } catch (err) {
      alertError('Nuevo vínculo', err);
    }
  };

  const openEditModal = () => {
    if (!singleSelected) return;
    setEditForm({
      empresa: singleSelected.empresa,
      regimen: singleSelected.regimen,
      cargo: singleSelected.cargo,
      proyecto: singleSelected.proyecto,
      sueldo: singleSelected.sueldo,
      estado_laboral: singleSelected.estado_laboral,
    });
    setEditModalOpen(true);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!singleSelected) return;
    try {
      if (editForm.sueldo === '' || dec(editForm.sueldo) < 0) {
        throw new Error('Sueldo inválido');
      }
      const targetPayId = singleSelected.id;
      const targetPersonId = singleSelected.persona;
      const fullName = singlePerson
        ? `${singlePerson.apellidos} ${singlePerson.nombres}`.trim()
        : 'Trabajador';
      const cleanSueldo = moneyStr(editForm.sueldo);
      const diffs: string[] = [];
      if (singleSelected.empresa !== editForm.empresa.trim()) {
        diffs.push(`Empresa: ${singleSelected.empresa} → ${editForm.empresa.trim()}`);
      }
      if (singleSelected.regimen !== editForm.regimen.trim()) {
        diffs.push(`Régimen: ${singleSelected.regimen} → ${editForm.regimen.trim()}`);
      }
      if (moneyStr(singleSelected.sueldo || '0') !== cleanSueldo) {
        diffs.push(`Sueldo: S/ ${moneyStr(singleSelected.sueldo || '0')} → S/ ${cleanSueldo}`);
      }
      if ((singleSelected.cargo || '') !== editForm.cargo.trim()) {
        diffs.push(`Cargo: ${singleSelected.cargo || '—'} → ${editForm.cargo.trim() || '—'}`);
      }
      if ((singleSelected.proyecto || '') !== editForm.proyecto.trim()) {
        diffs.push(`Proyecto: ${singleSelected.proyecto || '—'} → ${editForm.proyecto.trim() || '—'}`);
      }

      requestWorkerAuth(`Editar vínculo de ${fullName}`, async () => {
        mutate((d) => {
          const pay = getWritablePay(d, targetPayId);
          pay.empresa = editForm.empresa.trim();
          pay.regimen = editForm.regimen.trim();
          pay.cargo = editForm.cargo.trim();
          pay.proyecto = editForm.proyecto.trim();
          pay.sueldo = cleanSueldo;
          pay.estado_laboral = editForm.estado_laboral.trim();
          pay.importe_validado = 0;
          addAudit(d, 'Editar vínculo', pay.id);
        });
        await recordWorkerLog({
          accion: 'Editar vínculo salarial',
          trabajador: fullName,
          personaId: targetPersonId,
          categoria: 'sueldo',
          empresa: editForm.empresa.trim(),
          detalle:
            diffs.join(' · ') ||
            `${editForm.empresa.trim()} · ${editForm.regimen.trim()} · S/ ${cleanSueldo}`,
        });
        setEditModalOpen(false);
        toast('Vínculo actualizado (importe por validar)');
      });
    } catch (err) {
      alertError('Editar vínculo', err);
    }
  };

  const handleSaveQuick = () => {
    if (!singleSelected || !enabled.Editar) return;
    if (quickField === 'sueldo') {
      try {
        if (!quickValue || dec(quickValue) < 0) throw new Error();
      } catch {
        setQuickError('Escribe un sueldo válido, mayor o igual a cero.');
        return;
      }
    }
    if (quickValue === (singleSelected[quickField] || '')) return;
    const targetPayId = singleSelected.id;
    const targetPersonId = singleSelected.persona;
    const fullName = singlePerson
      ? `${singlePerson.apellidos} ${singlePerson.nombres}`.trim()
      : 'Trabajador';
    const prevVal =
      quickField === 'sueldo'
        ? `S/ ${moneyStr(singleSelected.sueldo || '0')}`
        : singleSelected[quickField] || '—';
    const nextVal = quickField === 'sueldo' ? moneyStr(quickValue) : quickValue;
    const nextDisplay = quickField === 'sueldo' ? `S/ ${nextVal}` : nextVal || '—';
    const emp = singleSelected.empresa;

    requestWorkerAuth(
      `Modificar ${quickField} de ${fullName} (importe pasará a Por revisar)`,
      async () => {
        try {
          mutate((d) => {
            const p = getWritablePay(d, targetPayId);
            p[quickField] = nextVal;
            p.importe_validado = 0;
            addAudit(d, 'Editar vínculo', p.id);
          });
          await recordWorkerLog({
            accion: `Editar ${quickField} de trabajador`,
            trabajador: fullName,
            personaId: targetPersonId,
            categoria: 'sueldo',
            empresa: emp,
            detalle: `${emp} · ${quickField}: ${prevVal} → ${nextDisplay}`,
          });
          toast('Cambio guardado');
          notify('Cambio guardado. Importe por validar.');
        } catch (err) {
          alertError('Edición rápida', err);
        }
      }
    );
  };

  const handleValidateHistorical = () => {
    if (!singleSelected || !enabled['Validar histórico']) return;
    const fullName = singlePerson
      ? `${singlePerson.apellidos} ${singlePerson.nombres}`.trim()
      : 'Trabajador';
    confirm({
      title: 'Validar importe',
      message: `¿Confirmas el importe histórico de ${formatMoney(singleSelected.monto)} sin recalcular?`,
      onConfirm: () => {
        try {
          mutate((d) => {
            const p = getWritablePay(d, singleSelected.id);
            p.importe_validado = 1;
            addAudit(d, 'Validación manual histórica', p.id);
          });
          void recordWorkerLog({
            accion: 'Validar importe histórico',
            trabajador: fullName,
            personaId: singleSelected.persona,
            categoria: 'sueldo',
            empresa: singleSelected.empresa,
            detalle: `${singleSelected.empresa} (${singleSelected.regimen}) · Neto: ${formatMoney(singleSelected.monto)}`,
          });
          toast('Importe histórico validado');
        } catch (err) {
          alertError('Validar importe', err);
        }
      },
    });
  };

  const defaultPeriodDate = () => {
    if (!currentPeriod) return new Date().toISOString().slice(0, 10);
    const mIdx = Math.max(1, MONTHS.indexOf(currentPeriod.mes as (typeof MONTHS)[number]) + 1);
    const today = new Date();
    const day =
      today.getFullYear() === currentPeriod.anio && today.getMonth() + 1 === mIdx
        ? String(today.getDate()).padStart(2, '0')
        : '15';
    return `${currentPeriod.anio}-${String(mIdx).padStart(2, '0')}-${day}`;
  };

  const triggerReceiptPicker = (mode: 'draft' | 'single') => {
    receiptTargetModeRef.current = mode;
    if (receiptFileRef.current) {
      receiptFileRef.current.value = '';
      receiptFileRef.current.click();
    }
  };

  const handleReceiptFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast('Selecciona un archivo de imagen válido (PNG, JPG o WEBP)', 'danger');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast('La imagen supera el límite de 10 MB', 'danger');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        toast('No se pudo leer la imagen seleccionada', 'danger');
        return;
      }
      const receipt: PaymentReceipt = {
        nombre: file.name,
        dataUrl,
        fecha: new Date().toISOString(),
      };
      if (receiptTargetModeRef.current === 'draft') {
        setPayReceiptDraft(receipt);
      } else if (singleSelected) {
        try {
          mutate((d) => {
            attachPaymentReceipt(d, singleSelected.id, receipt);
          });
          toast('Comprobante de pago adjuntado');
        } catch (err) {
          alertError('Adjuntar comprobante', err);
        }
      }
    };
    reader.onerror = () => toast('No se pudo cargar la imagen', 'danger');
    reader.readAsDataURL(file);
  };

  const handleRemoveSingleReceipt = () => {
    if (!singleSelected) return;
    confirm({
      title: 'Quitar comprobante',
      message: '¿Deseas retirar la imagen del comprobante de este pago?',
      danger: true,
      onConfirm: () => {
        try {
          mutate((d) => {
            attachPaymentReceipt(d, singleSelected.id, null);
          });
          toast('Comprobante retirado');
        } catch (err) {
          alertError('Quitar comprobante', err);
        }
      },
    });
  };

  const handleMarkPaid = () => {
    if (!enabled['Marcar pagado']) return;
    setPayReceiptDraft(singleSelected ? getPaymentReceipt(singleSelected) : null);
    setPayConfirmOpen(true);
  };

  const confirmMarkPaid = () => {
    if (!enabled['Marcar pagado']) return;
    const targets = [...selectedPayRows];
    try {
      mutate((d) => {
        for (const row of targets) {
          const p = getWritablePay(d, row.id);
          if (p.periodo !== pid || !p.importe_validado || p.monto === '') {
            throw new Error('Todos los importes seleccionados deben estar validados');
          }
          if (payReceiptDraft) {
            attachPaymentReceipt(d, p.id, payReceiptDraft);
          }
          p.estado = 'PAGADO';
          addAudit(d, 'Pago confirmado', p.id);
        }
      });
      for (const row of targets) {
        const per = db.people.find((x) => x.id === row.persona);
        const fullName = per ? `${per.apellidos} ${per.nombres}`.trim() : row.persona;
        void recordWorkerLog({
          accion: 'Confirmar pago de sueldo',
          trabajador: fullName,
          personaId: row.persona,
          categoria: 'sueldo',
          empresa: row.empresa,
          detalle: `${row.empresa} (${row.regimen}) · Pagado: ${formatMoney(row.monto)}${payReceiptDraft ? ' · Con comprobante adjunto' : ''}`,
        });
      }
      setPayConfirmOpen(false);
      setPayReceiptDraft(null);
      toast('Pago marcado (no realiza transferencias)');
    } catch (err) {
      alertError('Marcar pagado', err);
    }
  };

  const openAdelantoModal = () => {
    if (!singleSelected || !opened || (singleSelected.estado || '').toUpperCase() === 'PAGADO') return;
    setAdelantoForm({
      fecha: defaultPeriodDate(),
      concepto: 'Adelanto',
      monto: '',
      nota: '',
    });
    setAdelantoOpen(true);
  };

  const handleSaveAdelanto = (e: React.FormEvent) => {
    e.preventDefault();
    if (!singleSelected) return;
    try {
      if (!adelantoForm.monto.trim() || dec(adelantoForm.monto) <= 0) {
        throw new Error('Ingresa un monto de adelanto mayor a cero');
      }
      mutate((d) => {
        addAdjustment(d, {
          payId: singleSelected.id,
          date: adelantoForm.fecha.trim(),
          kind: 'Adelanto',
          concept: adelantoForm.concepto.trim() || 'Adelanto',
          qty: adelantoForm.monto.trim(),
          note: adelantoForm.nota.trim(),
        });
      });
      const fullName = singlePerson
        ? `${singlePerson.apellidos} ${singlePerson.nombres}`.trim()
        : singleSelected.persona;
      void recordWorkerLog({
        accion: 'Registrar adelanto de sueldo',
        trabajador: fullName,
        personaId: singleSelected.persona,
        categoria: 'sueldo',
        empresa: singleSelected.empresa,
        detalle: `${adelantoForm.fecha.trim()} · ${adelantoForm.concepto.trim() || 'Adelanto'} · S/ ${moneyStr(adelantoForm.monto)}${adelantoForm.nota.trim() ? ` · Nota: ${adelantoForm.nota.trim()}` : ''}`,
      });
      setAdelantoOpen(false);
      toast('Adelanto registrado. Recuerda recalcular el pago para actualizar el neto.');
    } catch (err) {
      alertError('Registrar adelanto', err);
    }
  };

  const handleReopenPay = () => {
    if (!singleSelected || !enabled['Reabrir pago']) return;
    const fullName = singlePerson
      ? `${singlePerson.apellidos} ${singlePerson.nombres}`.trim()
      : singleSelected.persona;
    confirm({
      title: 'Reabrir pago',
      message: '¿Cambiar estado de pago a Pendiente?',
      onConfirm: () => {
        try {
          mutate((d) => {
            const p = d.pays.find((x) => x.id === singleSelected.id);
            if (p) {
              p.estado = 'Pendiente';
              addAudit(d, 'Reabrir pago', p.id);
            }
          });
          void recordWorkerLog({
            accion: 'Reabrir pago confirmado',
            trabajador: fullName,
            personaId: singleSelected.persona,
            categoria: 'sueldo',
            empresa: singleSelected.empresa,
            detalle: `${singleSelected.empresa} (${singleSelected.regimen}) · PAGADO → Pendiente`,
          });
          toast('Pago reabierto');
        } catch (err) {
          alertError('Reabrir pago', err);
        }
      },
    });
  };

  const handleTrash = () => {
    if (!enabled.Papelera) return;
    const targets = [...selectedPayRows];
    requestWorkerAuth(
      `Retirar ${targets.length} vínculo(s) salarial(es) a Papelera`,
      async (reason) => {
        try {
          const removed: { table: 'pagos'; id: string }[] = [];
          mutate((d) => {
            for (const row of targets) {
              deleteOrRestoreItem(d, 'pagos', row.id, false);
              removed.push({ table: 'pagos', id: row.id });
              addAudit(
                d,
                'Retirar vínculo salarial',
                `${row.empresa} (${row.regimen})${reason ? ` · Motivo: ${reason}` : ''}`
              );
            }
          });
          for (const row of targets) {
            const per = db.people.find((x) => x.id === row.persona);
            const fullName = per ? `${per.apellidos} ${per.nombres}`.trim() : row.persona;
            await recordWorkerLog({
              accion: 'Retirar vínculo salarial',
              trabajador: fullName,
              personaId: row.persona,
              categoria: 'sueldo',
              empresa: row.empresa,
              motivo: reason || '',
              detalle: `${row.empresa} · ${row.regimen} · S/ ${row.sueldo || '0.00'}`,
            });
          }
          setRecentTrash(removed);
          setSelectedIds([]);
          toast('Enviado a Papelera y motivo registrado');
        } catch (err) {
          alertError('No se pudo retirar', err);
        }
      },
      {
        requireReason: true,
        reasonLabel: '¿Por qué retiras este pago / vínculo salarial?',
        reasonPlaceholder: 'Ej: Término de contrato, cambio de empresa, vínculo duplicado...',
      }
    );
  };

  const handleUndoTrash = () => {
    if (recentTrash.length === 0) return;
    try {
      mutate((d) => {
        for (const item of recentTrash) {
          deleteOrRestoreItem(d, item.table, item.id, true);
        }
      });
      setRecentTrash([]);
      toast('Recuperación completada');
    } catch (err) {
      alertError('Recuperar registros', err);
    }
  };

  const handleExport = (kind: 'xlsx' | 'csv' | 'pdf' | 'template') => {
    const headers = ALL_PAYROLL_COLUMNS;
    const rows = visibleRows.map((item) => headers.map((col) => cellValue(item, col)));
    const periodName = currentPeriod ? `${currentPeriod.mes}_${currentPeriod.anio}` : 'Todos';
    if (kind === 'xlsx') exportTableXlsx(`${mode}_${periodName}`, headers, rows);
    else if (kind === 'csv') exportTableCsv(`${mode}_${periodName}`, headers, rows);
    else if (kind === 'pdf') {
      exportTablePdf(
        mode,
        `${currentPeriod ? `${currentPeriod.anio} / ${currentPeriod.mes}` : 'Todos'} · ${company}`,
        headers,
        rows,
        `${mode}_${periodName}`
      );
    } else if (kind === 'template' && pid) {
      exportTemplateV3(db, pid);
    }
    toast('Exportación generada');
  };

  const combinedOptions = combinedModalPay
    ? db.pays.filter(
        (p) =>
          p.persona === combinedModalPay.persona &&
          p.periodo === combinedModalPay.periodo &&
          p.id !== combinedModalPay.id &&
          !p.eliminado &&
          p.importe_validado === 1 &&
          (p.estado || '').toUpperCase() === 'PAGADO'
      )
    : [];

  return (
    <div className="flex flex-col h-full min-h-0 gap-3">
      {/* Header Row */}
      <div ref={menusRef} className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[20px] font-semibold tracking-tight">{mode}</h1>
            <PageHelpButton moduleName={mode} />
          </div>
          <p className="text-[12.5px] text-[var(--muted)]">
            {mode === 'Sueldos'
              ? 'Selecciona un trabajador para calcular, validar o confirmar su pago.'
              : mode === 'Historial'
                ? 'Consulta histórica de vínculos y cálculos de todos los meses.'
                : 'Exporta la vista filtrada en Excel, CSV, PDF o Plantilla V3.'}
          </p>
        </div>

        <div data-tour="sueldos-header-actions" className="flex flex-wrap items-center gap-2">
          {mode === 'Sueldos' && (
            <>
              <Button disabled={!opened} onClick={onOpenImport}>
                <Upload className="w-3.5 h-3.5" />
                <span>Importar Excel</span>
              </Button>
              {opened&&<MonthlyWorkerSelect value="" onValue={setSelectedPayId}><option value="">Vincular personal existente...</option></MonthlyWorkerSelect>}
              <Button kind="primary" disabled={!opened} onClick={() => setNewModalOpen(true)}>
                <Plus className="w-3.5 h-3.5" />
                <span>Nuevo vínculo</span>
              </Button>

              {tabCounts.ready > 0 && opened && (
                <Button
                  size="sm"
                  onClick={() => {
                    const readyIds = baseRows
                      .filter(
                        (r) =>
                          (r.pay.estado || '').toUpperCase() !== 'PAGADO' &&
                          Boolean(r.pay.importe_validado) &&
                          r.pay.monto !== ''
                      )
                      .map((r) => r.pay.id);
                    setSelectedIds(readyIds);
                    setQuickTab('ready');
                  }}
                >
                  Seleccionar listos ({tabCounts.ready})
                </Button>
              )}

              {/* Exportar */}
              <div className="relative">
                <Button onClick={() => setExportMenuOpen((o) => !o)}>
                  <Download className="w-3.5 h-3.5" />
                  <span>Exportar</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </Button>
                {exportMenuOpen && (
                  <div className="absolute right-0 top-full mt-1 w-52 bg-[var(--surface)] border border-[var(--border-strong)] rounded-[6px] shadow-xl z-30 py-1 text-[12.5px]">
                    <button
                      type="button"
                      disabled={!pid}
                      onClick={() => {
                        setExportMenuOpen(false);
                        onOpenExport();
                      }}
                      className="w-full text-left px-3 py-1.5 hover:bg-[var(--hover)] font-medium text-[var(--primary)] disabled:opacity-40 cursor-pointer border-b border-[var(--border)]"
                    >
                      Exportar plano (.xlsx / .csv)...
                    </button>
                    {(
                      [
                        ['Tabla actual (.xlsx)', 'xlsx'],
                        ['Tabla actual (.csv)', 'csv'],
                        ['Tabla actual (PDF)', 'pdf'],
                        ['Plantilla V3', 'template'],
                      ] as const
                    ).map(([lbl, kind]) => (
                      <button
                        key={lbl}
                        type="button"
                        disabled={kind === 'template' && !pid}
                        onClick={() => {
                          setExportMenuOpen(false);
                          handleExport(kind);
                        }}
                        className="w-full text-left px-3 py-1.5 hover:bg-[var(--hover)] disabled:opacity-40 cursor-pointer"
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Columnas */}
              <div className="relative">
                <Button onClick={() => setColsMenuOpen((o) => !o)}>
                  <Columns className="w-3.5 h-3.5" />
                  <span>Columnas</span>
                </Button>
                {colsMenuOpen && (
                  <div className="absolute right-0 top-full mt-1 w-48 max-h-72 overflow-y-auto bg-[var(--surface)] border border-[var(--border-strong)] rounded-[6px] shadow-xl z-30 py-1 text-[12.5px]">
                    {ALL_PAYROLL_COLUMNS.map((col) => {
                      const checked = payrollColumns.includes(col);
                      return (
                        <label
                          key={col}
                          className="flex items-center gap-2 px-3 py-1 hover:bg-[var(--hover)] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setPayrollColumns(
                                  ALL_PAYROLL_COLUMNS.filter(
                                    (c) => payrollColumns.includes(c) || c === col
                                  )
                                );
                              } else {
                                const next = payrollColumns.filter((c) => c !== col);
                                if (next.length > 0) setPayrollColumns(next);
                              }
                            }}
                          />
                          <span>{col}</span>
                        </label>
                      );
                    })}
                    <div className="my-1 border-t border-[var(--border)]" />
                    <button
                      type="button"
                      onClick={() => {
                        setPayrollColumns(DEFAULT_PAYROLL_COLUMNS);
                        setColsMenuOpen(false);
                      }}
                      className="w-full text-left px-3 py-1.5 hover:bg-[var(--hover)] text-[var(--primary)] font-medium cursor-pointer"
                    >
                      Restablecer vista
                    </button>
                  </div>
                )}
              </div>

              {recentTrash.length > 0 && (
                <Button onClick={handleUndoTrash}>Deshacer retiro</Button>
              )}
            </>
          )}

          {mode !== 'Sueldos' && (
            <>
              <Button kind="primary" disabled={!pid} onClick={onOpenExport}>
                <Download className="w-3.5 h-3.5" />
                <span>Exportar plano</span>
              </Button>
              <Button onClick={() => handleExport('xlsx')}>Excel vista</Button>
              <Button onClick={() => handleExport('csv')}>CSV</Button>
              <Button onClick={() => handleExport('pdf')}>PDF</Button>
              {mode === 'Reportes' && (
                <Button disabled={!pid} onClick={() => handleExport('template')}>
                  Plantilla V3
                </Button>
              )}
              <Button
                disabled={!singleSelected}
                onClick={() => singleSelected && setDetailModalPay(singleSelected)}
              >
                Detalle de cálculo
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Quick Filter Tabs + Search */}
      <div
        data-tour="sueldos-filters"
        className="flex flex-wrap items-center justify-between gap-2.5 bg-[var(--surface)] border border-[var(--border)] rounded-[8px] px-3 py-2"
      >
        <div className="flex flex-wrap items-center gap-1 bg-[var(--surface-subtle)] p-1 rounded-[6px]">
          {(
            [
              ['all', 'Todos', tabCounts.all],
              ['review', 'Por revisar', tabCounts.review],
              ['ready', 'Listos para pagar', tabCounts.ready],
              ['paid', 'Pagados', tabCounts.paid],
              ['missing', 'Sin importe', tabCounts.missing],
            ] as const
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              onClick={() => setQuickTab(id)}
              className={`px-2.5 py-1 text-[12px] font-medium rounded-[5px] transition-colors cursor-pointer whitespace-nowrap ${
                quickTab === id
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs font-semibold'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {label}{' '}
              <span className="font-mono tabular-nums text-[11px] opacity-80">({count})</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar trabajador, DNI..."
              className="bg-[var(--bg)] border border-[var(--border)] rounded-[6px] pl-8 pr-2.5 py-1 w-48 outline-none focus:border-[var(--primary)]"
            />
          </div>

          <select
            aria-label="Proyecto"
            value={filterProject}
            onChange={(e) => setFilterProject(e.target.value)}
            className="bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2 py-1"
          >
            {projectOptions.map((o) => (
              <option key={o} value={o}>
                {o === 'Todos' ? 'Proyecto: Todos' : o}
              </option>
            ))}
          </select>

          <select
            aria-label="Régimen"
            value={filterRegime}
            onChange={(e) => setFilterRegime(e.target.value)}
            className="bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2 py-1"
          >
            {regimeOptions.map((o) => (
              <option key={o} value={o}>
                {o === 'Todos' ? 'Régimen: Todos' : o}
              </option>
            ))}
          </select>

          <div className="pl-2 font-mono tabular-nums font-semibold text-[var(--text)]">
            {visibleRows.length} · {formatMoney(totalNet)}
          </div>
        </div>
      </div>

      {/* Main Split: Data Table + Actionable Inspector */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3">
        <div
          data-tour="sueldos-table"
          className="flex-1 min-w-0 bg-[var(--surface)] border border-[var(--border)] rounded-[8px] overflow-auto"
        >
          {visibleRows.length === 0 ? (
            <div className="p-8 text-center text-[var(--muted)] text-[13px] space-y-2">
              <p>
                {baseRows.length > 0
                  ? 'No hay coincidencias con este filtro.'
                  : 'Aún no hay registros en este periodo.'}
              </p>
              {baseRows.length === 0 && opened && (
                <Button kind="primary" onClick={onOpenImport}>
                  Importar Excel
                </Button>
              )}
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-[13px]">
              <thead className="sticky top-0 z-10 bg-[var(--surface-subtle)] border-b border-[var(--border)]">
                <tr>
                  {mode === 'Sueldos' && (
                    <th className="px-2.5 py-2 w-8">
                      <input
                        type="checkbox"
                        aria-label="Seleccionar todos"
                        checked={
                          visibleRows.length > 0 &&
                          visibleRows.every((r) => selectedIds.includes(r.pay.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedIds(visibleRows.map((r) => r.pay.id));
                          } else {
                            setSelectedIds([]);
                          }
                        }}
                      />
                    </th>
                  )}
                  {visibleColumns.map((col) => {
                    const isNum = ['Sueldo', 'Descuento', 'Adicional', 'A pagar'].includes(col);
                    return (
                      <th
                        key={col}
                        onClick={() => handleSort(col)}
                        className={`px-3 py-2 font-semibold text-[12px] text-[var(--muted)] cursor-pointer select-none hover:text-[var(--text)] whitespace-nowrap ${
                          isNum ? 'text-right' : ''
                        }`}
                      >
                        {col}
                        {sortCol === col ? (sortDesc ? ' ↓' : ' ↑') : ''}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((item, idx) => {
                  const p = item.pay;
                  const isSel = selectedIds.includes(p.id);
                  const isPaid = (p.estado || '').toUpperCase() === 'PAGADO';
                  const valid = Boolean(p.importe_validado) && p.monto !== '';
                  const toneColor =
                    p.monto === ''
                      ? 'text-[var(--muted)]'
                      : isPaid && valid
                        ? 'text-[var(--success)] font-medium'
                        : !valid
                          ? 'text-[var(--warning)] font-medium'
                          : '';
                  return (
                    <tr
                      key={p.id}
                      onClick={(e) => handleRowClick(p.id, e)}
                      onDoubleClick={() => onOpenPersonProfile(p.persona)}
                      className={`border-b border-[var(--border)] cursor-pointer transition-colors ${
                        isSel
                          ? 'bg-[var(--selected)]'
                          : idx % 2
                            ? 'bg-[var(--row-alt)] hover:bg-[var(--hover)]'
                            : 'hover:bg-[var(--hover)]'
                      }`}
                    >
                      {mode === 'Sueldos' && (
                        <td
                          className="px-2.5 py-2"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleCheck(p.id);
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={isSel}
                            onChange={() => {}}
                            aria-label={`Seleccionar ${item.apellidos}`}
                          />
                        </td>
                      )}
                      {visibleColumns.map((col) => {
                        const isNum = ['Sueldo', 'Descuento', 'Adicional', 'A pagar'].includes(col);
                        return (
                          <td
                            key={col}
                            className={`px-3 py-2 whitespace-nowrap ${
                              isNum ? 'text-right font-mono tabular-nums text-[12.5px]' : ''
                            } ${col === 'Validación' || col === 'Estado' ? toneColor : ''}`}
                          >
                            {col === 'Empresa' ? (
                              <CompanyLogo company={p.empresa} size="sm" showLabel />
                            ) : col === 'Estado' ? (
                              <span className="inline-flex items-center gap-1.5">
                                <span>{cellValue(item, col)}</span>
                                {getPaymentReceipt(p) && (
                                  <span title="Tiene comprobante de pago adjunto" className="text-[var(--primary)]">
                                    <ImageIcon className="w-3.5 h-3.5" />
                                  </span>
                                )}
                              </span>
                            ) : (
                              cellValue(item, col)
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Actionable Inspector Panel */}
        {mode === 'Sueldos' && (
          <aside
            data-tour="sueldos-inspector"
            className="w-full lg:w-[310px] shrink-0 bg-[var(--surface)] border border-[var(--border)] rounded-[8px] p-4 flex flex-col gap-3.5 overflow-y-auto"
          >
            {selectedPayRows.length === 0 ? (
              <div className="my-auto text-center py-8 px-2 space-y-2">
                <div className="text-[13.5px] font-semibold">Inspector del vínculo</div>
                <p className="text-[12.5px] text-[var(--muted)]">
                  Haz clic en cualquier fila de la tabla para revisar, calcular, validar o marcar como pagado.
                </p>
              </div>
            ) : singleSelected && singlePerson ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-[15px] font-semibold leading-snug">
                      {singlePerson.apellidos} {singlePerson.nombres}
                    </h2>
                    <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--muted)] mt-1">
                      <CompanyLogo company={singleSelected.empresa} size="sm" showLabel />
                      <span>· {singleSelected.regimen} · {singleSelected.proyecto || 'Sin proyecto'}</span>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    kind="ghost"
                    onClick={() => onOpenPersonProfile(singleSelected.persona)}
                    title="Abrir ficha permanente"
                  >
                    <User className="w-3.5 h-3.5" />
                    <span>Ficha</span>
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <StatusBadge
                    text={singleSelected.estado || 'Sin dato'}
                    tone={
                      (singleSelected.estado || '').toUpperCase() === 'PAGADO'
                        ? 'success'
                        : 'warning'
                    }
                  />
                  <StatusBadge
                    text={
                      singleSelected.monto === ''
                        ? 'Sin importe'
                        : singleSelected.importe_validado
                          ? 'Validado'
                          : 'Por revisar'
                    }
                    tone={
                      singleSelected.monto === ''
                        ? 'neutral'
                        : singleSelected.importe_validado
                          ? 'success'
                          : 'warning'
                    }
                  />
                </div>

                {/* Breakdown */}
                <div className="space-y-1.5 text-[13px] border-t border-b border-[var(--border)] py-3">
                  {(
                    [
                      ['Sueldo base', 'sueldo'],
                      ['Descuentos', 'descuento'],
                      ['Adicionales', 'extra'],
                      ['Total a pagar', 'monto'],
                    ] as const
                  ).map(([lbl, key]) => (
                    <div key={key} className="flex justify-between items-center">
                      <span className="text-[var(--muted)]">{lbl}</span>
                      <span
                        className={`font-mono tabular-nums ${
                          key === 'monto' ? 'font-bold text-[14px]' : ''
                        } ${
                          key === 'descuento' && dec(singleSelected[key]) > 0
                            ? 'text-[var(--danger)]'
                            : ''
                        }`}
                      >
                        {formatMoney(singleSelected[key])}
                      </span>
                    </div>
                  ))}
                  {singleAdelantos.total > 0 && (
                    <div className="flex justify-between items-center text-[12px] pt-1 border-t border-dashed border-[var(--border)]">
                      <span className="text-[var(--muted)]">
                        Adelantos registrados ({singleAdelantos.count})
                      </span>
                      <span className="font-mono tabular-nums text-[var(--warning)] font-medium">
                        {formatMoney(singleAdelantos.total)}
                      </span>
                    </div>
                  )}
                </div>

                {/* Primary Direct Actions */}
                <div className="space-y-2">
                  <div className="text-[11.5px] font-medium text-[var(--muted)]">
                    Acciones directas
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      kind="primary"
                      disabled={!enabled.Revisar}
                      onClick={() => {
                        setReviewQueue(visibleRows.map((r) => r.pay.id));
                        setReviewPayId(singleSelected.id);
                      }}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Revisar</span>
                    </Button>
                    <Button
                      disabled={!enabled.Calcular}
                      onClick={() => onCalculate(singleSelected.id)}
                    >
                      <Calculator className="w-3.5 h-3.5" />
                      <span>Calcular</span>
                    </Button>
                  </div>

                  {enabled['Validar histórico'] && (
                    <Button className="w-full" onClick={handleValidateHistorical}>
                      <Check className="w-3.5 h-3.5" />
                      <span>Validar importe actual</span>
                    </Button>
                  )}

                  {enabled['Marcar pagado'] && (
                    <Button kind="primary" className="w-full" onClick={handleMarkPaid}>
                      <Check className="w-3.5 h-3.5" />
                      <span>Marcar como pagado</span>
                    </Button>
                  )}

                  {enabled['Reabrir pago'] && (
                    <Button className="w-full" onClick={handleReopenPay}>
                      Reabrir pago
                    </Button>
                  )}

                  <Button
                    size="sm"
                    className="w-full"
                    disabled={!opened || (singleSelected.estado || '').toUpperCase() === 'PAGADO'}
                    onClick={openAdelantoModal}
                  >
                    <Banknote className="w-3.5 h-3.5" />
                    <span>+ Registrar adelanto</span>
                  </Button>

                  <div className="grid grid-cols-2 gap-2">
                    {/* Secondary Actions Menu */}
                    <div className="relative" ref={moreMenuRef}>
                      <Button
                        size="sm"
                        className="w-full"
                        onClick={() => setMoreMenuOpen((o) => !o)}
                      >
                        <MoreHorizontal className="w-3.5 h-3.5" />
                        <span>Más opciones</span>
                      </Button>
                      {moreMenuOpen && (
                        <div className="mt-1 w-full bg-[var(--surface)] border border-[var(--border-strong)] rounded-[6px] shadow-lg py-1 text-[12.5px]">
                          {[
                            { label: 'Editar datos del vínculo', enabled: enabled.Editar, fn: openEditModal },
                            {
                              label: 'Ver detalle de cálculo',
                              enabled: enabled['Detalle de cálculo'],
                              fn: () => setDetailModalPay(singleSelected),
                            },
                            {
                              label: 'Configurar pago combinado',
                              enabled: enabled['Pago combinado'],
                              fn: () => {
                                setCombinedOriginIdx(0);
                                setCombinedTotal('');
                                setCombinedModalPay(singleSelected);
                              },
                            },
                          ].map((act) => (
                            <button
                              key={act.label}
                              type="button"
                              disabled={!act.enabled}
                              onClick={() => {
                                setMoreMenuOpen(false);
                                act.fn();
                              }}
                              className="w-full text-left px-3 py-1.5 hover:bg-[var(--hover)] disabled:opacity-40 cursor-pointer"
                            >
                              {act.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <Button
                      size="sm"
                      kind="danger"
                      className="w-full"
                      disabled={!enabled.Papelera}
                      onClick={handleTrash}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Eliminar</span>
                    </Button>
                  </div>
                </div>

                {/* Comprobante de pago (opcional) */}
                <div className="space-y-2 pt-2 border-t border-[var(--border)]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold">Comprobante de pago</span>
                    <span className="text-[11px] text-[var(--muted)]">Opcional</span>
                  </div>
                  {singleReceipt ? (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() =>
                          setReceiptPreview({
                            title: `${singlePerson.apellidos} ${singlePerson.nombres}`,
                            receipt: singleReceipt,
                          })
                        }
                        className="block w-full rounded-[6px] overflow-hidden border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--primary)] transition-colors cursor-pointer"
                      >
                        <img
                          src={singleReceipt.dataUrl}
                          alt={singleReceipt.nombre}
                          className="w-full h-28 object-cover"
                        />
                      </button>
                      <div className="text-[11.5px] text-[var(--muted)] truncate" title={singleReceipt.nombre}>
                        {singleReceipt.nombre}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          size="sm"
                          onClick={() =>
                            setReceiptPreview({
                              title: `${singlePerson.apellidos} ${singlePerson.nombres}`,
                              receipt: singleReceipt,
                            })
                          }
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Ver</span>
                        </Button>
                        <Button
                          size="sm"
                          disabled={!opened}
                          onClick={() => triggerReceiptPicker('single')}
                        >
                          <ImagePlus className="w-3.5 h-3.5" />
                          <span>Cambiar</span>
                        </Button>
                        <Button
                          size="sm"
                          kind="danger"
                          disabled={!opened}
                          onClick={handleRemoveSingleReceipt}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-[11.5px] text-[var(--muted)]">
                        Puedes adjuntar una imagen del voucher o transferencia cuando lo desees.
                      </p>
                      <Button
                        size="sm"
                        className="w-full"
                        disabled={!opened}
                        onClick={() => triggerReceiptPicker('single')}
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        <span>Adjuntar imagen (opcional)</span>
                      </Button>
                    </div>
                  )}
                </div>

                {/* Quick Inline Edit */}
                <div className="space-y-2 pt-2 border-t border-[var(--border)]">
                  <div className="text-[12px] font-semibold">Edición rápida</div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['proyecto', 'Proyecto'],
                        ['cargo', 'Cargo'],
                        ['sueldo', 'Sueldo'],
                      ] as const
                    ).map(([f, lbl]) => (
                      <button
                        key={f}
                        type="button"
                        disabled={!enabled.Editar}
                        onClick={() => setQuickField(f)}
                        className={`py-1 px-1.5 text-[11.5px] rounded-[5px] border cursor-pointer ${
                          quickField === f
                            ? 'bg-[var(--primary-soft)] border-[var(--primary)] text-[var(--primary)] font-semibold'
                            : 'bg-[var(--bg)] border-[var(--border)] text-[var(--muted)]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      disabled={!enabled.Editar}
                      value={quickValue}
                      onChange={(e) => {
                        setQuickValue(e.target.value);
                        setQuickError('');
                      }}
                      className="flex-1 min-w-0 bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1 text-[12.5px]"
                    />
                    <Button size="sm" disabled={!enabled.Editar} onClick={handleSaveQuick}>
                      Guardar
                    </Button>
                  </div>
                  {quickError && (
                    <div className="text-[11.5px] text-[var(--danger)]">{quickError}</div>
                  )}
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <div>
                  <div className="text-[15px] font-semibold">
                    {selectedPayRows.length} vínculos seleccionados
                  </div>
                  <p className="text-[12.5px] text-[var(--muted)] mt-1">
                    Puedes confirmar pagos en lote si todos están validados, o retirarlos a Papelera.
                  </p>
                </div>
                <Button
                  kind="primary"
                  className="w-full"
                  disabled={!enabled['Marcar pagado']}
                  onClick={handleMarkPaid}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Marcar {selectedPayRows.length} como pagados</span>
                </Button>
                <Button
                  kind="danger"
                  className="w-full"
                  disabled={!enabled.Papelera}
                  onClick={handleTrash}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Eliminar seleccionados</span>
                </Button>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Nuevo vínculo Modal */}
      <Modal
        open={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        title="Nuevo vínculo"
        maxWidth="max-w-lg"
        footer={
          <>
            <Button onClick={() => setNewModalOpen(false)}>Cancelar</Button>
            <Button kind="primary" onClick={handleCreateLink}>
              Crear vínculo
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateLink} className="space-y-3 text-[13px]">
          <div className="flex flex-wrap items-center gap-1.5">
            {KNOWN_COMPANIES.map((comp) => (
              <button
                key={comp}
                type="button"
                onClick={() => setNewForm({ ...newForm, empresa: comp })}
                className={`px-2 py-1 text-[12px] rounded-[5px] border cursor-pointer inline-flex items-center gap-1.5 ${
                  newForm.empresa.toUpperCase() === comp
                    ? 'bg-[var(--primary-soft)] border-[var(--primary)] text-[var(--primary)] font-semibold'
                    : 'bg-[var(--bg)] border-[var(--border)]'
                }`}
              >
                <CompanyLogo company={comp} size="xs" showLabel />
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ['apellidos', 'Apellidos *'],
                ['nombres', 'Nombres *'],
                ['dni', 'DNI'],
                ['empresa', 'Empresa *'],
                ['regimen', 'Régimen *'],
                ['cargo', 'Cargo'],
                ['proyecto', 'Proyecto'],
                ['sueldo', 'Sueldo *'],
                ['estado_laboral', 'Estado laboral'],
              ] as const
            ).map(([key, label]) => (
              <div key={key}>
                <label className="block text-[12px] text-[var(--muted)] mb-1">{label}</label>
                <input
                  type={key === 'sueldo' ? 'number' : 'text'}
                  step={key === 'sueldo' ? 'any' : undefined}
                  value={newForm[key]}
                  onChange={(e) => setNewForm({ ...newForm, [key]: e.target.value })}
                  className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
                />
              </div>
            ))}
          </div>
        </form>
      </Modal>

      {/* Editar vínculo Modal */}
      <Modal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        title="Editar vínculo mensual"
        maxWidth="max-w-md"
        footer={
          <>
            <Button onClick={() => setEditModalOpen(false)}>Cancelar</Button>
            <Button kind="primary" onClick={handleSaveEdit}>
              Guardar cambios
            </Button>
          </>
        }
      >
        <form onSubmit={handleSaveEdit} className="space-y-2.5 text-[13px]">
          <div className="flex flex-wrap items-center gap-1.5">
            {KNOWN_COMPANIES.map((comp) => (
              <button
                key={comp}
                type="button"
                onClick={() => setEditForm({ ...editForm, empresa: comp })}
                className={`px-2 py-1 text-[12px] rounded-[5px] border cursor-pointer inline-flex items-center gap-1.5 ${
                  editForm.empresa.toUpperCase() === comp
                    ? 'bg-[var(--primary-soft)] border-[var(--primary)] text-[var(--primary)] font-semibold'
                    : 'bg-[var(--bg)] border-[var(--border)]'
                }`}
              >
                <CompanyLogo company={comp} size="xs" showLabel />
              </button>
            ))}
          </div>
          {(
            [
              ['empresa', 'Empresa'],
              ['regimen', 'Régimen'],
              ['cargo', 'Cargo'],
              ['proyecto', 'Proyecto'],
              ['sueldo', 'Sueldo'],
              ['estado_laboral', 'Estado laboral'],
            ] as const
          ).map(([key, label]) => (
            <div key={key}>
              <label className="block text-[12px] text-[var(--muted)] mb-1">{label}</label>
              <input
                type={key === 'sueldo' ? 'number' : 'text'}
                step={key === 'sueldo' ? 'any' : undefined}
                value={editForm[key]}
                onChange={(e) => setEditForm({ ...editForm, [key]: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
              />
            </div>
          ))}
        </form>
      </Modal>

      {/* Trazabilidad Modal */}
      <Modal
        open={Boolean(detailModalPay)}
        onClose={() => setDetailModalPay(null)}
        title="Trazabilidad / Detalle de cálculo"
        maxWidth="max-w-2xl"
        footer={
          <div className="ml-auto">
            <Button kind="primary" onClick={() => setDetailModalPay(null)}>
              Cerrar
            </Button>
          </div>
        }
      >
        {detailModalPay && (
          <pre className="text-[12px] bg-[var(--bg)] border border-[var(--border)] rounded-[6px] p-3 overflow-auto max-h-[60vh] whitespace-pre-wrap font-mono">
            {(() => {
              try {
                if (detailModalPay.regla) {
                  return JSON.stringify(JSON.parse(detailModalPay.regla), null, 2);
                }
                return (
                  'Importe histórico sin regla validada. Datos de origen:\n' +
                  JSON.stringify(JSON.parse(detailModalPay.datos || '{}'), null, 2)
                );
              } catch {
                return detailModalPay.regla || detailModalPay.datos || '{}';
              }
            })()}
          </pre>
        )}
      </Modal>

      {/* Pago combinado Modal */}
      <Modal
        open={Boolean(combinedModalPay)}
        onClose={() => setCombinedModalPay(null)}
        title="Pago combinado"
        maxWidth="max-w-md"
        footer={
          <>
            <Button onClick={() => setCombinedModalPay(null)}>Cancelar</Button>
            <Button
              kind="primary"
              disabled={combinedOptions.length === 0 || !combinedTotal}
              onClick={() => {
                if (!combinedModalPay) return;
                const origin = combinedOptions[combinedOriginIdx];
                if (!origin) return;
                const destId = combinedModalPay.id;
                setCombinedModalPay(null);
                onCalculate(destId, { origen: origin.id, total_acordado: combinedTotal });
              }}
            >
              Continuar al cálculo
            </Button>
          </>
        }
      >
        {combinedOptions.length === 0 ? (
          <p className="text-[13px] text-[var(--muted)]">
            No hay otro vínculo pagado y validado de esta persona en el periodo.
          </p>
        ) : (
          <div className="space-y-3 text-[13px]">
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">
                Vínculo origen (pagado y validado)
              </label>
              <select
                value={String(combinedOriginIdx)}
                onChange={(e) => setCombinedOriginIdx(Number(e.target.value))}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
              >
                {combinedOptions.map((opt, idx) => (
                  <option key={opt.id} value={idx}>
                    {opt.empresa} · {opt.regimen} · {formatMoney(opt.monto)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">
                Total acordado de los dos vínculos (S/)
              </label>
              <input
                type="number"
                step="any"
                value={combinedTotal}
                onChange={(e) => setCombinedTotal(e.target.value)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Hidden shared image input */}
      <input
        ref={receiptFileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleReceiptFileChange}
      />

      {/* Confirmar pago con imagen opcional */}
      <Modal
        open={payConfirmOpen}
        onClose={() => {
          setPayConfirmOpen(false);
          setPayReceiptDraft(null);
        }}
        title="Confirmar pago"
        maxWidth="max-w-md"
        footer={
          <>
            <Button
              onClick={() => {
                setPayConfirmOpen(false);
                setPayReceiptDraft(null);
              }}
            >
              Cancelar
            </Button>
            <Button kind="primary" onClick={confirmMarkPaid}>
              <Check className="w-3.5 h-3.5" />
              <span>Confirmar pago</span>
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-[13px]">
          <p className="text-[var(--muted)]">
            ¿Marcar <strong className="text-[var(--text)]">{selectedPayRows.length}</strong> registro(s) como pagados? No realiza transferencias bancarias.
          </p>
          <div className="bg-[var(--bg)] border border-[var(--border)] rounded-[6px] p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[12.5px] font-medium">Imagen del comprobante</span>
              <span className="text-[11px] text-[var(--muted)]">Opcional</span>
            </div>
            {payReceiptDraft ? (
              <div className="space-y-2">
                <img
                  src={payReceiptDraft.dataUrl}
                  alt={payReceiptDraft.nombre}
                  className="w-full max-h-44 object-contain rounded-[5px] border border-[var(--border)] bg-[var(--surface)]"
                />
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="truncate text-[var(--muted)]">{payReceiptDraft.nombre}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button size="sm" onClick={() => triggerReceiptPicker('draft')}>
                      Cambiar
                    </Button>
                    <Button size="sm" kind="danger" onClick={() => setPayReceiptDraft(null)}>
                      Quitar
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <Button size="sm" className="w-full" onClick={() => triggerReceiptPicker('draft')}>
                <ImagePlus className="w-3.5 h-3.5" />
                <span>Adjuntar captura o voucher (opcional)</span>
              </Button>
            )}
          </div>
        </div>
      </Modal>

      {/* Visor de comprobante */}
      <Modal
        open={Boolean(receiptPreview)}
        onClose={() => setReceiptPreview(null)}
        title={receiptPreview ? `Comprobante · ${receiptPreview.title}` : 'Comprobante'}
        maxWidth="max-w-2xl"
        footer={
          receiptPreview ? (
            <>
              <a
                href={receiptPreview.receipt.dataUrl}
                download={receiptPreview.receipt.nombre || 'comprobante.png'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--hover)]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Descargar imagen</span>
              </a>
              <Button kind="primary" onClick={() => setReceiptPreview(null)}>
                Cerrar
              </Button>
            </>
          ) : null
        }
      >
        {receiptPreview && (
          <div className="space-y-2">
            <img
              src={receiptPreview.receipt.dataUrl}
              alt={receiptPreview.receipt.nombre}
              className="w-full max-h-[65vh] object-contain rounded-[6px] border border-[var(--border)] bg-[var(--bg)]"
            />
            <div className="text-[12px] text-[var(--muted)] flex items-center justify-between">
              <span>{receiptPreview.receipt.nombre}</span>
              <span>{receiptPreview.receipt.fecha.slice(0, 10)}</span>
            </div>
          </div>
        )}
      </Modal>

      {/* Registrar adelanto Modal */}
      <Modal
        open={adelantoOpen}
        onClose={() => setAdelantoOpen(false)}
        title="Registrar adelanto"
        maxWidth="max-w-md"
        footer={
          <>
            <Button onClick={() => setAdelantoOpen(false)}>Cancelar</Button>
            <Button kind="primary" onClick={handleSaveAdelanto}>
              <Banknote className="w-3.5 h-3.5" />
              <span>Guardar adelanto</span>
            </Button>
          </>
        }
      >
        <form onSubmit={handleSaveAdelanto} className="space-y-3 text-[13px]">
          {singlePerson && (
            <div className="bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-3 py-2 text-[12.5px]">
              Trabajador: <strong>{singlePerson.apellidos} {singlePerson.nombres}</strong>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">Fecha *</label>
              <input
                type="date"
                value={adelantoForm.fecha}
                onChange={(e) => setAdelantoForm({ ...adelantoForm, fecha: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">Monto (S/) *</label>
              <input
                type="number"
                step="any"
                placeholder="0.00"
                value={adelantoForm.monto}
                onChange={(e) => setAdelantoForm({ ...adelantoForm, monto: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">Concepto</label>
            <input
              type="text"
              value={adelantoForm.concepto}
              onChange={(e) => setAdelantoForm({ ...adelantoForm, concepto: e.target.value })}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">Nota (opcional)</label>
            <input
              type="text"
              placeholder="Ej. Adelanto quincenal o transferencia parcial"
              value={adelantoForm.nota}
              onChange={(e) => setAdelantoForm({ ...adelantoForm, nota: e.target.value })}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
            />
          </div>
          <p className="text-[11.5px] text-[var(--muted)]">
            El adelanto se descontará al calcular o recalcular el sueldo neto del periodo.
          </p>
        </form>
      </Modal>
    </div>
  );
}
