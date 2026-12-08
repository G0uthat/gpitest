import React, { useMemo, useState } from 'react';
import { Cake, CalendarDays, Download, Plus, RefreshCw } from 'lucide-react';
import { MONTHS } from '../types';
import { useApp } from '../store';
import { addAudit, getUpcomingBirthdays, uid } from '../services';
import { exportTemplateV3 } from '../excel';
import { Button, Modal, PageHelpButton } from '../components/UI';

function calendarWeeks(year: number, monthIdx1Based: number): (number | null)[][] {
  const first = new Date(year, monthIdx1Based - 1, 1);
  const offset = (first.getDay() + 6) % 7;
  const days = new Date(year, monthIdx1Based, 0).getDate();
  const out: (number | null)[][] = [];
  let row: (number | null)[] = Array(offset).fill(null);
  for (let d = 1; d <= days; d++) {
    row.push(d);
    if (row.length === 7) {
      out.push(row);
      row = [];
    }
  }
  if (row.length > 0) {
    while (row.length < 7) row.push(null);
    out.push(row);
  }
  return out;
}

interface CalItem {
  kind: 'Feriado' | 'Cumpleaños' | 'Oficina' | 'Justificación';
  title: string;
  eventId?: string;
  note?: string;
}

export function CalendarioView() {
  const { db, mutate, pid, confirm, toast, alertError, holidaysLoading, refreshHolidays } = useApp();
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eventDate, setEventDate] = useState('');
  const [eventTitle, setEventTitle] = useState('');
  const [eventNote, setEventNote] = useState('');

  const period = db.periods.find((p) => p.id === pid && !p.eliminado) || null;
  const opened = Boolean(period && !period.cerrado);
  const monthIdx = period ? MONTHS.indexOf(period.mes as (typeof MONTHS)[number]) + 1 : 0;

  const holidays = db.settings.holidays || [];
  const monthPrefix =
    period && monthIdx > 0 ? `${period.anio}-${String(monthIdx).padStart(2, '0')}-` : '';
  const monthHolidays = useMemo(
    () => (monthPrefix ? holidays.filter((h) => h.fecha.startsWith(monthPrefix)) : []),
    [holidays, monthPrefix]
  );

  const dayMap = useMemo(() => {
    const map = new Map<number, CalItem[]>();
    if (!period || monthIdx <= 0) return map;
    const mm = String(monthIdx).padStart(2, '0');
    const ymPrefix = `${period.anio}-${mm}-`;

    for (const h of holidays) {
      if (h.fecha.startsWith(ymPrefix)) {
        const day = Number(h.fecha.slice(8, 10));
        if (day) {
          const arr = map.get(day) || [];
          arr.push({
            kind: 'Feriado',
            title: h.nombre,
            note: `${h.tipo} · Fuente: ${h.fuente}`,
          });
          map.set(day, arr);
        }
      }
    }

    for (const prof of db.profiles) {
      if (prof.nacimiento && prof.nacimiento.slice(5, 7) === mm) {
        const day = Number(prof.nacimiento.slice(8, 10));
        const person = db.people.find((p) => p.id === prof.persona);
        if (person && day) {
          const arr = map.get(day) || [];
          arr.push({ kind: 'Cumpleaños', title: `${person.nombres} ${person.apellidos}` });
          map.set(day, arr);
        }
      }
    }

    for (const ev of db.events) {
      if (ev.periodo === period.id && !ev.eliminado) {
        const day = Number(ev.fecha.slice(-2));
        const arr = map.get(day) || [];
        arr.push({ kind: 'Oficina', title: ev.titulo, eventId: ev.id, note: ev.nota });
        map.set(day, arr);
      }
    }

    const periodPays = new Set(
      db.pays.filter((p) => p.periodo === period.id && !p.eliminado).map((p) => p.id)
    );
    for (const j of db.justifications) {
      if (!j.eliminado && periodPays.has(j.pago)) {
        const pay = db.pays.find((p) => p.id === j.pago);
        const person = pay ? db.people.find((t) => t.id === pay.persona) : undefined;
        const day = Number(j.fecha.slice(-2));
        const arr = map.get(day) || [];
        arr.push({
          kind: 'Justificación',
          title: `${person?.nombres || ''} · ${j.tipo} · ${j.estado}`,
        });
        map.set(day, arr);
      }
    }

    return map;
  }, [db, holidays, period, monthIdx]);

  const upcomingBirthdays = useMemo(() => getUpcomingBirthdays(db, new Date(), 3), [db]);

  const monthBirthdays = useMemo(() => {
    const list: { day: number; names: string[] }[] = [];
    for (const [d, items] of dayMap.entries()) {
      const bdays = items.filter((it) => it.kind === 'Cumpleaños').map((it) => it.title);
      if (bdays.length > 0) list.push({ day: d, names: bdays });
    }
    return list.sort((a, b) => a.day - b.day);
  }, [dayMap]);

  const openNewEvent = (day?: number) => {
    if (!period || !opened) {
      alertError('Calendario', 'Selecciona un periodo abierto.');
      return;
    }
    setEditingEventId(null);
    setEventDate(
      `${period.anio}-${String(monthIdx).padStart(2, '0')}-${String(day || 1).padStart(2, '0')}`
    );
    setEventTitle('');
    setEventNote('');
    setEventModalOpen(true);
  };

  const handleSaveEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!period) return;
    try {
      if (!eventTitle.trim()) throw new Error('Título requerido');
      const expectedPrefix = `${period.anio}-${String(monthIdx).padStart(2, '0')}-`;
      if (!eventDate.startsWith(expectedPrefix)) {
        throw new Error('Evento fuera del mes');
      }
      mutate((d) => {
        if (editingEventId) {
          const ev = d.events.find((x) => x.id === editingEventId);
          if (ev) {
            ev.titulo = eventTitle.trim();
            ev.nota = eventNote.trim();
            addAudit(d, 'Editar evento', ev.id);
          }
        } else {
          const id = uid();
          d.events.push({
            id,
            periodo: period.id,
            fecha: eventDate,
            titulo: eventTitle.trim(),
            nota: eventNote.trim(),
            eliminado: 0,
          });
          addAudit(d, 'Evento', id);
        }
      });
      setEventModalOpen(false);
      toast('Evento guardado');
    } catch (err) {
      alertError('Calendario', err);
    }
  };

  if (!period || monthIdx <= 0) {
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <h1 className="text-[20px] font-semibold tracking-tight">Calendario de oficina</h1>
          <PageHelpButton moduleName="Calendario de oficina" />
        </div>
        <p className="text-[var(--muted)]">Selecciona una carpeta de mes.</p>
      </div>
    );
  }

  const weeks = calendarWeeks(period.anio, monthIdx);

  return (
    <div className="flex flex-col h-full min-h-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[20px] font-semibold tracking-tight">Calendario de oficina</h1>
            <PageHelpButton moduleName="Calendario de oficina" />
          </div>
          <p className="text-[12.5px] text-[var(--muted)]">
            {period.mes} {period.anio} · Feriados oficiales, cumpleaños y eventos.
          </p>
        </div>
        <div data-tour="calendario-actions" className="flex flex-wrap gap-2">
          <Button
            disabled={holidaysLoading}
            onClick={() => void refreshHolidays(true)}
            title="Consultar feriados oficiales en gob.pe"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${holidaysLoading ? 'animate-spin' : ''}`} />
            <span>{holidaysLoading ? 'Actualizando...' : 'Actualizar feriados'}</span>
          </Button>
          <Button
            onClick={() => {
              try {
                exportTemplateV3(db, period.id);
              } catch (err) {
                alertError('Plantilla', err);
              }
            }}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Plantilla V3</span>
          </Button>
          <Button kind="primary" disabled={!opened} onClick={() => openNewEvent()}>
            <Plus className="w-3.5 h-3.5" />
            <span>Nuevo evento</span>
          </Button>
        </div>
      </div>

      {/* 3-Day Advance Birthday Notification Banner */}
      {upcomingBirthdays.length > 0 && (
        <div
          data-tour="calendario-birthdays"
          className="bg-amber-500/10 border border-amber-500/45 rounded-[8px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[12.5px]"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Cake className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <span className="font-semibold text-amber-300">
                Aviso de cumpleaños próximos (hasta 3 días):
              </span>{' '}
              <span className="text-[var(--text)]">
                {upcomingBirthdays
                  .map((b) =>
                    b.daysLeft === 0
                      ? `${b.fullName} (HOY ${b.dateLabel})`
                      : b.daysLeft === 1
                        ? `${b.fullName} (mañana ${b.dateLabel})`
                        : `${b.fullName} (en ${b.daysLeft} días · ${b.dateLabel})`
                  )
                  .join(' · ')}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Minimalist Monthly Holiday + Birthday Summary & Legend */}
      <div
        data-tour="calendario-legend"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-[8px] px-3.5 py-2 flex flex-wrap items-center justify-between gap-3 text-[12.5px]"
      >
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-[var(--primary)] shrink-0" />
            <span className="font-medium">
              {holidaysLoading && monthHolidays.length === 0
                ? 'Sincronizando feriados del mes...'
                : monthHolidays.length === 0
                  ? 'Sin feriados este mes'
                  : monthHolidays.length === 1
                    ? `1 feriado (día ${monthHolidays[0].fecha.slice(8, 10)})`
                    : `${monthHolidays.length} feriados (${monthHolidays
                        .map((h) => h.fecha.slice(8, 10))
                        .join(', ')})`}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Cake className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="font-medium">
              {monthBirthdays.length === 0
                ? 'Sin cumpleaños en este mes'
                : `Cumpleaños del mes: ${monthBirthdays
                    .map((b) => `${b.day} (${b.names.join(', ')})`)
                    .join(' · ')}`}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11.5px] text-[var(--muted)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-[var(--danger-bg)] border border-[var(--danger)] inline-block" />
            Feriado (pago doble)
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-400 font-medium">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-amber-500/25 border border-amber-400 inline-block" />
            Cumpleaños
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-[var(--warning-bg)] border border-[var(--warning)] inline-block" />
            Evento / Justif.
          </span>
        </div>
      </div>

      <div
        data-tour="calendario-grid"
        className="flex-1 min-h-0 grid grid-cols-7 gap-2 bg-[var(--surface)] border border-[var(--border)] rounded-[8px] p-3.5 overflow-auto"
      >
        {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((d) => (
          <div key={d} className="text-center text-[11.5px] font-semibold text-[var(--muted)] py-1">
            {d}
          </div>
        ))}
        {weeks.flatMap((week, wIdx) =>
          week.map((day, dIdx) => {
            if (!day) return <div key={`empty-${wIdx}-${dIdx}`} />;
            const items = dayMap.get(day) || [];
            const hasHoliday = items.some((x) => x.kind === 'Feriado');
            const hasBirthday = items.some((x) => x.kind === 'Cumpleaños');
            const bg = hasHoliday
              ? 'bg-[var(--danger-bg)] border-[var(--border)] text-[var(--danger)]'
              : hasBirthday
                ? 'bg-amber-500/12 border-amber-500/55 border-l-4 border-l-amber-400 text-[var(--text)]'
                : items.length > 0
                  ? 'bg-[var(--warning-bg)] border-[var(--border)] text-[var(--warning)]'
                  : 'bg-[var(--bg)] border-[var(--border)] text-[var(--text)]';
            return (
              <button
                key={day}
                type="button"
                onClick={() => setSelectedDay(day)}
                className={`${bg} border hover:border-[var(--primary)] rounded-[6px] p-2 text-left flex flex-col gap-1 cursor-pointer min-h-[82px] transition-all duration-180`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="font-semibold font-mono tabular-nums text-[12.5px]">{day}</span>
                  {hasBirthday && (
                    <span
                      title="Cumpleaños"
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] bg-amber-500/20 text-amber-300 text-[10px] font-semibold"
                    >
                      <Cake className="w-3 h-3" />
                      <span>Cumple</span>
                    </span>
                  )}
                </div>
                {items.slice(0, 3).map((it, idx) => (
                  <span
                    key={idx}
                    className={`text-[11px] truncate leading-tight ${
                      it.kind === 'Cumpleaños' ? 'font-semibold text-amber-300' : ''
                    }`}
                  >
                    {it.kind === 'Cumpleaños' ? `🎂 ${it.title}` : `${it.kind}: ${it.title}`}
                  </span>
                ))}
                {items.length > 3 && (
                  <span className="text-[10.5px] opacity-75">+{items.length - 3} más</span>
                )}
              </button>
            );
          })
        )}
      </div>

      <Modal
        open={selectedDay !== null}
        onClose={() => setSelectedDay(null)}
        title={selectedDay ? `${selectedDay} de ${period.mes}` : ''}
        maxWidth="max-w-lg"
        footer={
          <>
            <Button onClick={() => setSelectedDay(null)}>Cerrar</Button>
            <Button
              kind="primary"
              disabled={!opened}
              onClick={() => {
                const d = selectedDay || 1;
                setSelectedDay(null);
                openNewEvent(d);
              }}
            >
              Agregar evento
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-[13px]">
          {selectedDay && (dayMap.get(selectedDay) || []).length === 0 ? (
            <p className="text-[var(--muted)]">No hay feriados, eventos ni cumpleaños en este día.</p>
          ) : (
            (dayMap.get(selectedDay || 0) || []).map((it, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-2 p-2.5 bg-[var(--bg)] border border-[var(--border)] rounded-[6px]"
              >
                <div>
                  <div className="font-semibold">
                    {it.kind}: {it.title}
                  </div>
                  {it.note && <div className="text-[12px] text-[var(--muted)]">{it.note}</div>}
                </div>
                {it.eventId && opened && (
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      onClick={() => {
                        const ev = db.events.find((e) => e.id === it.eventId);
                        if (!ev) return;
                        setSelectedDay(null);
                        setEditingEventId(ev.id);
                        setEventDate(ev.fecha);
                        setEventTitle(ev.titulo);
                        setEventNote(ev.nota);
                        setEventModalOpen(true);
                      }}
                    >
                      Editar
                    </Button>
                    <Button
                      size="sm"
                      kind="danger"
                      onClick={() => {
                        confirm({
                          title: 'Evento',
                          message: '¿Retirar evento?',
                          danger: true,
                          onConfirm: () => {
                            mutate((d) => {
                              const ev = d.events.find((e) => e.id === it.eventId);
                              if (ev) {
                                ev.eliminado = 1;
                                addAudit(d, 'Retirar evento', ev.id);
                              }
                            });
                            toast('Evento retirado');
                          },
                        });
                      }}
                    >
                      Retirar
                    </Button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </Modal>

      <Modal
        open={eventModalOpen}
        onClose={() => setEventModalOpen(false)}
        title={editingEventId ? 'Editar evento' : 'Nuevo evento'}
        maxWidth="max-w-md"
        footer={
          <>
            <Button onClick={() => setEventModalOpen(false)}>Cancelar</Button>
            <Button kind="primary" onClick={handleSaveEvent}>
              Guardar
            </Button>
          </>
        }
      >
        <form onSubmit={handleSaveEvent} className="space-y-2.5 text-[13px]">
          {!editingEventId && (
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1">Fecha</label>
              <input
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
              />
            </div>
          )}
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">Evento *</label>
            <input
              type="text"
              value={eventTitle}
              onChange={(e) => setEventTitle(e.target.value)}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
              required
            />
          </div>
          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">Nota</label>
            <input
              type="text"
              value={eventNote}
              onChange={(e) => setEventNote(e.target.value)}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
