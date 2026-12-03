import React, { useEffect, useMemo, useState } from 'react';
import { Download, FolderOpen, Plus, Search, Trash2, Upload } from 'lucide-react';
import { useApp } from '../store';
import {
  addAudit,
  checkDateInPeriod,
  deleteOrRestoreItem,
  deletePerson,
  getWritablePay,
  uid,
} from '../services';
import { dec, moneyStr } from '../motor';
import { exportTemplateV3 } from '../excel';
import { Button, Modal, StatusBadge } from '../components/UI';
import { CompanyLogo, KNOWN_COMPANIES } from '../components/CompanyLogo';

type ProfileTab =
  | 'Datos personales'
  | 'Vínculos'
  | 'Asistencia'
  | 'Justificaciones'
  | 'Documentos'
  | 'Cumpleaños';

function safeJson<T>(raw: string | undefined, fallback: T): T {
  try {
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function PersonalView({
  onOpenImport,
  onOpenDocument,
  onEditAttendance,
  externalPersonId,
  onClearExternalPerson,
}: {
  onOpenImport: () => void;
  onOpenDocument: (docId: string) => void;
  onEditAttendance: (payId: string, attId?: string) => void;
  externalPersonId: string | null;
  onClearExternalPerson: () => void;
}) {
  const {
    db,
    mutate,
    pid,
    toast,
    alertError,
    confirm,
  } = useApp();

  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [profilePersonId, setProfilePersonId] = useState<string | null>(null);
  const [tab, setTab] = useState<ProfileTab>('Datos personales');

  const [newPersonOpen, setNewPersonOpen] = useState(false);
  const [personForm, setPersonForm] = useState({
    apellidos: '',
    nombres: '',
    dni: '',
    nacimiento: '',
    observaciones: '',
  });
  const [editingPersonId, setEditingPersonId] = useState<string | null>(null);

  const [addLinkOpen, setAddLinkOpen] = useState(false);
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

  const activeProfileId = externalPersonId || profilePersonId;
  useEffect(() => {
    if (externalPersonId) setTab('Datos personales');
  }, [externalPersonId]);

  const closeProfile = () => {
    setProfilePersonId(null);
    onClearExternalPerson();
  };

  const peopleList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...db.people]
      .sort((a, b) => `${a.apellidos} ${a.nombres}`.localeCompare(`${b.apellidos} ${b.nombres}`))
      .filter((p) => !q || `${p.apellidos} ${p.nombres} ${p.dni}`.toLowerCase().includes(q))
      .map((p) => {
        const prof = db.profiles.find((f) => f.persona === p.id);
        const count = db.pays.filter(
          (x) => x.persona === p.id && x.periodo === pid && !x.eliminado
        ).length;
        return { person: p, profile: prof, monthCount: count };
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

  const handleSavePerson = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (!personForm.apellidos.trim() || !personForm.nombres.trim()) {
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
      mutate((d) => {
        const id = editingPersonId || uid();
        if (editingPersonId) {
          const p = d.people.find((x) => x.id === id);
          if (p) {
            p.apellidos = personForm.apellidos.trim();
            p.nombres = personForm.nombres.trim();
            p.dni = dni;
          }
        } else {
          d.people.push({
            id,
            dni,
            apellidos: personForm.apellidos.trim(),
            nombres: personForm.nombres.trim(),
          });
        }
        const prof = d.profiles.find((f) => f.persona === id);
        if (prof) {
          prof.nacimiento = personForm.nacimiento;
          prof.observaciones = personForm.observaciones;
        } else {
          d.profiles.push({
            persona: id,
            nacimiento: personForm.nacimiento,
            observaciones: personForm.observaciones,
          });
        }
        addAudit(d, editingPersonId ? 'Actualizar ficha' : 'Nueva ficha', id);
      });
      setNewPersonOpen(false);
      setEditingPersonId(null);
      toast('Ficha guardada');
    } catch (err) {
      alertError('Ficha personal', err);
    }
  };

  const handleAddLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePerson || !pid || !currentPeriod || currentPeriod.cerrado) {
      alertError('Vínculo', 'Selecciona un periodo abierto.');
      return;
    }
    try {
      if (!linkForm.empresa.trim() || !linkForm.regimen.trim() || !linkForm.sueldo || dec(linkForm.sueldo) < 0) {
        throw new Error('Completa empresa, régimen y sueldo válido');
      }
      mutate((d) => {
        const id = uid();
        d.pays.push({
          id,
          periodo: pid,
          persona: activePerson.id,
          empresa: linkForm.empresa.trim(),
          regimen: linkForm.regimen.trim(),
          cargo: linkForm.cargo.trim(),
          proyecto: linkForm.proyecto.trim(),
          sueldo: moneyStr(linkForm.sueldo),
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
      setAddLinkOpen(false);
      toast('Vínculo agregado al mes');
    } catch (err) {
      alertError('Agregar vínculo', err);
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
    if (!bankPayId) return;
    try {
      mutate((d) => {
        const r = getWritablePay(d, bankPayId);
        const data = safeJson<Record<string, any>>(r.datos, {});
        data.banco = bankForm;
        r.datos = JSON.stringify(data);
        addAudit(d, 'Editar datos bancarios', r.id);
      });
      setBankPayId(null);
      toast('Datos bancarios actualizados');
    } catch (err) {
      alertError('Datos bancarios', err);
    }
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
      setJustModalOpen(false);
      toast('Justificación guardada');
    } catch (err) {
      alertError('Justificación', err);
    }
  };

  const handleDeletePerson = (personId: string, fullName: string) => {
    confirm({
      title: 'Eliminar ficha',
      message: `¿Eliminar la ficha permanente de ${fullName}?`,
      confirmLabel: 'Eliminar',
      danger: true,
      onConfirm: () => {
        try {
          mutate((d) => {
            deletePerson(d, personId);
          });
          if (selectedId === personId) setSelectedId(null);
          if (activeProfileId === personId) closeProfile();
          toast('Ficha eliminada');
        } catch (err) {
          alertError('Eliminar ficha', err);
        }
      },
    });
  };

  const handleTrashLink = (payId: string) => {
    confirm({
      title: 'Eliminar vínculo',
      message: '¿Retirar este vínculo del mes? Podrás recuperarlo o borrarlo desde Papelera.',
      confirmLabel: 'Eliminar',
      danger: true,
      onConfirm: () => {
        try {
          mutate((d) => {
            deleteOrRestoreItem(d, 'pagos', payId, false);
          });
          toast('Vínculo enviado a Papelera');
        } catch (err) {
          alertError('Eliminar vínculo', err);
        }
      },
    });
  };

  return (
    <div className="flex flex-col h-full min-h-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight">Personal</h1>
          <p className="text-[12.5px] text-[var(--muted)]">
            Fichas permanentes por persona. Haz doble clic o pulsa Abrir ficha para gestionar vínculos y datos.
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
              className="bg-[var(--surface)] border border-[var(--border)] rounded-[6px] pl-8 pr-2.5 py-1.5 text-[13px] w-56 outline-none focus:border-[var(--primary)]"
            />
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
              setPersonForm({ apellidos: '', nombres: '', dni: '', nacimiento: '', observaciones: '' });
              setNewPersonOpen(true);
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nueva ficha</span>
          </Button>
        </div>
      </div>

      <div className="flex-1 min-h-0 bg-[var(--surface)] border border-[var(--border)] rounded-[8px] overflow-auto">
        <table className="w-full text-left border-collapse text-[13px]">
          <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)]">
            <tr>
              <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)]">Apellidos</th>
              <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)]">Nombres</th>
              <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)]">Cumpleaños</th>
              <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)] text-right">Vínculos en el mes</th>
              <th className="px-3.5 py-2 font-semibold text-[12px] text-[var(--muted)] text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {peopleList.map(({ person, profile, monthCount }, idx) => (
              <tr
                key={person.id}
                onClick={() => setSelectedId(person.id)}
                onDoubleClick={() => {
                  setTab('Datos personales');
                  setProfilePersonId(person.id);
                }}
                className={`border-b border-[var(--border)] cursor-pointer ${
                  selectedId === person.id
                    ? 'bg-[var(--selected)]'
                    : idx % 2
                      ? 'bg-[var(--row-alt)] hover:bg-[var(--hover)]'
                      : 'hover:bg-[var(--hover)]'
                }`}
              >
                <td className="px-3.5 py-2 font-medium">{person.apellidos}</td>
                <td className="px-3.5 py-2">{person.nombres}</td>
                <td className="px-3.5 py-2 font-mono text-[12px] text-[var(--muted)]">
                  {profile?.nacimiento || 'Sin registrar'}
                </td>
                <td className="px-3.5 py-2 text-right font-mono tabular-nums">{monthCount}</td>
                <td className="px-3.5 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                  <div className="inline-flex items-center gap-1.5">
                    <Button
                      size="sm"
                      onClick={() => {
                        setTab('Datos personales');
                        setProfilePersonId(person.id);
                      }}
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>Abrir ficha</span>
                    </Button>
                    <Button
                      size="sm"
                      kind="danger"
                      onClick={() =>
                        handleDeletePerson(person.id, `${person.apellidos} ${person.nombres}`.trim())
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
      </div>

      {/* Profile Modal */}
      <Modal
        open={Boolean(activePerson)}
        onClose={closeProfile}
        title={activePerson ? `${activePerson.apellidos} ${activePerson.nombres}` : ''}
        subtitle={`Ficha permanente · ${currentPeriod ? `${currentPeriod.anio} / ${currentPeriod.mes}` : 'Sin mes seleccionado'}`}
        maxWidth="max-w-4xl"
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
                  'Vínculos',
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

            <div className="bg-[var(--bg)] border border-[var(--border)] rounded-[8px] p-4 min-h-[260px]">
              {tab === 'Datos personales' && (
                <div className="space-y-2.5 text-[13px]">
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
                  <div className="pt-2">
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
                      Editar datos
                    </Button>
                  </div>
                </div>
              )}

              {tab === 'Vínculos' && (
                <div className="space-y-3">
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
                          return (
                            <tr key={l.id} className="border-t border-[var(--border)]">
                              <td className="px-3 py-1.5 font-mono">{per?.anio}</td>
                              <td className="px-3 py-1.5">{per?.mes}</td>
                              <td className="px-3 py-1.5">
                                <CompanyLogo company={l.empresa} size="sm" showLabel />
                              </td>
                              <td className="px-3 py-1.5">{l.regimen}</td>
                              <td className="px-3 py-1.5">{l.cargo}</td>
                              <td className="px-3 py-1.5 text-right font-mono tabular-nums">{l.sueldo}</td>
                              <td className="px-3 py-1.5 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <Button size="sm" onClick={() => handleOpenBank(l.id)}>
                                    Datos bancarios
                                  </Button>
                                  {per && !per.cerrado && (
                                    <Button
                                      size="sm"
                                      kind="danger"
                                      onClick={() => handleTrashLink(l.id)}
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
                  <Button
                    kind="primary"
                    disabled={!currentPeriod || Boolean(currentPeriod.cerrado)}
                    onClick={() => setAddLinkOpen(true)}
                  >
                    + Agregar vínculo al mes
                  </Button>
                </div>
              )}

              {tab === 'Asistencia' && (
                <div className="space-y-3">
                  {currentMonthLinks.length === 0 ? (
                    <p className="text-[var(--muted)]">No tiene vínculo en el mes seleccionado.</p>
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
                                .map((a) => (
                                  <tr
                                    key={a.id}
                                    onDoubleClick={() => {
                                      closeProfile();
                                      onEditAttendance(l.id, a.id);
                                    }}
                                    className="border-t border-[var(--border)] hover:bg-[var(--hover)] cursor-pointer"
                                  >
                                    <td className="px-3 py-1.5 font-mono text-[12px]">{a.fecha}</td>
                                    <td className="px-3 py-1.5">
                                      {l.empresa} / {l.regimen}
                                    </td>
                                    <td className="px-3 py-1.5 font-mono text-[12px]">
                                      {safeJson<string[]>(a.marcas, []).join(' ')}
                                    </td>
                                    <td className="px-3 py-1.5 font-mono tabular-nums">{a.minutos ?? ''}</td>
                                    <td className="px-3 py-1.5">{a.estado}</td>
                                    <td className="px-3 py-1.5">
                                      <StatusBadge
                                        text={a.aprobado ? 'Aprobado' : 'Pendiente'}
                                        tone={a.aprobado ? 'success' : 'warning'}
                                      />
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
                    <p className="text-[var(--muted)]">No tiene vínculo en el mes seleccionado.</p>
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
                                    <td className="px-3 py-1.5 font-mono text-[12px]">{j.fecha}</td>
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
                                  ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'].indexOf(currentPeriod.mes) + 1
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
                <div className="space-y-3">
                  <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[6px] overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[13px]">
                      <thead>
                        <tr className="bg-[var(--surface-subtle)] text-[12px] font-semibold text-[var(--muted)]">
                          <th className="px-3 py-1.5">Documento</th>
                          <th className="px-3 py-1.5">Estado</th>
                          <th className="px-3 py-1.5"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {currentMonthLinks.flatMap((l) =>
                          db.documents
                            .filter((d) => d.pago === l.id && !d.eliminado)
                            .map((d) => (
                              <tr key={d.id} className="border-t border-[var(--border)]">
                                <td className="px-3 py-1.5">{d.nombre}</td>
                                <td className="px-3 py-1.5">
                                  <StatusBadge
                                    text={d.confirmado ? 'Revisado' : 'Pendiente'}
                                    tone={d.confirmado ? 'success' : 'warning'}
                                  />
                                </td>
                                <td className="px-3 py-1.5 text-right">
                                  <Button
                                    size="sm"
                                    onClick={() => {
                                      closeProfile();
                                      onOpenDocument(d.id);
                                    }}
                                  >
                                    Revisar / OCR
                                  </Button>
                                </td>
                              </tr>
                            ))
                        )}
                      </tbody>
                    </table>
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
              Guardar ficha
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
        </form>
      </Modal>

      {/* Agregar Vínculo Modal */}
      <Modal
        open={addLinkOpen}
        onClose={() => setAddLinkOpen(false)}
        title={`Nuevo vínculo para ${activePerson?.nombres || ''}`}
        maxWidth="max-w-md"
        footer={
          <>
            <Button onClick={() => setAddLinkOpen(false)}>Cancelar</Button>
            <Button kind="primary" onClick={handleAddLink}>
              Agregar vínculo
            </Button>
          </>
        }
      >
        <form onSubmit={handleAddLink} className="space-y-3 text-[13px]">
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
              Guardar datos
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
