import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Download,
  Edit3,
  Eye,
  FileScan,
  FolderOpen,
  LayoutGrid,
  List,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Table2,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  MONTHS,
  type AttendanceRecord,
  type PayLink,
  type WorkerDocumentCategory,
  type WorkerDocumentMeta,
} from '../types';
import { useApp } from '../store';
import {
  addAudit,
  applyWorkerRegimesToOpenPeriods,
  approveAttendanceBatch,
  checkDateInPeriod,
  deleteOrRestoreItem,
  deletePerson,
  getWritablePay,
  periodYm,
  registerWorkerMonthLink,
  uid,
} from '../services';
import { dec, durationLabel, formatMoney, moneyStr } from '../motor';
import { exportTemplateV3 } from '../excel';
import {
  deleteProtectedFile,
  readProtectedFileAsBlobUrl,
  saveProtectedFile,
  sha256HexBytes,
} from '../vault';
import { Button, Modal, PageHelpButton, StatusBadge } from '../components/UI';
import { CompanyLogo, KNOWN_COMPANIES } from '../components/CompanyLogo';

type ProfileTab =
  | 'Datos personales'
  | 'Sueldos (Planilla / RH)'
  | 'Asistencia'
  | 'Justificaciones'
  | 'Documentos'
  | 'Cumpleaños';

type PersonalViewMode = 'cards' | 'names' | 'table';

const DOC_CATEGORIES: WorkerDocumentCategory[] = [
  'DNI',
  'CV',
  'Contrato',
  'Certificado',
  'Otro',
];

function safeJson<T>(raw: string | undefined, fallback: T): T {
  try {
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function getInitials(apellidos: string, nombres: string): string {
  const a = apellidos.trim()[0] || '';
  const n = nombres.trim()[0] || '';
  return (a + n).toUpperCase() || 'TR';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function resizeWorkerPhotoToJpeg(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecciona una imagen válida (JPG, PNG o WEBP).');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('La imagen supera el límite de 15 MB.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('No se pudo leer la imagen.'));
    reader.onerror = () => reject(new Error('Error leyendo el archivo de imagen.'));
    reader.readAsDataURL(file);
  });

  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxSide = 360;
        const w = img.naturalWidth || img.width || 256;
        const h = img.naturalHeight || img.height || 256;
        const scale = Math.min(1, maxSide / Math.max(w, h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('Imagen inválida o dañada.'));
    img.src = dataUrl;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
    reader.readAsDataURL(file);
  });
}

export function PersonalView({
  onOpenImport,
  onOpenDocument,
  onEditAttendance,
  externalPersonId,
  externalPersonTab,
  onClearExternalPerson,
}: {
  onOpenImport: () => void;
  onOpenDocument: (docId: string) => void;
  onEditAttendance: (payId: string, attId?: string) => void;
  externalPersonId: string | null;
  externalPersonTab?: 'datos' | 'sueldos' | 'documentos' | 'asistencia' | 'vinculos' | null;
  onClearExternalPerson: () => void;
}) {
  const {
    db,
    mutate,
    pid,
    company,
    setSelectedAttendancePayId,
    setSelectedPayId,
    toast,
    alertError,
    confirm,
    requestWorkerAuth,
    recordWorkerLog,
  } = useApp();

  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<PersonalViewMode>('cards');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [profilePersonId, setProfilePersonId] = useState<string | null>(null);
  const [tab, setTab] = useState<ProfileTab>('Datos personales');

  const photoInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const ocrDocInputRef = useRef<HTMLInputElement>(null);
  const [ocrTargetPayId, setOcrTargetPayId] = useState<string>('');

  const [newPersonOpen, setNewPersonOpen] = useState(false);
  const [personForm, setPersonForm] = useState({
    apellidos: '',
    nombres: '',
    dni: '',
    nacimiento: '',
    observaciones: '',
  });
  const [editingPersonId, setEditingPersonId] = useState<string | null>(null);
  const [newLinkEnabled, setNewLinkEnabled] = useState(false);
  const [newLinkCompany, setNewLinkCompany] = useState('');
  const [newLinkRegime, setNewLinkRegime] = useState<'' | 'Planilla' | 'RH'>('');
  const [newLinkSalary, setNewLinkSalary] = useState('');

  // Planilla + RH quick setup forms
  const [planillaDraft, setPlanillaDraft] = useState({
    empresa: 'GPI',
    cargo: '',
    proyecto: '',
    sueldo: '',
  });
  const [rhDraft, setRhDraft] = useState({
    empresa: 'GPI',
    cargo: '',
    proyecto: '',
    sueldo: '',
    modo: 'mes' as 'mes' | 'rango' | 'permanente',
    desde: '',
    hasta: '',
  });

  // Add / Edit individual link modal
  const [addLinkOpen, setAddLinkOpen] = useState(false);
  const [editingLinkId, setEditingLinkId] = useState<string | null>(null);
  const [linkForm, setLinkForm] = useState({
    empresa: 'GPI',
    regimen: 'Planilla',
    cargo: '',
    proyecto: '',
    sueldo: '',
    estado_laboral: 'Activo',
  });

  const [bankPayId, setBankPayId] = useState<string | null>(null);
  const [bankForm, setBankForm] = useState({
    'Fecha de ingreso': '',
    BCP: '',
    Interbank: '',
    BBVA: '',
    CCI: '',
    Moneda: 'PEN',
  });

  const [justModalOpen, setJustModalOpen] = useState(false);
  const [justForm, setJustForm] = useState({
    id: '',
    payId: '',
    fecha: '',
    tipo: 'Permiso',
    motivo: '',
    estado: 'Pendiente' as 'Pendiente' | 'Aprobada' | 'Rechazada',
  });

  // Protected worker documents (PDF / Image)
  const [docCategory, setDocCategory] = useState<WorkerDocumentCategory>('DNI');
  const [docPreview, setDocPreview] = useState<{
    meta: WorkerDocumentMeta;
    blobUrl: string;
  } | null>(null);

  const activeProfileId = externalPersonId || profilePersonId;
  useEffect(() => {
    if (!externalPersonId) return;
    if (externalPersonTab === 'documentos') setTab('Documentos');
    else if (externalPersonTab === 'sueldos' || externalPersonTab === 'vinculos') {
      setTab('Sueldos (Planilla / RH)');
    } else if (externalPersonTab === 'asistencia') setTab('Asistencia');
    else setTab('Datos personales');
  }, [externalPersonId, externalPersonTab]);

  useEffect(() => {
    return () => {
      if (docPreview?.blobUrl) {
        URL.revokeObjectURL(docPreview.blobUrl);
      }
    };
  }, [docPreview]);

  const closeDocPreview = () => {
    if (docPreview?.blobUrl) {
      URL.revokeObjectURL(docPreview.blobUrl);
    }
    setDocPreview(null);
  };

  const closeProfile = () => {
    closeDocPreview();
    setProfilePersonId(null);
    onClearExternalPerson();
  };

  const peopleList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...db.people]
      .sort((a, b) =>
        `${a.apellidos} ${a.nombres}`.localeCompare(`${b.apellidos} ${b.nombres}`)
      )
      .filter(
        (p) =>
          !q || `${p.apellidos} ${p.nombres} ${p.dni}`.toLowerCase().includes(q)
      )
      .map((p) => {
        const prof = db.profiles.find((f) => f.persona === p.id);
        const monthLinks = db.pays.filter(
          (x) => x.persona === p.id && x.periodo === pid && !x.eliminado
        );
        const docsCount = (db.workerDocs || []).filter(
          (d) => d.persona === p.id
        ).length;
        return {
          person: p,
          profile: prof,
          monthLinks,
          monthCount: monthLinks.length,
          docsCount,
        };
      });
  }, [db, pid, search]);

  const activePerson = activeProfileId
    ? db.people.find((p) => p.id === activeProfileId) || null
    : null;
  const activeProfile = activePerson
    ? db.profiles.find((f) => f.persona === activePerson.id) || null
    : null;
  const personLinks = activePerson
    ? db.pays
        .filter((p) => {
          if (p.persona !== activePerson.id || p.eliminado) return false;
          return db.periods.some((q) => q.id === p.periodo && !q.eliminado);
        })
        .sort((a, b) => b.periodo - a.periodo)
    : [];
  const currentMonthLinks = personLinks.filter((p) => p.periodo === pid);
  const currentPeriod = db.periods.find((p) => p.id === pid && !p.eliminado);
  const workerVaultDocs = useMemo(
    () =>
      activePerson
        ? (db.workerDocs || [])
            .filter((d) => d.persona === activePerson.id)
            .sort((a, b) => b.fechaSubida.localeCompare(a.fechaSubida))
        : [],
    [db.workerDocs, activePerson]
  );

  // Sync quick Planilla & RH form drafts whenever switching worker/profile
  useEffect(() => {
    if (!activePerson) return;
    const planillaLink =
      currentMonthLinks.find((l) => /planilla/i.test(l.regimen)) ||
      personLinks.find((l) => /planilla/i.test(l.regimen));
    const rhLink =
      currentMonthLinks.find((l) => /\brh\b|honorario/i.test(l.regimen)) ||
      personLinks.find((l) => /\brh\b|honorario/i.test(l.regimen));

    const pCfg = activeProfile?.planillaFija;
    setPlanillaDraft({
      empresa: pCfg?.empresa || planillaLink?.empresa || 'GPI',
      cargo: pCfg?.cargo ?? planillaLink?.cargo ?? '',
      proyecto: pCfg?.proyecto ?? planillaLink?.proyecto ?? '',
      sueldo: pCfg?.sueldo ?? planillaLink?.sueldo ?? '',
    });

    const rCfg = activeProfile?.rhConfig;
    const mIdx = currentPeriod
      ? MONTHS.indexOf(currentPeriod.mes as (typeof MONTHS)[number]) + 1
      : 1;
    const defaultStart = currentPeriod
      ? `${currentPeriod.anio}-${String(Math.max(1, mIdx)).padStart(2, '0')}-01`
      : '';
    const defaultEnd = currentPeriod
      ? `${currentPeriod.anio}-${String(Math.max(1, mIdx)).padStart(2, '0')}-${String(
          new Date(currentPeriod.anio, Math.max(1, mIdx), 0).getDate()
        ).padStart(2, '0')}`
      : '';

    setRhDraft({
      empresa: rCfg?.empresa || rhLink?.empresa || 'GPI',
      cargo: rCfg?.cargo ?? rhLink?.cargo ?? '',
      proyecto: rCfg?.proyecto ?? rhLink?.proyecto ?? '',
      sueldo: rCfg?.sueldo ?? rhLink?.sueldo ?? '',
      modo: rCfg?.modo || 'mes',
      desde: rCfg?.desde || defaultStart,
      hasta: rCfg?.hasta || defaultEnd,
    });
    setOcrTargetPayId(currentMonthLinks[0]?.id || '');
  }, [activePerson?.id, activeProfile?.planillaFija, activeProfile?.rhConfig, pid, currentMonthLinks.length]);

  const hasActivePlanilla = Boolean(
    activeProfile?.planillaFija?.activo ||
      currentMonthLinks.some((l) => /planilla/i.test(l.regimen))
  );
  const hasActiveRh = Boolean(
    activeProfile?.rhConfig?.activo ||
      currentMonthLinks.some((l) => /\brh\b|honorario/i.test(l.regimen))
  );

  const handleFichaOcrUploadFiles = async (files: FileList | File[] | null) => {
    if (!activePerson || !files) return;
    const arr = Array.from(files);
    if (arr.length === 0) return;
    if (!pid || !currentPeriod || currentPeriod.cerrado) {
      alertError('Lectura de documentos', 'Selecciona un periodo abierto para cargar documentos de asistencia.');
      return;
    }
    try {
      for (const f of arr) {
        if (!/\.(png|jpe?g|webp|pdf)$/i.test(f.name) && !f.type.startsWith('image/') && f.type !== 'application/pdf') {
          throw new Error('Selecciona imágenes PNG, JPG, WEBP o documentos PDF.');
        }
        if (f.size > 20 * 1024 * 1024) {
          throw new Error(`El archivo "${f.name}" supera el límite de 20 MB.`);
        }
      }
      const targetPayId = ocrTargetPayId || currentMonthLinks[0]?.id || '';
      const targetPay = targetPayId
        ? currentMonthLinks.find((l) => l.id === targetPayId) || null
        : null;
      const loaded = await Promise.all(
        arr.map(async (f, idx) => ({
          id: uid(),
          name: f.name || `Captura_asistencia_${idx + 1}.png`,
          dataUrl: await readFileAsDataUrl(f),
        }))
      );
      mutate((d) => {
        if (targetPayId) getWritablePay(d, targetPayId);
        for (const item of loaded) {
          d.documents.push({
            id: item.id,
            pago: targetPayId || null,
            periodo: pid,
            nombre: item.name,
            contenidoDataUrl: item.dataUrl,
            sha: `${item.name}-${item.dataUrl.length}`,
            ocr: '',
            confirmado: 0,
            eliminado: 0,
          });
        }
        addAudit(
          d,
          'Subir documento desde ficha',
          `${activePerson.apellidos} ${activePerson.nombres}: ${loaded.map((x) => x.name).join(', ')}`
        );
      });
      await recordWorkerLog({
        accion: 'Subir documento de asistencia desde ficha',
        trabajador: `${activePerson.apellidos} ${activePerson.nombres}`.trim(),
        personaId: activePerson.id,
        categoria: 'documento',
        empresa: targetPay?.empresa || '',
        detalle: `${loaded.length} archivo(s): ${loaded.map((x) => x.name).join(', ')}${targetPay ? ` · Vínculo ${targetPay.empresa} (${targetPay.regimen})` : ''}`,
      });
      toast(`${loaded.length} documento(s) cargado(s) en la ficha`);
    } catch (err) {
      alertError('Subir documento OCR', err);
    }
  };

  useEffect(() => {
    if (!activePerson || tab !== 'Documentos' || docPreview || addLinkOpen || newPersonOpen || bankPayId) {
      return;
    }
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      const clip = e.clipboardData?.items;
      if (!clip) return;
      const pasted: File[] = [];
      for (const item of Array.from(clip)) {
        if (item.type.startsWith('image/') || item.type === 'application/pdf') {
          const f = item.getAsFile();
          if (f) pasted.push(f);
        }
      }
      if (pasted.length > 0) {
        e.preventDefault();
        void handleFichaOcrUploadFiles(pasted);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [activePerson?.id, tab, docPreview, addLinkOpen, newPersonOpen, bankPayId, pid, ocrTargetPayId]);

  const combinedMonthTotal = useMemo(
    () => currentMonthLinks.reduce((acc, l) => acc + dec(l.sueldo), 0),
    [currentMonthLinks]
  );

  const handleSavePerson = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const apellidos = personForm.apellidos.trim();
      const nombres = personForm.nombres.trim();
      if (!apellidos || !nombres) {
        throw new Error('Completa nombres y apellidos');
      }
      if (personForm.nacimiento) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(personForm.nacimiento)) {
          throw new Error('Fecha de nacimiento inválida (AAAA-MM-DD)');
        }
        if (personForm.nacimiento > new Date().toISOString().slice(0, 10)) {
          throw new Error('Fecha de nacimiento futura');
        }
      }
      const dni = personForm.dni.trim();
      if (
        dni &&
        db.people.some((p) => p.dni === dni && p.id !== (editingPersonId || ''))
      ) {
        throw new Error('DNI ya registrado');
      }

      const fullName = `${apellidos} ${nombres}`.trim();
      const isEdit = Boolean(editingPersonId);
      const targetId = editingPersonId || uid();
      const createMonthlyLink = !isEdit && newLinkEnabled;
      const linkPeriodId = pid;
      const linkRegime = newLinkRegime;
      const linkCompany = newLinkCompany;
      const linkSalary = newLinkSalary;
      if (createMonthlyLink && (!linkCompany || !linkRegime || !currentPeriod || currentPeriod.cerrado)) {
        throw new Error('Selecciona empresa y régimen y verifica que el mes esté abierto.');
      }
      const prevPerson = isEdit ? db.people.find((x) => x.id === targetId) : undefined;
      const prevProfile = isEdit ? db.profiles.find((f) => f.persona === targetId) : undefined;

      requestWorkerAuth(
        isEdit ? `Editar datos de ${fullName}` : `Crear ficha de ${fullName}`,
        async () => {
          let createdPayId: string | null = null;
          mutate((d) => {
            if (!isEdit && dni && d.people.some(p => p.dni === dni)) throw new Error('DNI ya registrado');
            if (isEdit) {
              const p = d.people.find((x) => x.id === targetId);
              if (p) {
                p.apellidos = apellidos;
                p.nombres = nombres;
                p.dni = dni;
              }
            } else {
              d.people.push({
                id: targetId,
                dni,
                apellidos,
                nombres,
              });
            }
            const prof = d.profiles.find((f) => f.persona === targetId);
            if (prof) {
              prof.nacimiento = personForm.nacimiento;
              prof.observaciones = personForm.observaciones;
            } else {
              d.profiles.push({
                persona: targetId,
                nacimiento: personForm.nacimiento,
                observaciones: personForm.observaciones,
              });
            }
            if (createMonthlyLink && linkRegime) {
              createdPayId = registerWorkerMonthLink(d, targetId, linkPeriodId, { empresa: linkCompany, regimen: linkRegime, sueldo: linkSalary }).id;
            }
            addAudit(d, isEdit ? 'Actualizar ficha' : 'Nueva ficha', targetId);
          });
          const changes: string[] = [];
          if (isEdit && prevPerson) {
            const prevFull = `${prevPerson.apellidos} ${prevPerson.nombres}`.trim();
            if (prevFull !== fullName) changes.push(`Nombre: ${prevFull} → ${fullName}`);
            if ((prevPerson.dni || '') !== dni) changes.push(`DNI: ${prevPerson.dni || '—'} → ${dni || '—'}`);
            if ((prevProfile?.nacimiento || '') !== personForm.nacimiento) {
              changes.push(`Nacimiento: ${prevProfile?.nacimiento || '—'} → ${personForm.nacimiento || '—'}`);
            }
            if ((prevProfile?.observaciones || '') !== personForm.observaciones) {
              changes.push(`Obs: ${prevProfile?.observaciones || '—'} → ${personForm.observaciones || '—'}`);
            }
          }
          await recordWorkerLog({
            accion: isEdit ? 'Editar ficha personal' : 'Crear ficha personal',
            trabajador: fullName,
            personaId: targetId,
            categoria: 'personal',
            detalle: isEdit
              ? changes.join(' · ') || 'Ficha confirmada sin cambios de campo'
              : `DNI: ${dni || 'Sin DNI'}${personForm.nacimiento ? ` · Nac: ${personForm.nacimiento}` : ''}${personForm.observaciones ? ` · Obs: ${personForm.observaciones}` : ''}`,
          });
          setNewPersonOpen(false);
          setEditingPersonId(null);
          if (!isEdit) {
            setSearch('');
            setSelectedId(targetId);
            if (createdPayId) {
              setSelectedAttendancePayId(createdPayId);
              setSelectedPayId(createdPayId);
            }
          }
          toast(createdPayId ? 'Ficha y vínculo del mes guardados' : 'Ficha guardada');
        }
      );
    } catch (err) {
      alertError('Ficha personal', err);
    }
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activePerson) return;
    try {
      const resizedJpeg = await resizeWorkerPhotoToJpeg(file);
      const fullName = `${activePerson.apellidos} ${activePerson.nombres}`.trim();
      const targetId = activePerson.id;

      requestWorkerAuth(`Actualizar foto de ${fullName}`, async () => {
        mutate((d) => {
          const prof = d.profiles.find((f) => f.persona === targetId);
          if (prof) {
            prof.foto = resizedJpeg;
          } else {
            d.profiles.push({
              persona: targetId,
              nacimiento: '',
              observaciones: '',
              foto: resizedJpeg,
            });
          }
          addAudit(d, 'Actualizar fotografía', targetId);
        });
        await recordWorkerLog({
          accion: 'Actualizar foto de trabajador',
          trabajador: fullName,
          personaId: targetId,
          categoria: 'personal',
          detalle: `Archivo: ${file.name} (${formatBytes(file.size)})`,
        });
        toast('Fotografía guardada');
      });
    } catch (err) {
      alertError('Fotografía', err);
    }
  };

  const handleRemovePhoto = () => {
    if (!activePerson || !activeProfile?.foto) return;
    const fullName = `${activePerson.apellidos} ${activePerson.nombres}`.trim();
    const targetId = activePerson.id;
    requestWorkerAuth(`Quitar foto de ${fullName}`, async () => {
      mutate((d) => {
        const prof = d.profiles.find((f) => f.persona === targetId);
        if (prof) delete prof.foto;
        addAudit(d, 'Retirar fotografía', targetId);
      });
      await recordWorkerLog({
        accion: 'Eliminar foto de trabajador',
        trabajador: fullName,
        personaId: targetId,
        categoria: 'personal',
        detalle: 'Fotografía retirada de la ficha',
      });
      toast('Fotografía retirada');
    });
  };

  const handleSavePlanillaConfig = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePerson) return;
    try {
      if (!planillaDraft.empresa.trim() || planillaDraft.sueldo === '' || dec(planillaDraft.sueldo) < 0) {
        throw new Error('Completa empresa y un sueldo de Planilla válido.');
      }
      const fullName = `${activePerson.apellidos} ${activePerson.nombres}`.trim();
      const targetId = activePerson.id;
      const cleanSueldo = moneyStr(planillaDraft.sueldo);
      const prevPlan = activeProfile?.planillaFija;
      const nextEmpresa = planillaDraft.empresa.trim();

      requestWorkerAuth(
        `Guardar Planilla permanente de ${fullName} (S/ ${cleanSueldo})`,
        async () => {
          let syncStats = { created: 0, updated: 0 };
          mutate((d) => {
            let prof = d.profiles.find((f) => f.persona === targetId);
            if (!prof) {
              prof = { persona: targetId, nacimiento: '', observaciones: '' };
              d.profiles.push(prof);
            }
            prof.planillaFija = {
              activo: true,
              empresa: nextEmpresa,
              cargo: planillaDraft.cargo.trim(),
              proyecto: planillaDraft.proyecto.trim(),
              sueldo: cleanSueldo,
              desdePeriodo: currentPeriod ? periodYm(currentPeriod) : undefined,
            };
            syncStats = applyWorkerRegimesToOpenPeriods(d, targetId, 'Planilla', pid);
            addAudit(
              d,
              'Configurar Planilla fija',
              `${fullName}: ${nextEmpresa} S/ ${cleanSueldo}`
            );
          });
          const diffInfo =
            prevPlan?.activo && prevPlan.sueldo !== cleanSueldo
              ? `Sueldo Planilla: S/ ${prevPlan.sueldo} → S/ ${cleanSueldo}`
              : `Sueldo Planilla: S/ ${cleanSueldo}`;
          await recordWorkerLog({
            accion: 'Configurar Planilla permanente',
            trabajador: fullName,
            personaId: targetId,
            categoria: 'sueldo',
            empresa: nextEmpresa,
            detalle: `${nextEmpresa} · ${diffInfo} · Cargo: ${planillaDraft.cargo.trim() || '—'} · Aplicado a ${syncStats.created + syncStats.updated} periodo(s)`,
          });
          toast('Planilla permanente guardada y aplicada');
        }
      );
    } catch (err) {
      alertError('Planilla permanente', err);
    }
  };

  const handleRemovePlanillaConfig = () => {
    if (!activePerson) return;
    const fullName = `${activePerson.apellidos} ${activePerson.nombres}`.trim();
    const targetId = activePerson.id;
    const openPlanillaLink = currentMonthLinks.find((p) => /planilla/i.test(p.regimen));
    const emp = activeProfile?.planillaFija?.empresa || openPlanillaLink?.empresa || '';
    const sueldoPrev = activeProfile?.planillaFija?.sueldo || openPlanillaLink?.sueldo || '0.00';

    requestWorkerAuth(
      `Quitar Planilla de ${fullName}`,
      async (reason) => {
        mutate((d) => {
          const prof = d.profiles.find((f) => f.persona === targetId);
          if (prof?.planillaFija) {
            prof.planillaFija.activo = false;
          }
          if (pid) {
            const openPlanilla = d.pays.find(
              (p) =>
                p.periodo === pid &&
                !p.eliminado &&
                p.persona === targetId &&
                /planilla/i.test(p.regimen) &&
                (p.estado || '').toUpperCase() !== 'PAGADO'
            );
            if (openPlanilla) {
              deleteOrRestoreItem(d, 'pagos', openPlanilla.id, false);
            }
          }
          addAudit(
            d,
            'Quitar Planilla fija',
            `${fullName}${reason ? ` · Motivo: ${reason}` : ''}`
          );
        });
        await recordWorkerLog({
          accion: 'Quitar Planilla permanente',
          trabajador: fullName,
          personaId: targetId,
          categoria: 'sueldo',
          empresa: emp,
          motivo: reason || '',
          detalle: `${emp || 'Planilla'} · S/ ${sueldoPrev}${
            currentPeriod ? ` · Retirado en ${currentPeriod.mes} ${currentPeriod.anio}` : ''
          }`,
        });
        toast('Planilla retirada y motivo registrado');
      },
      {
        requireReason: true,
        reasonLabel: '¿Por qué quitas la Planilla?',
        reasonPlaceholder: 'Ej: Término de contrato en planilla, cambio de empresa o ajuste de régimen...',
      }
    );
  };

  const handleSaveRhConfig = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePerson) return;
    try {
      if (!rhDraft.empresa.trim() || rhDraft.sueldo === '' || dec(rhDraft.sueldo) < 0) {
        throw new Error('Completa empresa y un sueldo RH válido.');
      }
      if (rhDraft.modo === 'mes' && (!pid || !currentPeriod || currentPeriod.cerrado)) {
        throw new Error('Selecciona un periodo abierto para asignar RH solo a este mes.');
      }
      if (rhDraft.modo === 'rango') {
        if (!rhDraft.desde || !rhDraft.hasta) {
          throw new Error('Indica fecha Desde y Hasta para la duración del RH.');
        }
        if (rhDraft.desde > rhDraft.hasta) {
          throw new Error('La fecha Desde no puede ser posterior a Hasta.');
        }
      }
      const fullName = `${activePerson.apellidos} ${activePerson.nombres}`.trim();
      const targetId = activePerson.id;
      const cleanSueldo = moneyStr(rhDraft.sueldo);
      const nextEmpresa = rhDraft.empresa.trim();
      const prevRh = activeProfile?.rhConfig;
      const durationDesc =
        rhDraft.modo === 'mes'
          ? `Solo ${currentPeriod?.mes || ''} ${currentPeriod?.anio || ''}`.trim()
          : rhDraft.modo === 'rango'
            ? `Del ${rhDraft.desde} al ${rhDraft.hasta}`
            : 'Permanente hasta retirar';

      requestWorkerAuth(
        `Guardar RH de ${fullName} (S/ ${cleanSueldo} · ${durationDesc})`,
        async () => {
          let syncStats = { created: 0, updated: 0 };
          mutate((d) => {
            let prof = d.profiles.find((f) => f.persona === targetId);
            if (!prof) {
              prof = { persona: targetId, nacimiento: '', observaciones: '' };
              d.profiles.push(prof);
            }
            prof.rhConfig = {
              activo: true,
              empresa: nextEmpresa,
              cargo: rhDraft.cargo.trim(),
              proyecto: rhDraft.proyecto.trim(),
              sueldo: cleanSueldo,
              modo: rhDraft.modo,
              desde: rhDraft.modo === 'rango' ? rhDraft.desde : undefined,
              hasta: rhDraft.modo === 'rango' ? rhDraft.hasta : undefined,
              periodoUnico: rhDraft.modo === 'mes' && pid ? pid : undefined,
            };
            syncStats = applyWorkerRegimesToOpenPeriods(d, targetId, 'RH', pid);
            addAudit(
              d,
              'Configurar RH',
              `${fullName}: ${nextEmpresa} S/ ${cleanSueldo} (${durationDesc})`
            );
          });
          const diffInfo =
            prevRh?.activo && prevRh.sueldo !== cleanSueldo
              ? `Monto RH: S/ ${prevRh.sueldo} → S/ ${cleanSueldo}`
              : `Monto RH: S/ ${cleanSueldo}`;
          await recordWorkerLog({
            accion: 'Configurar sueldo RH',
            trabajador: fullName,
            personaId: targetId,
            categoria: 'sueldo',
            empresa: nextEmpresa,
            detalle: `${nextEmpresa} · ${diffInfo} · ${durationDesc} · Aplicado a ${syncStats.created + syncStats.updated} periodo(s)`,
          });
          toast('RH guardado y aplicado');
        }
      );
    } catch (err) {
      alertError('Sueldo RH', err);
    }
  };

  const handleRemoveRhConfig = () => {
    if (!activePerson) return;
    const fullName = `${activePerson.apellidos} ${activePerson.nombres}`.trim();
    const targetId = activePerson.id;
    const openRhLink = currentMonthLinks.find((p) => /\brh\b|honorario/i.test(p.regimen));
    const emp = activeProfile?.rhConfig?.empresa || openRhLink?.empresa || '';
    const sueldoPrev = activeProfile?.rhConfig?.sueldo || openRhLink?.sueldo || '0.00';

    requestWorkerAuth(
      `Quitar sueldo RH de ${fullName}`,
      async (reason) => {
        mutate((d) => {
          const prof = d.profiles.find((f) => f.persona === targetId);
          if (prof?.rhConfig) {
            prof.rhConfig.activo = false;
          }
          if (pid) {
            const openRh = d.pays.find(
              (p) =>
                p.periodo === pid &&
                !p.eliminado &&
                p.persona === targetId &&
                /\brh\b|honorario/i.test(p.regimen) &&
                (p.estado || '').toUpperCase() !== 'PAGADO'
            );
            if (openRh) {
              deleteOrRestoreItem(d, 'pagos', openRh.id, false);
            }
          }
          addAudit(
            d,
            'Quitar RH',
            `${fullName}${reason ? ` · Motivo: ${reason}` : ''}`
          );
        });
        await recordWorkerLog({
          accion: 'Quitar sueldo RH',
          trabajador: fullName,
          personaId: targetId,
          categoria: 'sueldo',
          empresa: emp,
          motivo: reason || '',
          detalle: `${emp || 'RH'} · S/ ${sueldoPrev}${
            currentPeriod ? ` · Retirado en ${currentPeriod.mes} ${currentPeriod.anio}` : ''
          }`,
        });
        toast('RH retirado y motivo registrado');
      },
      {
        requireReason: true,
        reasonLabel: '¿Por qué quitas el RH?',
        reasonPlaceholder: 'Ej: Término de servicio por honorarios, no prestó servicios este mes...',
      }
    );
  };

  const handleSaveLinkModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePerson) return;
    try {
      if (
        !linkForm.empresa.trim() ||
        !linkForm.regimen.trim() ||
        (editingLinkId && !linkForm.sueldo) ||
        (linkForm.sueldo.trim() !== '' && dec(linkForm.sueldo) < 0)
      ) {
        throw new Error('Completa empresa, régimen y sueldo válido');
      }
      const fullName = `${activePerson.apellidos} ${activePerson.nombres}`.trim();
      const targetPersonId = activePerson.id;
      const cleanSueldo = linkForm.sueldo.trim() ? moneyStr(linkForm.sueldo) : '';

      if (editingLinkId) {
        const targetLinkId = editingLinkId;
        const prevPay = db.pays.find((x) => x.id === targetLinkId);
        const diffs: string[] = [];
        if (prevPay) {
          if (prevPay.empresa !== linkForm.empresa.trim()) diffs.push(`Empresa: ${prevPay.empresa} → ${linkForm.empresa.trim()}`);
          if (prevPay.regimen !== linkForm.regimen.trim()) diffs.push(`Régimen: ${prevPay.regimen} → ${linkForm.regimen.trim()}`);
          if (moneyStr(prevPay.sueldo || '0') !== cleanSueldo) diffs.push(`Sueldo: S/ ${moneyStr(prevPay.sueldo || '0')} → S/ ${cleanSueldo}`);
          if ((prevPay.cargo || '') !== linkForm.cargo.trim()) diffs.push(`Cargo: ${prevPay.cargo || '—'} → ${linkForm.cargo.trim() || '—'}`);
          if ((prevPay.proyecto || '') !== linkForm.proyecto.trim()) diffs.push(`Proyecto: ${prevPay.proyecto || '—'} → ${linkForm.proyecto.trim() || '—'}`);
        }
        requestWorkerAuth(
          `Editar vínculo ${linkForm.empresa.trim()} (${linkForm.regimen.trim()}) de ${fullName}`,
          async () => {
            mutate((d) => {
              const pay = getWritablePay(d, targetLinkId);
              pay.empresa = linkForm.empresa.trim();
              pay.regimen = linkForm.regimen.trim();
              pay.cargo = linkForm.cargo.trim();
              pay.proyecto = linkForm.proyecto.trim();
              pay.sueldo = cleanSueldo;
              pay.estado_laboral = linkForm.estado_laboral.trim() || 'Activo';
              pay.importe_validado = 0;
              addAudit(d, 'Editar vínculo desde ficha', pay.id);
            });
            await recordWorkerLog({
              accion: 'Editar vínculo salarial',
              trabajador: fullName,
              personaId: targetPersonId,
              categoria: 'sueldo',
              empresa: linkForm.empresa.trim(),
              detalle:
                diffs.join(' · ') ||
                `${linkForm.empresa.trim()} · ${linkForm.regimen.trim()} · S/ ${cleanSueldo}`,
            });
            setAddLinkOpen(false);
            setEditingLinkId(null);
            toast('Vínculo actualizado');
          }
        );
      } else {
        if (!pid || !currentPeriod || currentPeriod.cerrado) {
          throw new Error('Selecciona un periodo abierto.');
        }
        requestWorkerAuth(
          `Agregar vínculo ${linkForm.empresa.trim()} (${linkForm.regimen.trim()}) a ${fullName}`,
          async () => {
            mutate((d) => {
              const id = uid();
              d.pays.push({
                id,
                periodo: pid,
                persona: targetPersonId,
                empresa: linkForm.empresa.trim(),
                regimen: linkForm.regimen.trim(),
                cargo: linkForm.cargo.trim(),
                proyecto: linkForm.proyecto.trim(),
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
                estado_laboral: linkForm.estado_laboral.trim() || 'Activo',
                importe_validado: 0,
              });
              addAudit(d, 'Crear vínculo', id);
            });
            await recordWorkerLog({
              accion: 'Agregar vínculo salarial',
              trabajador: fullName,
              personaId: targetPersonId,
              categoria: 'sueldo',
              empresa: linkForm.empresa.trim(),
              detalle: `${currentPeriod.mes} ${currentPeriod.anio} · ${linkForm.empresa.trim()} (${linkForm.regimen.trim()}) · S/ ${cleanSueldo}`,
            });
            setAddLinkOpen(false);
            toast('Vínculo agregado al mes');
          }
        );
      }
    } catch (err) {
      alertError('Vínculo salarial', err);
    }
  };

  const handleOpenBank = (payId: string) => {
    const r = db.pays.find((p) => p.id === payId);
    if (!r) return;
    confirm({
      title: 'Confidencial',
      message: '¿Mostrar datos bancarios completos?',
      onConfirm: () => {
        const d = safeJson<Record<string, any>>(r.datos, {});
        const orig = d.original || [];
        const b = d.banco || {};
        setBankForm({
          'Fecha de ingreso': b['Fecha de ingreso'] ?? orig[8] ?? '',
          BCP: b['BCP'] ?? orig[14] ?? '',
          Interbank: b['Interbank'] ?? orig[15] ?? '',
          BBVA: b['BBVA'] ?? orig[16] ?? '',
          CCI: b['CCI'] ?? '',
          Moneda: b['Moneda'] ?? orig[17] ?? 'PEN',
        });
        setBankPayId(payId);
      },
    });
  };

  const handleSaveBank = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankPayId || !activePerson) return;
    const fullName = `${activePerson.apellidos} ${activePerson.nombres}`.trim();
    const targetPersonId = activePerson.id;
    const targetPayId = bankPayId;
    const bankPay = db.pays.find((x) => x.id === targetPayId);
    requestWorkerAuth(`Actualizar datos bancarios de ${fullName}`, async () => {
      try {
        mutate((d) => {
          const r = getWritablePay(d, targetPayId);
          const data = safeJson<Record<string, any>>(r.datos, {});
          data.banco = bankForm;
          r.datos = JSON.stringify(data);
          addAudit(d, 'Editar datos bancarios', r.id);
        });
        await recordWorkerLog({
          accion: 'Editar datos bancarios',
          trabajador: fullName,
          personaId: targetPersonId,
          categoria: 'personal',
          empresa: bankPay?.empresa || '',
          detalle: `Vínculo #${targetPayId.slice(0, 8)} · Moneda ${bankForm.Moneda || 'PEN'} · BCP:${bankForm.BCP || '—'} · BBVA:${bankForm.BBVA || '—'}`,
        });
        setBankPayId(null);
        toast('Datos bancarios actualizados');
      } catch (err) {
        alertError('Datos bancarios', err);
      }
    });
  };

  const handleSaveJust = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (!justForm.payId) throw new Error('Selecciona un vínculo');
      if (!justForm.tipo.trim() || !justForm.motivo.trim()) {
        throw new Error('Completa tipo y motivo');
      }
      mutate((d) => {
        checkDateInPeriod(d, justForm.payId, justForm.fecha);
        if (justForm.id) {
          const j = d.justifications.find((x) => x.id === justForm.id);
          if (j) {
            j.fecha = justForm.fecha;
            j.tipo = justForm.tipo.trim();
            j.motivo = justForm.motivo.trim();
            j.estado = justForm.estado;
            addAudit(d, 'Editar justificación', j.id);
          }
        } else {
          const id = uid();
          d.justifications.push({
            id,
            pago: justForm.payId,
            fecha: justForm.fecha,
            tipo: justForm.tipo.trim(),
            motivo: justForm.motivo.trim(),
            estado: justForm.estado,
            eliminado: 0,
          });
          addAudit(d, 'Justificación', id);
        }
      });
      if (activePerson) {
        const payRow = db.pays.find((x) => x.id === justForm.payId);
        void recordWorkerLog({
          accion: justForm.id ? 'Editar justificación' : 'Registrar justificación',
          trabajador: `${activePerson.apellidos} ${activePerson.nombres}`.trim(),
          personaId: activePerson.id,
          categoria: 'asistencia',
          empresa: payRow?.empresa || '',
          motivo: justForm.motivo.trim(),
          detalle: `${justForm.fecha} · ${justForm.tipo.trim()} · Estado: ${justForm.estado}`,
        });
      }
      setJustModalOpen(false);
      toast('Justificación guardada');
    } catch (err) {
      alertError('Justificación', err);
    }
  };

  const handleDeletePerson = (personId: string, fullName: string) => {
    requestWorkerAuth(
      `Eliminar ficha permanente de ${fullName}`,
      async (reason) => {
        try {
          const docsToDelete = (db.workerDocs || []).filter(
            (w) => w.persona === personId
          );
          mutate((d) => {
            deletePerson(d, personId);
            d.workerDocs = (d.workerDocs || []).filter(
              (w) => w.persona !== personId
            );
          });
          for (const doc of docsToDelete) {
            await deleteProtectedFile(doc.id);
          }
          await recordWorkerLog({
            accion: 'Eliminar ficha de trabajador',
            trabajador: fullName,
            personaId: personId,
            categoria: 'personal',
            motivo: reason || '',
            detalle: `Ficha y ${docsToDelete.length} documento(s) del legajo eliminados`,
          });
          if (selectedId === personId) setSelectedId(null);
          if (activeProfileId === personId) closeProfile();
          toast('Ficha eliminada');
        } catch (err) {
          alertError('Eliminar ficha', err);
        }
      },
      {
        requireReason: true,
        reasonLabel: '¿Por qué eliminas la ficha de este trabajador?',
        reasonPlaceholder: 'Ej: Cese definitivo, registro duplicado...',
      }
    );
  };

  const handleTrashLink = (pay: PayLink) => {
    if (!activePerson) return;
    const fullName = `${activePerson.apellidos} ${activePerson.nombres}`.trim();
    const targetPersonId = activePerson.id;
    requestWorkerAuth(
      `Retirar vínculo ${pay.empresa} (${pay.regimen}) de ${fullName}`,
      async (reason) => {
        try {
          mutate((d) => {
            deleteOrRestoreItem(d, 'pagos', pay.id, false);
            addAudit(
              d,
              'Retirar vínculo salarial',
              `${fullName} · ${pay.empresa} (${pay.regimen})${reason ? ` · Motivo: ${reason}` : ''}`
            );
          });
          await recordWorkerLog({
            accion: 'Retirar vínculo salarial',
            trabajador: fullName,
            personaId: targetPersonId,
            categoria: 'sueldo',
            empresa: pay.empresa,
            motivo: reason || '',
            detalle: `${pay.empresa} · ${pay.regimen} · S/ ${pay.sueldo || '0.00'}`,
          });
          toast('Vínculo enviado a Papelera y motivo registrado');
        } catch (err) {
          alertError('Eliminar vínculo', err);
        }
      },
      {
        requireReason: true,
        reasonLabel: `¿Por qué retiras ${pay.regimen} de ${pay.empresa}?`,
        reasonPlaceholder: 'Ej: Cese en este vínculo, reemplazo por otro régimen, corrección de mes...',
      }
    );
  };

  const handleQuickApproveAtt = (att: AttendanceRecord, link: PayLink) => {
    if (!activePerson) return;
    if (!currentPeriod || currentPeriod.cerrado) {
      alertError('Aprobar jornada', 'El periodo seleccionado está cerrado.');
      return;
    }
    if ((link.estado || '').toUpperCase() === 'PAGADO') {
      alertError('Aprobar jornada', 'Pago confirmado: reabrir el pago antes de aprobar jornadas.');
      return;
    }
    if (att.esperados === null || att.minutos === null || att.estado === 'Pendiente') {
      toast('Completa o revisa las marcaciones antes de aprobar.');
      closeProfile();
      onEditAttendance(link.id, att.id);
      return;
    }
    try {
      mutate((d) => {
        approveAttendanceBatch(d, [att.id]);
      });
      void recordWorkerLog({
        accion: 'Jornada aprobada desde ficha',
        trabajador: `${activePerson.apellidos} ${activePerson.nombres}`.trim(),
        personaId: activePerson.id,
        categoria: 'asistencia',
        empresa: link.empresa,
        detalle: `Fecha ${att.fecha} · Efectivos: ${durationLabel(att.minutos)} · Esperados: ${durationLabel(att.esperados)}`,
      });
      toast(`Jornada del ${att.fecha} aprobada.`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Revisa la jornada antes de aprobar.');
      closeProfile();
      onEditAttendance(link.id, att.id);
    }
  };

  const handleProtectedDocUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activePerson) return;

    try {
      if (file.size > 25 * 1024 * 1024) {
        throw new Error('El documento supera el límite de 25 MB.');
      }
      const isPdfOrImg =
        file.type === 'application/pdf' ||
        file.type.startsWith('image/') ||
        /\.pdf$/i.test(file.name);
      if (!isPdfOrImg) {
        throw new Error('Sube un archivo PDF o una imagen (DNI, CV, Contrato, etc.).');
      }
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const sha256 = await sha256HexBytes(bytes);
      const mimeType =
        file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : 'application/octet-stream');
      const fullName = `${activePerson.apellidos} ${activePerson.nombres}`.trim();
      const targetPersonId = activePerson.id;
      const chosenCategory = docCategory;
      const docId = uid();

      requestWorkerAuth(
        `Guardar ${chosenCategory} (${file.name}) en bóveda de ${fullName}`,
        async () => {
          const { almacen, sha256: vaultSha } = await saveProtectedFile(docId, bytes);
          const meta: WorkerDocumentMeta = {
            id: docId,
            persona: targetPersonId,
            categoria: chosenCategory,
            nombre: file.name,
            mimeType,
            sizeBytes: bytes.byteLength,
            fechaSubida: new Date().toISOString().slice(0, 19).replace('T', ' '),
            sha256: vaultSha || sha256,
            almacen,
          };
          mutate((d) => {
            d.workerDocs = [meta, ...(d.workerDocs || [])];
            addAudit(d, 'Guardar documento legajo', `${fullName}: ${chosenCategory} (${file.name})`);
          });
          await recordWorkerLog({
            accion: 'Subir documento protegido',
            trabajador: fullName,
            personaId: targetPersonId,
            categoria: 'documento',
            detalle: `${chosenCategory}: ${file.name} (${formatBytes(bytes.byteLength)}, ${almacen === 'pc_hidden' ? 'Carpeta oculta PC' : 'Bóveda local'})`,
          });
          toast(
            almacen === 'pc_hidden'
              ? 'Documento guardado cifrado en carpeta oculta del equipo'
              : 'Documento guardado en bóveda protegida'
          );
        }
      );
    } catch (err) {
      alertError('Documento del legajo', err);
    }
  };

  const handleOpenProtectedDoc = async (meta: WorkerDocumentMeta) => {
    try {
      const blobUrl = await readProtectedFileAsBlobUrl(meta.id, meta.mimeType);
      closeDocPreview();
      setDocPreview({ meta, blobUrl });
    } catch (err) {
      alertError('Abrir documento protegido', err);
    }
  };

  const handleDownloadProtectedDoc = async (meta: WorkerDocumentMeta) => {
    try {
      const blobUrl = await readProtectedFileAsBlobUrl(meta.id, meta.mimeType);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = meta.nombre;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    } catch (err) {
      alertError('Descargar documento', err);
    }
  };

  const handleDeleteProtectedDoc = (meta: WorkerDocumentMeta) => {
    if (!activePerson) return;
    const fullName = `${activePerson.apellidos} ${activePerson.nombres}`.trim();
    const targetPersonId = activePerson.id;
    requestWorkerAuth(
      `Eliminar ${meta.categoria} (${meta.nombre}) de ${fullName}`,
      async (reason) => {
        try {
          await deleteProtectedFile(meta.id);
          mutate((d) => {
            d.workerDocs = (d.workerDocs || []).filter((w) => w.id !== meta.id);
            addAudit(d, 'Eliminar documento legajo', `${fullName}: ${meta.nombre}`);
          });
          if (docPreview?.meta.id === meta.id) {
            closeDocPreview();
          }
          await recordWorkerLog({
            accion: 'Eliminar documento protegido',
            trabajador: fullName,
            personaId: targetPersonId,
            categoria: 'documento',
            motivo: reason || '',
            detalle: `${meta.categoria}: ${meta.nombre}`,
          });
          toast('Documento eliminado del legajo');
        } catch (err) {
          alertError('Eliminar documento', err);
        }
      },
      {
        requireReason: true,
        reasonLabel: '¿Por qué eliminas este documento protegido?',
        reasonPlaceholder: 'Ej: Documento vencido o reemplazado por versión actualizada...',
      }
    );
  };

  const openPersonProfile = (personId: string, initialTab: ProfileTab = 'Datos personales') => {
    setTab(initialTab);
    setProfilePersonId(personId);
  };

  return (
    <div className="flex flex-col h-full min-h-0 gap-3">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[20px] font-semibold tracking-tight">Personal</h1>
            <PageHelpButton moduleName="Personal" />
          </div>
          <p className="text-[12.5px] text-[var(--muted)]">
            Fichas permanentes, fotos, Planilla / RH y documentos protegidos por contraseña.
          </p>
        </div>

        <div data-tour="personal-actions" className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre o DNI..."
              className="bg-[var(--surface)] border border-[var(--border)] rounded-[6px] pl-8 pr-2.5 py-1.5 text-[13px] w-52 outline-none focus:border-[var(--primary)]"
            />
          </div>

          {/* View Mode Selector: Por cuadros | Solo nombres | Tabla */}
          <div className="inline-flex items-center gap-0.5 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[6px] p-0.5 text-[12px]">
            {(
              [
                ['cards', 'Por cuadros', LayoutGrid],
                ['names', 'Solo nombres', List],
                ['table', 'Tabla', Table2],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setViewMode(id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[5px] cursor-pointer whitespace-nowrap transition-colors ${
                  viewMode === id
                    ? 'bg-[var(--surface)] text-[var(--text)] font-medium border border-[var(--border)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <Button onClick={onOpenImport}>
            <Upload className="w-3.5 h-3.5" />
            <span>Importar Excel</span>
          </Button>
          <Button
            disabled={!pid}
            onClick={() => {
              try {
                if (pid) exportTemplateV3(db, pid);
              } catch (err) {
                alertError('Plantilla', err);
              }
            }}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Plantilla V3</span>
          </Button>
          <Button
            kind="primary"
            onClick={() => {
              setEditingPersonId(null);
              setPersonForm({
                apellidos: '',
                nombres: '',
                dni: '',
                nacimiento: '',
                observaciones: '',
              });
              setNewLinkEnabled(Boolean(currentPeriod && !currentPeriod.cerrado));
              setNewLinkCompany(company === 'Todas' ? '' : company);
              setNewLinkRegime('');
              setNewLinkSalary('');
              setNewPersonOpen(true);
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nueva ficha</span>
          </Button>
        </div>
      </div>

      {/* Main Content Area: Cards / Names / Table */}
      <div
        data-tour="personal-list"
        className="flex-1 min-h-0 bg-[var(--surface)] border border-[var(--border)] rounded-[8px] overflow-auto"
      >
        {peopleList.length === 0 ? (
          <div className="p-10 text-center text-[var(--muted)] text-[13px]">
            No hay trabajadores que coincidan con la búsqueda.
          </div>
        ) : viewMode === 'cards' ? (
          <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {peopleList.map(({ person, profile, monthLinks, docsCount }) => {
              const fullName = `${person.apellidos} ${person.nombres}`.trim();
              const isSelected = selectedId === person.id;
              const monthSum = monthLinks.reduce((acc, l) => acc + dec(l.sueldo), 0);
              return (
                <div
                  key={person.id}
                  onClick={() => setSelectedId(person.id)}
                  onDoubleClick={() => openPersonProfile(person.id)}
                  className={`border rounded-[8px] p-3.5 flex flex-col gap-3 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--selected)] border-[var(--primary)]'
                      : 'bg-[var(--bg)] border-[var(--border)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {profile?.foto ? (
                      <img
                        src={profile.foto}
                        alt={fullName}
                        className="w-12 h-12 rounded-[8px] object-cover border border-[var(--border)] shrink-0 bg-[var(--surface)]"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-[8px] bg-[var(--primary-soft)] text-[var(--primary)] border border-[var(--border)] flex items-center justify-center font-semibold text-[14px] shrink-0">
                        {getInitials(person.apellidos, person.nombres)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-[13.5px] leading-snug truncate" title={fullName}>
                        {person.apellidos}
                      </div>
                      <div className="text-[12.5px] text-[var(--muted)] truncate">
                        {person.nombres}
                      </div>
                      <div className="text-[11.5px] font-mono tabular-nums text-[var(--muted)] mt-0.5">
                        {person.dni ? `DNI ••••${person.dni.slice(-4)}` : 'Sin DNI'}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--border)] text-[12px]">
                    <div>
                      <div className="text-[var(--muted)] text-[11px]">Mes / Regímenes</div>
                      <div className="font-mono tabular-nums font-medium">
                        {monthLinks.length > 0
                          ? `${monthLinks.map((l) => l.regimen).join(' + ')}`
                          : profile?.planillaFija?.activo || profile?.rhConfig?.activo
                            ? 'Configurado'
                            : 'Sin vínculo'}
                      </div>
                      {monthSum > 0 && (
                        <div className="text-[11px] font-mono tabular-nums text-[var(--primary)]">
                          {formatMoney(monthSum)}
                        </div>
                      )}
                    </div>
                    <div className="text-right">
                      <div className="text-[var(--muted)] text-[11px]">Legajo PDF</div>
                      <div className="font-mono tabular-nums font-medium">
                        {docsCount} archivo(s)
                      </div>
                    </div>
                  </div>

                  <div
                    className="flex items-center justify-between gap-2 pt-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      size="sm"
                      className="flex-1"
                      onClick={() => openPersonProfile(person.id)}
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>Abrir ficha</span>
                    </Button>
                    <Button
                      size="sm"
                      kind="danger"
                      onClick={() => handleDeletePerson(person.id, fullName)}
                      title="Eliminar ficha permanente"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : viewMode === 'names' ? (
          <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
            {peopleList.map(({ person }) => {
              const isSelected = selectedId === person.id;
              return (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(person.id);
                    openPersonProfile(person.id);
                  }}
                  className={`px-3 py-2 rounded-[6px] border text-left text-[13px] font-medium truncate transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--selected)] border-[var(--primary)] text-[var(--text)]'
                      : 'bg-[var(--bg)] border-[var(--border)] hover:border-[var(--primary)] text-[var(--text)]'
                  }`}
                  title={`${person.apellidos} ${person.nombres}`}
                >
                  {person.apellidos}, {person.nombres}
                </button>
              );
            })}
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)]">
              <tr>
                <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)]">
                  Trabajador
                </th>
                <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)]">
                  Nombres
                </th>
                <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)]">
                  Cumpleaños
                </th>
                <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)] text-right">
                  Vínculos en el mes
                </th>
                <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)] text-right">
                  Legajo
                </th>
                <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)] text-right">
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody>
              {peopleList.map(({ person, profile, monthCount, docsCount }, idx) => (
                <tr
                  key={person.id}
                  onClick={() => setSelectedId(person.id)}
                  onDoubleClick={() => openPersonProfile(person.id)}
                  className={`border-b border-[var(--border)] cursor-pointer ${
                    selectedId === person.id
                      ? 'bg-[var(--selected)]'
                      : idx % 2
                        ? 'bg-[var(--row-alt)] hover:bg-[var(--hover)]'
                        : 'hover:bg-[var(--hover)]'
                  }`}
                >
                  <td className="px-3.5 py-2 font-medium">
                    <div className="flex items-center gap-2.5">
                      {profile?.foto ? (
                        <img
                          src={profile.foto}
                          alt={person.apellidos}
                          className="w-7 h-7 rounded-[5px] object-cover border border-[var(--border)] shrink-0"
                        />
                      ) : (
                        <div className="w-7 h-7 rounded-[5px] bg-[var(--primary-soft)] text-[var(--primary)] flex items-center justify-center text-[11px] font-semibold shrink-0">
                          {getInitials(person.apellidos, person.nombres)}
                        </div>
                      )}
                      <span>{person.apellidos}</span>
                    </div>
                  </td>
                  <td className="px-3.5 py-2">{person.nombres}</td>
                  <td className="px-3.5 py-2 font-mono text-[12px] text-[var(--muted)]">
                    {profile?.nacimiento || 'Sin registrar'}
                  </td>
                  <td className="px-3.5 py-2 text-right font-mono tabular-nums">
                    {monthCount}
                  </td>
                  <td className="px-3.5 py-2 text-right font-mono tabular-nums text-[var(--muted)]">
                    {docsCount} PDF
                  </td>
                  <td className="px-3.5 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex items-center gap-1.5">
                      <Button size="sm" onClick={() => openPersonProfile(person.id)}>
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>Abrir ficha</span>
                      </Button>
                      <Button
                        size="sm"
                        kind="danger"
                        onClick={() =>
                          handleDeletePerson(
                            person.id,
                            `${person.apellidos} ${person.nombres}`.trim()
                          )
                        }
                        title="Eliminar ficha permanente"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Hidden inputs for worker photo, legajo PDF and OCR docs */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handlePhotoSelect}
      />
      <input
        ref={docInputRef}
        type="file"
        accept=".pdf,image/*"
        className="hidden"
        onChange={handleProtectedDocUpload}
      />
      <input
        ref={ocrDocInputRef}
        type="file"
        multiple
        accept=".png,.jpg,.jpeg,.webp,.pdf"
        className="hidden"
        onChange={(e) => {
          void handleFichaOcrUploadFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Profile Modal */}
      <Modal
        open={Boolean(activePerson)}
        onClose={closeProfile}
        title={activePerson ? `${activePerson.apellidos} ${activePerson.nombres}` : ''}
        subtitle={`Ficha permanente · ${
          currentPeriod ? `${currentPeriod.anio} / ${currentPeriod.mes}` : 'Sin mes seleccionado'
        }`}
        maxWidth="max-w-5xl"
        footer={
          <div className="ml-auto">
            <Button onClick={closeProfile}>Cerrar</Button>
          </div>
        }
      >
        {activePerson && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1 bg-[var(--surface-subtle)] p-1 rounded-[6px]">
              {(
                [
                  'Datos personales',
                  'Sueldos (Planilla / RH)',
                  'Asistencia',
                  'Justificaciones',
                  'Documentos',
                  'Cumpleaños',
                ] as ProfileTab[]
              ).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={`px-3 py-1 text-[12.5px] rounded-[5px] cursor-pointer transition-colors ${
                    tab === t
                      ? 'bg-[var(--surface)] text-[var(--text)] font-semibold shadow-xs'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="bg-[var(--bg)] border border-[var(--border)] rounded-[8px] p-4 min-h-[280px]">
              {tab === 'Datos personales' && (
                <div className="flex flex-col sm:flex-row gap-5 text-[13px]">
                  {/* Photo block */}
                  <div className="flex flex-col items-start gap-2.5 shrink-0">
                    {activeProfile?.foto ? (
                      <img
                        src={activeProfile.foto}
                        alt={activePerson.apellidos}
                        className="w-24 h-24 rounded-[8px] object-cover border border-[var(--border)] bg-[var(--surface)]"
                      />
                    ) : (
                      <div className="w-24 h-24 rounded-[8px] bg-[var(--primary-soft)] text-[var(--primary)] border border-[var(--border)] flex items-center justify-center font-semibold text-[24px]">
                        {getInitials(activePerson.apellidos, activePerson.nombres)}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      <Button size="sm" onClick={() => photoInputRef.current?.click()}>
                        <Camera className="w-3.5 h-3.5" />
                        <span>{activeProfile?.foto ? 'Cambiar foto' : 'Subir foto'}</span>
                      </Button>
                      {activeProfile?.foto && (
                        <Button size="sm" kind="danger" onClick={handleRemovePhoto}>
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Details block */}
                  <div className="flex-1 space-y-2.5">
                    <div>
                      <strong>Apellidos:</strong> {activePerson.apellidos}
                    </div>
                    <div>
                      <strong>Nombres:</strong> {activePerson.nombres}
                    </div>
                    <div>
                      <strong>DNI:</strong>{' '}
                      <span className="font-mono">
                        {activePerson.dni ? `••••${activePerson.dni.slice(-4)}` : 'Sin registrar'}
                      </span>
                    </div>
                    <div>
                      <strong>Observaciones:</strong> {activeProfile?.observaciones || '—'}
                    </div>
                    <div className="pt-2 flex flex-wrap gap-2">
                      <Button
                        onClick={() => {
                          setEditingPersonId(activePerson.id);
                          setPersonForm({
                            apellidos: activePerson.apellidos,
                            nombres: activePerson.nombres,
                            dni: activePerson.dni,
                            nacimiento: activeProfile?.nacimiento || '',
                            observaciones: activeProfile?.observaciones || '',
                          });
                          setNewPersonOpen(true);
                        }}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Editar datos</span>
                      </Button>
                      <Button onClick={() => setTab('Sueldos (Planilla / RH)')}>
                        <span>Configurar Planilla / RH</span>
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {tab === 'Sueldos (Planilla / RH)' && (
                <div className="space-y-4">
                  {/* Combined Month Banner */}
                  <div className="px-3.5 py-2.5 bg-[var(--surface)] border border-[var(--border)] rounded-[8px] flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[12px] text-[var(--muted)]">
                        Sueldo total combinado en {currentPeriod ? `${currentPeriod.mes} ${currentPeriod.anio}` : 'el periodo'}
                      </div>
                      <div className="text-[18px] font-semibold font-mono tabular-nums text-[var(--text)]">
                        {formatMoney(combinedMonthTotal)}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--muted)]">
                      {currentMonthLinks.length === 0 ? (
                        <span>Sin vínculos activos en este mes</span>
                      ) : (
                        currentMonthLinks.map((l) => (
                          <span key={l.id} className="font-mono tabular-nums">
                            {l.empresa} ({l.regimen}):{' '}
                            <strong className="text-[var(--text)]">{formatMoney(l.sueldo)}</strong>
                          </span>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Dual Regimes: Planilla Permanente + RH con Duración */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* Planilla Permanente Card */}
                    <form
                      onSubmit={handleSavePlanillaConfig}
                      className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] p-3.5 space-y-2.5 text-[12.5px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-[13.5px]">Planilla (permanente)</div>
                          <div className="text-[11.5px] text-[var(--muted)]">
                            Se mantiene mes a mes hasta que decidas quitarla.
                          </div>
                        </div>
                        <StatusBadge
                          text={activeProfile?.planillaFija?.activo ? 'Activa' : 'Sin configurar'}
                          tone={activeProfile?.planillaFija?.activo ? 'success' : 'neutral'}
                        />
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {KNOWN_COMPANIES.map((comp) => (
                          <button
                            key={comp}
                            type="button"
                            onClick={() => setPlanillaDraft({ ...planillaDraft, empresa: comp })}
                            className={`px-2 py-1 text-[11.5px] rounded-[5px] border cursor-pointer inline-flex items-center gap-1 ${
                              planillaDraft.empresa.toUpperCase() === comp
                                ? 'bg-[var(--primary-soft)] border-[var(--primary)] text-[var(--primary)] font-semibold'
                                : 'bg-[var(--bg)] border-[var(--border)]'
                            }`}
                          >
                            <CompanyLogo company={comp} size="xs" showLabel />
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] text-[var(--muted)] mb-0.5">
                            Empresa *
                          </label>
                          <input
                            type="text"
                            value={planillaDraft.empresa}
                            onChange={(e) =>
                              setPlanillaDraft({ ...planillaDraft, empresa: e.target.value })
                            }
                            className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--muted)] mb-0.5">
                            Sueldo mensual (S/) *
                          </label>
                          <input
                            type="number"
                            step="any"
                            placeholder="0.00"
                            value={planillaDraft.sueldo}
                            onChange={(e) =>
                              setPlanillaDraft({ ...planillaDraft, sueldo: e.target.value })
                            }
                            className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--muted)] mb-0.5">
                            Cargo
                          </label>
                          <input
                            type="text"
                            value={planillaDraft.cargo}
                            onChange={(e) =>
                              setPlanillaDraft({ ...planillaDraft, cargo: e.target.value })
                            }
                            className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--muted)] mb-0.5">
                            Proyecto
                          </label>
                          <input
                            type="text"
                            value={planillaDraft.proyecto}
                            onChange={(e) =>
                              setPlanillaDraft({ ...planillaDraft, proyecto: e.target.value })
                            }
                            className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <Button type="submit" kind="primary" size="sm">
                          <Lock className="w-3.5 h-3.5" />
                          <span>Guardar Planilla permanente</span>
                        </Button>
                        {hasActivePlanilla && (
                          <Button
                            type="button"
                            size="sm"
                            kind="danger"
                            onClick={handleRemovePlanillaConfig}
                          >
                            Quitar Planilla
                          </Button>
                        )}
                      </div>
                    </form>

                    {/* RH con Duración Card */}
                    <form
                      onSubmit={handleSaveRhConfig}
                      className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] p-3.5 space-y-2.5 text-[12.5px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-[13.5px]">RH (con duración)</div>
                          <div className="text-[11.5px] text-[var(--muted)]">
                            Para este mes, por rango de fechas o hasta que se retire.
                          </div>
                        </div>
                        <StatusBadge
                          text={activeProfile?.rhConfig?.activo ? 'Activo' : 'Sin configurar'}
                          tone={activeProfile?.rhConfig?.activo ? 'success' : 'neutral'}
                        />
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {KNOWN_COMPANIES.map((comp) => (
                          <button
                            key={comp}
                            type="button"
                            onClick={() => setRhDraft({ ...rhDraft, empresa: comp })}
                            className={`px-2 py-1 text-[11.5px] rounded-[5px] border cursor-pointer inline-flex items-center gap-1 ${
                              rhDraft.empresa.toUpperCase() === comp
                                ? 'bg-[var(--primary-soft)] border-[var(--primary)] text-[var(--primary)] font-semibold'
                                : 'bg-[var(--bg)] border-[var(--border)]'
                            }`}
                          >
                            <CompanyLogo company={comp} size="xs" showLabel />
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] text-[var(--muted)] mb-0.5">
                            Empresa *
                          </label>
                          <input
                            type="text"
                            value={rhDraft.empresa}
                            onChange={(e) =>
                              setRhDraft({ ...rhDraft, empresa: e.target.value })
                            }
                            className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--muted)] mb-0.5">
                            Monto RH (S/) *
                          </label>
                          <input
                            type="number"
                            step="any"
                            placeholder="0.00"
                            value={rhDraft.sueldo}
                            onChange={(e) =>
                              setRhDraft({ ...rhDraft, sueldo: e.target.value })
                            }
                            className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--muted)] mb-0.5">
                            Duración del RH
                          </label>
                          <select
                            value={rhDraft.modo}
                            onChange={(e) =>
                              setRhDraft({
                                ...rhDraft,
                                modo: e.target.value as 'mes' | 'rango' | 'permanente',
                              })
                            }
                            className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
                          >
                            <option value="mes">Solo este mes</option>
                            <option value="rango">Rango de fechas</option>
                            <option value="permanente">Permanente hasta retirar</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--muted)] mb-0.5">
                            Cargo / Proyecto
                          </label>
                          <input
                            type="text"
                            value={rhDraft.cargo}
                            placeholder="Cargo"
                            onChange={(e) =>
                              setRhDraft({ ...rhDraft, cargo: e.target.value })
                            }
                            className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
                          />
                        </div>
                      </div>

                      {rhDraft.modo === 'rango' && (
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] text-[var(--muted)] mb-0.5">
                              Desde fecha *
                            </label>
                            <input
                              type="date"
                              value={rhDraft.desde}
                              onChange={(e) =>
                                setRhDraft({ ...rhDraft, desde: e.target.value })
                              }
                              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[var(--muted)] mb-0.5">
                              Hasta fecha *
                            </label>
                            <input
                              type="date"
                              value={rhDraft.hasta}
                              onChange={(e) =>
                                setRhDraft({ ...rhDraft, hasta: e.target.value })
                              }
                              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 font-mono"
                            />
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <Button type="submit" kind="primary" size="sm">
                          <Lock className="w-3.5 h-3.5" />
                          <span>Guardar RH</span>
                        </Button>
                        {hasActiveRh && (
                          <Button
                            type="button"
                            size="sm"
                            kind="danger"
                            onClick={handleRemoveRhConfig}
                          >
                            Quitar RH
                          </Button>
                        )}
                      </div>
                    </form>
                  </div>

                  {/* Links history & inline edit */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[12.5px] font-semibold">
                        Vínculos mensuales registrados
                      </div>
                      <Button
                        size="sm"
                        disabled={!currentPeriod || Boolean(currentPeriod.cerrado)}
                        onClick={() => {
                          setEditingLinkId(null);
                          setLinkForm({
                            empresa: 'GPI',
                            regimen: 'Planilla',
                            cargo: '',
                            proyecto: '',
                            sueldo: '',
                            estado_laboral: 'Activo',
                          });
                          setAddLinkOpen(true);
                        }}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Agregar vínculo manual</span>
                      </Button>
                    </div>
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[6px] overflow-x-auto">
                      <table className="w-full text-left border-collapse text-[13px]">
                        <thead>
                          <tr className="bg-[var(--surface-subtle)] text-[12px] font-semibold text-[var(--muted)]">
                            <th className="px-3 py-1.5">Año</th>
                            <th className="px-3 py-1.5">Mes</th>
                            <th className="px-3 py-1.5">Empresa</th>
                            <th className="px-3 py-1.5">Régimen</th>
                            <th className="px-3 py-1.5">Cargo</th>
                            <th className="px-3 py-1.5 text-right">Sueldo</th>
                            <th className="px-3 py-1.5"></th>
                          </tr>
                        </thead>
                        <tbody>
                          {personLinks.map((l) => {
                            const per = db.periods.find((q) => q.id === l.periodo);
                            const canEdit =
                              per &&
                              !per.cerrado &&
                              (l.estado || '').toUpperCase() !== 'PAGADO';
                            return (
                              <tr key={l.id} className="border-t border-[var(--border)]">
                                <td className="px-3 py-1.5 font-mono">{per?.anio}</td>
                                <td className="px-3 py-1.5">{per?.mes}</td>
                                <td className="px-3 py-1.5">
                                  <CompanyLogo company={l.empresa} size="sm" showLabel />
                                </td>
                                <td className="px-3 py-1.5">{l.regimen}</td>
                                <td className="px-3 py-1.5">{l.cargo || '—'}</td>
                                <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                                  {formatMoney(l.sueldo)}
                                </td>
                                <td className="px-3 py-1.5 text-right">
                                  <div className="inline-flex items-center gap-1.5">
                                    {canEdit && (
                                      <Button
                                        size="sm"
                                        onClick={() => {
                                          setEditingLinkId(l.id);
                                          setLinkForm({
                                            empresa: l.empresa,
                                            regimen: l.regimen,
                                            cargo: l.cargo,
                                            proyecto: l.proyecto,
                                            sueldo: l.sueldo,
                                            estado_laboral: l.estado_laboral || 'Activo',
                                          });
                                          setAddLinkOpen(true);
                                        }}
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                        <span>Editar</span>
                                      </Button>
                                    )}
                                    <Button size="sm" onClick={() => handleOpenBank(l.id)}>
                                      Banco
                                    </Button>
                                    {per && !per.cerrado && (
                                      <Button
                                        size="sm"
                                        kind="danger"
                                        onClick={() => handleTrashLink(l)}
                                        title="Eliminar vínculo del mes"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </Button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {tab === 'Asistencia' && (
                <div className="space-y-3">
                  {currentMonthLinks.length === 0 ? (
                    <p className="text-[var(--muted)]">
                      No tiene vínculo en el mes seleccionado.
                    </p>
                  ) : (
                    <>
                      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[6px] overflow-x-auto">
                        <table className="w-full text-left border-collapse text-[13px]">
                          <thead>
                            <tr className="bg-[var(--surface-subtle)] text-[12px] font-semibold text-[var(--muted)]">
                              <th className="px-3 py-1.5">Fecha</th>
                              <th className="px-3 py-1.5">Vínculo</th>
                              <th className="px-3 py-1.5">Marcaciones</th>
                              <th className="px-3 py-1.5">Minutos</th>
                              <th className="px-3 py-1.5">Estado</th>
                              <th className="px-3 py-1.5">Revisión</th>
                            </tr>
                          </thead>
                          <tbody>
                            {currentMonthLinks.flatMap((l) =>
                              db.attendance
                                .filter((a) => a.pago === l.id && !a.eliminado)
                                .sort((a, b) => a.fecha.localeCompare(b.fecha))
                                .map((a) => (
                                  <tr
                                    key={a.id}
                                    onDoubleClick={() => {
                                      closeProfile();
                                      onEditAttendance(l.id, a.id);
                                    }}
                                    className="border-t border-[var(--border)] hover:bg-[var(--hover)] cursor-pointer"
                                  >
                                    <td className="px-3 py-1.5 font-mono text-[12px]">
                                      {a.fecha}
                                    </td>
                                    <td className="px-3 py-1.5">
                                      {l.empresa} / {l.regimen}
                                    </td>
                                    <td className="px-3 py-1.5 font-mono text-[12px]">
                                      {safeJson<string[]>(a.marcas, []).join(' ')}
                                    </td>
                                    <td className="px-3 py-1.5 font-mono tabular-nums">
                                      {a.minutos ?? ''}
                                    </td>
                                    <td className="px-3 py-1.5">{a.estado}</td>
                                    <td
                                      className="px-3 py-1.5"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <div className="inline-flex items-center gap-1.5">
                                        <StatusBadge
                                          text={a.aprobado ? 'Aprobado' : 'Pendiente'}
                                          tone={a.aprobado ? 'success' : 'warning'}
                                        />
                                        {!a.aprobado && currentPeriod && !currentPeriod.cerrado && (
                                          <Button
                                            size="sm"
                                            kind="primary"
                                            onClick={() => handleQuickApproveAtt(a, l)}
                                          >
                                            <Check className="w-3 h-3" />
                                            <span>Aprobar</span>
                                          </Button>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                ))
                            )}
                          </tbody>
                        </table>
                      </div>
                      <Button
                        disabled={!currentPeriod || Boolean(currentPeriod.cerrado)}
                        onClick={() => {
                          closeProfile();
                          onEditAttendance(currentMonthLinks[0].id);
                        }}
                      >
                        Registrar jornada
                      </Button>
                    </>
                  )}
                </div>
              )}

              {tab === 'Justificaciones' && (
                <div className="space-y-3">
                  {currentMonthLinks.length === 0 ? (
                    <p className="text-[var(--muted)]">
                      No tiene vínculo en el mes seleccionado.
                    </p>
                  ) : (
                    <>
                      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[6px] overflow-x-auto">
                        <table className="w-full text-left border-collapse text-[13px]">
                          <thead>
                            <tr className="bg-[var(--surface-subtle)] text-[12px] font-semibold text-[var(--muted)]">
                              <th className="px-3 py-1.5">Fecha</th>
                              <th className="px-3 py-1.5">Vínculo</th>
                              <th className="px-3 py-1.5">Tipo</th>
                              <th className="px-3 py-1.5">Motivo</th>
                              <th className="px-3 py-1.5">Estado</th>
                            </tr>
                          </thead>
                          <tbody>
                            {currentMonthLinks.flatMap((l) =>
                              db.justifications
                                .filter((j) => j.pago === l.id && !j.eliminado)
                                .map((j) => (
                                  <tr key={j.id} className="border-t border-[var(--border)]">
                                    <td className="px-3 py-1.5 font-mono text-[12px]">
                                      {j.fecha}
                                    </td>
                                    <td className="px-3 py-1.5">
                                      {l.empresa} / {l.regimen}
                                    </td>
                                    <td className="px-3 py-1.5">{j.tipo}</td>
                                    <td className="px-3 py-1.5">{j.motivo}</td>
                                    <td className="px-3 py-1.5">{j.estado}</td>
                                  </tr>
                                ))
                            )}
                          </tbody>
                        </table>
                      </div>
                      <Button
                        disabled={!currentPeriod || Boolean(currentPeriod.cerrado)}
                        onClick={() => {
                          setJustForm({
                            id: '',
                            payId: currentMonthLinks[0].id,
                            fecha: currentPeriod
                              ? `${currentPeriod.anio}-${String(
                                  MONTHS.indexOf(currentPeriod.mes as (typeof MONTHS)[number]) + 1
                                ).padStart(2, '0')}-01`
                              : '',
                            tipo: 'Permiso',
                            motivo: '',
                            estado: 'Pendiente',
                          });
                          setJustModalOpen(true);
                        }}
                      >
                        Nueva justificación
                      </Button>
                    </>
                  )}
                </div>
              )}

              {tab === 'Documentos' && (
                <div className="space-y-4">
                  {/* Protected Worker Legajo Section */}
                  <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 font-semibold text-[13.5px]">
                          <ShieldCheck className="w-4 h-4 text-[var(--success)]" />
                          <span>Legajo protegido (DNI, CV, Contrato, PDF)</span>
                        </div>
                        <p className="text-[11.5px] text-[var(--muted)]">
                          {window.electronWindow?.vault
                            ? 'Almacenamiento cifrado en carpeta oculta del sistema (solo lectura, protegido con contraseña).'
                            : 'Almacenamiento protegido por contraseña en el equipo.'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={docCategory}
                          onChange={(e) =>
                            setDocCategory(e.target.value as WorkerDocumentCategory)
                          }
                          className="bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 text-[12.5px]"
                        >
                          {DOC_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                        <Button
                          kind="primary"
                          size="sm"
                          onClick={() => docInputRef.current?.click()}
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Subir PDF / archivo</span>
                        </Button>
                      </div>
                    </div>

                    {workerVaultDocs.length === 0 ? (
                      <div className="py-5 text-center text-[12.5px] text-[var(--muted)] border border-dashed border-[var(--border)] rounded-[6px]">
                        Aún no hay documentos personales (DNI, CV, contrato) guardados para este trabajador.
                      </div>
                    ) : (
                      <div className="border border-[var(--border)] rounded-[6px] overflow-x-auto">
                        <table className="w-full text-left border-collapse text-[12.5px]">
                          <thead>
                            <tr className="bg-[var(--surface-subtle)] text-[11.5px] font-semibold text-[var(--muted)]">
                              <th className="px-3 py-1.5">Tipo</th>
                              <th className="px-3 py-1.5">Archivo</th>
                              <th className="px-3 py-1.5">Resguardo</th>
                              <th className="px-3 py-1.5 text-right">Tamaño</th>
                              <th className="px-3 py-1.5">Fecha</th>
                              <th className="px-3 py-1.5 text-right">Acciones</th>
                            </tr>
                          </thead>
                          <tbody>
                            {workerVaultDocs.map((doc) => (
                              <tr key={doc.id} className="border-t border-[var(--border)]">
                                <td className="px-3 py-1.5 font-medium">{doc.categoria}</td>
                                <td className="px-3 py-1.5 truncate max-w-[220px]" title={doc.nombre}>
                                  {doc.nombre}
                                </td>
                                <td className="px-3 py-1.5 text-[var(--muted)]">
                                  {doc.almacen === 'pc_hidden' ? 'Carpeta oculta PC' : 'Bóveda local'}
                                </td>
                                <td className="px-3 py-1.5 text-right font-mono tabular-nums text-[var(--muted)]">
                                  {formatBytes(doc.sizeBytes)}
                                </td>
                                <td className="px-3 py-1.5 font-mono tabular-nums text-[11.5px] text-[var(--muted)]">
                                  {doc.fechaSubida}
                                </td>
                                <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    <Button size="sm" onClick={() => handleOpenProtectedDoc(doc)}>
                                      <Eye className="w-3.5 h-3.5" />
                                      <span>Ver</span>
                                    </Button>
                                    <Button
                                      size="sm"
                                      onClick={() => handleDownloadProtectedDoc(doc)}
                                    >
                                      <Download className="w-3.5 h-3.5" />
                                    </Button>
                                    <Button
                                      size="sm"
                                      kind="danger"
                                      onClick={() => handleDeleteProtectedDoc(doc)}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Attendance / OCR Documents Section directly inside worker Ficha */}
                  <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[13.5px] font-semibold flex items-center gap-1.5">
                          <FileScan className="w-4 h-4 text-[var(--primary)]" />
                          <span>Lectura de documentos y asistencia (OCR)</span>
                        </div>
                        <p className="text-[11.5px] text-[var(--muted)]">
                          Sube, arrastra o pega (Ctrl+V) capturas de reloj o partes de asistencia directamente en la ficha de {activePerson.nombres}.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {currentMonthLinks.length > 0 && (
                          <select
                            value={ocrTargetPayId}
                            onChange={(e) => setOcrTargetPayId(e.target.value)}
                            className="bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 text-[12px]"
                          >
                            {currentMonthLinks.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.empresa} · {l.regimen}
                              </option>
                            ))}
                          </select>
                        )}
                        <Button
                          size="sm"
                          kind="primary"
                          disabled={!currentPeriod || Boolean(currentPeriod.cerrado)}
                          onClick={() => ocrDocInputRef.current?.click()}
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Cargar imagen / PDF OCR</span>
                        </Button>
                      </div>
                    </div>

                    <div
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        void handleFichaOcrUploadFiles(e.dataTransfer.files);
                      }}
                      onClick={() =>
                        currentPeriod &&
                        !currentPeriod.cerrado &&
                        ocrDocInputRef.current?.click()
                      }
                      className="border border-dashed border-[var(--border-strong)] bg-[var(--bg)] hover:bg-[var(--hover)] rounded-[6px] p-3 text-center text-[12.5px] text-[var(--muted)] cursor-pointer flex items-center justify-center gap-2 transition-colors"
                    >
                      <Upload className="w-4 h-4 text-[var(--primary)] shrink-0" />
                      <span>
                        Arrastra capturas PNG/JPG/WEBP o PDF aquí, haz clic o presiona Ctrl+V para adjuntarlas al mes actual
                      </span>
                    </div>

                    <div className="border border-[var(--border)] rounded-[6px] overflow-x-auto">
                      <table className="w-full text-left border-collapse text-[12.5px]">
                        <thead>
                          <tr className="bg-[var(--surface-subtle)] text-[11.5px] font-semibold text-[var(--muted)]">
                            <th className="px-3 py-1.5">Documento</th>
                            <th className="px-3 py-1.5">Vínculo</th>
                            <th className="px-3 py-1.5">Estado</th>
                            <th className="px-3 py-1.5 text-right">Acción</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(() => {
                            const monthPayMap = new Map(currentMonthLinks.map((l) => [l.id, l]));
                            const rowsForWorker = db.documents.filter(
                              (d) =>
                                !d.eliminado &&
                                d.periodo === pid &&
                                d.pago &&
                                monthPayMap.has(d.pago)
                            );
                            if (rowsForWorker.length === 0) {
                              return (
                                <tr>
                                  <td
                                    colSpan={4}
                                    className="px-3 py-4 text-center text-[12px] text-[var(--muted)]"
                                  >
                                    Sin capturas de asistencia cargadas para este trabajador en el mes actual.
                                  </td>
                                </tr>
                              );
                            }
                            return rowsForWorker.map((d) => {
                              const lnk = d.pago ? monthPayMap.get(d.pago) : undefined;
                              return (
                                <tr key={d.id} className="border-t border-[var(--border)]">
                                  <td className="px-3 py-1.5 font-medium">{d.nombre}</td>
                                  <td className="px-3 py-1.5 text-[var(--muted)]">
                                    {lnk ? `${lnk.empresa} / ${lnk.regimen}` : '—'}
                                  </td>
                                  <td className="px-3 py-1.5">
                                    <StatusBadge
                                      text={d.confirmado ? 'Revisado' : 'Pendiente'}
                                      tone={d.confirmado ? 'success' : 'warning'}
                                    />
                                  </td>
                                  <td className="px-3 py-1.5 text-right">
                                    <Button
                                      size="sm"
                                      kind="primary"
                                      onClick={() => {
                                        closeProfile();
                                        onOpenDocument(d.id);
                                      }}
                                    >
                                      <FileScan className="w-3.5 h-3.5" />
                                      <span>Revisar / OCR</span>
                                    </Button>
                                  </td>
                                </tr>
                              );
                            });
                          })()}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {tab === 'Cumpleaños' && (
                <div className="space-y-2.5 text-[13px]">
                  <div className="text-[16px] font-semibold">
                    Fecha de nacimiento: {activeProfile?.nacimiento || 'Sin registrar'}
                  </div>
                  <p className="text-[var(--muted)]">
                    Se repite anualmente en el calendario de oficina.
                  </p>
                  <Button
                    onClick={() => {
                      setEditingPersonId(activePerson.id);
                      setPersonForm({
                        apellidos: activePerson.apellidos,
                        nombres: activePerson.nombres,
                        dni: activePerson.dni,
                        nacimiento: activeProfile?.nacimiento || '',
                        observaciones: activeProfile?.observaciones || '',
                      });
                      setNewPersonOpen(true);
                    }}
                  >
                    Editar cumpleaños
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Visor inline seguro para PDF / imagen del legajo */}
      <Modal
        open={Boolean(docPreview)}
        onClose={closeDocPreview}
        title={docPreview ? `${docPreview.meta.categoria} · ${docPreview.meta.nombre}` : 'Documento'}
        subtitle={
          docPreview
            ? `${formatBytes(docPreview.meta.sizeBytes)} · SHA-256 ${docPreview.meta.sha256.slice(0, 12)}`
            : undefined
        }
        maxWidth="max-w-4xl"
        footer={
          docPreview ? (
            <>
              <Button onClick={() => handleDownloadProtectedDoc(docPreview.meta)}>
                <Download className="w-3.5 h-3.5" />
                <span>Descargar copia</span>
              </Button>
              <Button kind="primary" onClick={closeDocPreview}>
                Cerrar
              </Button>
            </>
          ) : null
        }
      >
        {docPreview && (
          <div className="bg-[var(--bg)] border border-[var(--border)] rounded-[6px] overflow-hidden">
            {docPreview.meta.mimeType === 'application/pdf' ||
            /\.pdf$/i.test(docPreview.meta.nombre) ? (
              <iframe
                src={docPreview.blobUrl}
                title={docPreview.meta.nombre}
                className="w-full h-[68vh] bg-white"
              />
            ) : (
              <img
                src={docPreview.blobUrl}
                alt={docPreview.meta.nombre}
                className="w-full max-h-[68vh] object-contain mx-auto"
              />
            )}
          </div>
        )}
      </Modal>

      {/* Nueva / Editar Ficha Modal */}
      <Modal
        open={newPersonOpen}
        onClose={() => setNewPersonOpen(false)}
        title={editingPersonId ? 'Editar datos personales' : 'Nueva ficha permanente'}
        maxWidth="max-w-md"
        footer={
          <>
            <Button onClick={() => setNewPersonOpen(false)}>Cancelar</Button>
            <Button kind="primary" onClick={handleSavePerson}>
              <Lock className="w-3.5 h-3.5" />
              <span>Guardar ficha</span>
            </Button>
          </>
        }
      >
        <form onSubmit={handleSavePerson} className="space-y-2.5 text-[13px]">
          {(
            [
              ['apellidos', 'Apellidos *', 'text'],
              ['nombres', 'Nombres *', 'text'],
              ['dni', 'DNI', 'text'],
              ['nacimiento', 'Nacimiento (AAAA-MM-DD)', 'date'],
              ['observaciones', 'Observaciones', 'text'],
            ] as const
          ).map(([key, label, type]) => (
            <div key={key}>
              <label className="block text-[12px] text-[var(--muted)] mb-1">{label}</label>
              <input
                type={type}
                value={personForm[key]}
                onChange={(e) => setPersonForm({ ...personForm, [key]: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
              />
            </div>
          ))}
          {!editingPersonId && (
            <div className="border-t border-[var(--border)] pt-3 space-y-2">
              <label className="flex items-center gap-2 font-medium">
                <input type="checkbox" checked={newLinkEnabled} disabled={!currentPeriod || Boolean(currentPeriod.cerrado)} onChange={e => setNewLinkEnabled(e.target.checked)} />
                Incluir en el mes {currentPeriod ? `${currentPeriod.mes} ${currentPeriod.anio}` : '(sin periodo)'}
              </label>
              {(!currentPeriod || Boolean(currentPeriod.cerrado)) && <p className="text-[12px] text-[var(--muted)]">La ficha se guarda, pero para usarla en los módulos mensuales debes abrir un periodo y agregar su vínculo.</p>}
              {newLinkEnabled && <>
                <label className="block text-[12px] text-[var(--muted)]">Empresa *</label>
                <select className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] p-2" value={newLinkCompany} onChange={e => setNewLinkCompany(e.target.value)}>
                  <option value="">Selecciona empresa</option>
                  {[...new Set(['GPI', 'ERCON', 'GPS', ...(company !== 'Todas' ? [company] : [])])].map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <label className="block text-[12px] text-[var(--muted)]">Régimen *</label>
                <select className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] p-2" value={newLinkRegime} onChange={e => setNewLinkRegime(e.target.value as '' | 'Planilla' | 'RH')}>
                  <option value="">Selecciona régimen</option><option value="Planilla">Planilla</option><option value="RH">Recibos por honorarios</option>
                </select>
                <label className="block text-[12px] text-[var(--muted)]">Sueldo (opcional)</label>
                <input className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] p-2" inputMode="decimal" value={newLinkSalary} onChange={e => setNewLinkSalary(e.target.value)} placeholder="Pendiente de definir" />
                <p className="text-[12px] text-[var(--muted)]">Se añade a Sueldos, Asistencia, Documentos y demás selectores del mes. Si falta el sueldo, quedará pendiente; no se inventará un importe.</p>
              </>}
            </div>
          )}
        </form>
      </Modal>

      {/* Agregar / Editar Vínculo Modal */}
      <Modal
        open={addLinkOpen}
        onClose={() => {
          setAddLinkOpen(false);
          setEditingLinkId(null);
        }}
        title={
          editingLinkId
            ? `Editar vínculo de ${activePerson?.nombres || ''}`
            : `Nuevo vínculo para ${activePerson?.nombres || ''}`
        }
        maxWidth="max-w-md"
        footer={
          <>
            <Button
              onClick={() => {
                setAddLinkOpen(false);
                setEditingLinkId(null);
              }}
            >
              Cancelar
            </Button>
            <Button kind="primary" onClick={handleSaveLinkModal}>
              <Lock className="w-3.5 h-3.5" />
              <span>{editingLinkId ? 'Guardar cambios' : 'Agregar vínculo'}</span>
            </Button>
          </>
        }
      >
        <form onSubmit={handleSaveLinkModal} className="space-y-3 text-[13px]">
          <div className="flex flex-wrap gap-1.5">
            {KNOWN_COMPANIES.map((comp) => (
              <button
                key={comp}
                type="button"
                onClick={() => setLinkForm({ ...linkForm, empresa: comp })}
                className={`px-2 py-1 text-[12px] rounded-[5px] border cursor-pointer inline-flex items-center gap-1.5 ${
                  linkForm.empresa.toUpperCase() === comp
                    ? 'bg-[var(--primary-soft)] border-[var(--primary)] text-[var(--primary)] font-semibold'
                    : 'bg-[var(--bg)] border-[var(--border)]'
                }`}
              >
                <CompanyLogo company={comp} size="xs" showLabel />
              </button>
            ))}
            {['Planilla', 'RH'].map((reg) => (
              <button
                key={reg}
                type="button"
                onClick={() => setLinkForm({ ...linkForm, regimen: reg })}
                className={`px-2.5 py-1 text-[12px] rounded-[5px] border cursor-pointer ${
                  linkForm.regimen === reg
                    ? 'bg-[var(--primary-soft)] border-[var(--primary)] text-[var(--primary)] font-semibold'
                    : 'bg-[var(--bg)] border-[var(--border)]'
                }`}
              >
                {reg}
              </button>
            ))}
          </div>
          {(
            [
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
                value={linkForm[key]}
                onChange={(e) => setLinkForm({ ...linkForm, [key]: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
              />
            </div>
          ))}
        </form>
      </Modal>

      {/* Datos Bancarios Modal */}
      <Modal
        open={Boolean(bankPayId)}
        onClose={() => setBankPayId(null)}
        title="Datos bancarios del vínculo"
        maxWidth="max-w-md"
        footer={
          <>
            <Button onClick={() => setBankPayId(null)}>Cancelar</Button>
            <Button kind="primary" onClick={handleSaveBank}>
              <Lock className="w-3.5 h-3.5" />
              <span>Guardar datos</span>
            </Button>
          </>
        }
      >
        <form onSubmit={handleSaveBank} className="space-y-2.5 text-[13px]">
          {(
            ['Fecha de ingreso', 'BCP', 'Interbank', 'BBVA', 'CCI', 'Moneda'] as const
          ).map((key) => (
            <div key={key}>
              <label className="block text-[12px] text-[var(--muted)] mb-1">{key}</label>
              <input
                type="text"
                value={bankForm[key]}
                onChange={(e) => setBankForm({ ...bankForm, [key]: e.target.value })}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
              />
            </div>
          ))}
        </form>
      </Modal>

      {/* Justificación Modal */}
      <Modal
        open={justModalOpen}
        onClose={() => setJustModalOpen(false)}
        title="Justificación (no cambia sueldo automáticamente)"
        maxWidth="max-w-md"
        footer={
          <>
            <Button onClick={() => setJustModalOpen(false)}>Cancelar</Button>
            <Button kind="primary" onClick={handleSaveJust}>
              Guardar
            </Button>
          </>
        }
      >
        <form onSubmit={handleSaveJust} className="space-y-2.5 text-[13px]">
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">Vínculo</label>
            <select
              value={justForm.payId}
              onChange={(e) => setJustForm({ ...justForm, payId: e.target.value })}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
            >
              {currentMonthLinks.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.empresa} / {l.regimen}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">Fecha</label>
            <input
              type="date"
              value={justForm.fecha}
              onChange={(e) => setJustForm({ ...justForm, fecha: e.target.value })}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">Tipo</label>
            <input
              type="text"
              value={justForm.tipo}
              onChange={(e) => setJustForm({ ...justForm, tipo: e.target.value })}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">Motivo</label>
            <input
              type="text"
              value={justForm.motivo}
              onChange={(e) => setJustForm({ ...justForm, motivo: e.target.value })}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">Estado</label>
            <select
              value={justForm.estado}
              onChange={(e) =>
                setJustForm({
                  ...justForm,
                  estado: e.target.value as 'Pendiente' | 'Aprobada' | 'Rechazada',
                })
              }
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
            >
              <option value="Pendiente">Pendiente</option>
              <option value="Aprobada">Aprobada</option>
              <option value="Rechazada">Rechazada</option>
            </select>
          </div>
        </form>
      </Modal>
    </div>
  );
}
