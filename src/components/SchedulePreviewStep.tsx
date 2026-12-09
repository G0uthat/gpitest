import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  Image as ImageIcon,
  Plus,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  recomputeScheduleGroupHours,
  type DetectedScheduleEntry,
  type DetectedScheduleGroup,
  type RosterCandidate,
  type WorkbookScheduleScanResult,
} from '../excel';
import { durationLabel, extractTimeMarks } from '../motor';
import { Button, StatusBadge } from './UI';
import { useApp } from '../store';
import { searchUnlinkedWorkers } from '../workerDirectory';
import { LinkWorkerInline } from './WorkerLinkSelect';

export interface ScheduleCalcSettings {
  refrigerioMin: number;
  defaultExpected: number;
  autoApproveComplete: boolean;
}

export interface ScheduleScanProgress {
  index: number;
  total: number;
  sheetName: string;
  stage: string;
}

type GroupFilter = 'all' | 'confirmed' | 'review' | 'unassigned';

function normSearch(v: string): string {
  return v
    .toLowerCase()
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function WorkerSearchPicker({
  group,
  roster,
  onSelect,
  targetPeriodId,
}: {
  group: DetectedScheduleGroup;
  roster: RosterCandidate[];
  onSelect: (payId: string) => void;
  targetPeriodId: number | null;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const {db}=useApp();
  const [linkPerson,setLinkPerson]=useState('');
  const unlinked=searchUnlinkedWorkers(db,targetPeriodId,'Todas',query);
  const pendingPerson=db.people.find(p=>p.id===linkPerson);
  const targetOpen=db.periods.some(p=>p.id===targetPeriodId&&!p.eliminado&&!p.cerrado);

  const selected = useMemo(
    () => roster.find((r) => r.id === group.assignedPayId) || null,
    [roster, group.assignedPayId]
  );

  const filteredRoster = useMemo(() => {
    const q = normSearch(query);
    if (!q) return roster.slice(0, 40);
    const tokens = q.split(' ').filter(Boolean);
    return roster
      .filter((r) => {
        const hay = normSearch(`${r.fullName} ${r.dni} ${r.empresa} ${r.regimen}`);
        return tokens.every((t) => hay.includes(t));
      })
      .slice(0, 40);
  }, [roster, query]);

  return (
    <div className="relative min-w-[230px] flex-1 sm:max-w-[320px]">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setQuery('');
          setLinkPerson('');
        }}
        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[6px] border text-left text-[12.5px] transition-colors cursor-pointer ${
          selected
            ? 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--primary)] text-[var(--text)]'
            : 'bg-[var(--warning-bg)] border-[var(--warning)] text-[var(--warning)]'
        }`}
      >
        <span className="truncate font-medium">
          {selected
            ? `${selected.fullName}${selected.dni ? ` · ${selected.dni}` : ''} (${selected.empresa})`
            : 'Buscar y asignar trabajador...'}
        </span>
        <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-70" />
      </button>

      {open && (
        <div className="mt-1 border border-[var(--border-strong)] rounded-[8px] bg-[var(--surface)] shadow-lg overflow-hidden z-20">
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 border-b border-[var(--border)] bg-[var(--surface-subtle)]">
            <Search className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar Juan Marcos, Marcos, DNI..."
              className="w-full bg-transparent text-[12.5px] text-[var(--text)] outline-none placeholder:text-[var(--muted)]"
            />
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[var(--muted)] hover:text-[var(--text)] cursor-pointer p-0.5"
              aria-label="Cerrar buscador"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="max-h-48 overflow-y-auto divide-y divide-[var(--border)] text-[12px]">
            <button
              type="button"
              onClick={() => {
                onSelect('');
                setOpen(false);
              }}
              className="w-full px-2.5 py-1.5 text-left text-[var(--muted)] hover:bg-[var(--hover)] cursor-pointer"
            >
              Sin asignar (dejar pendiente)
            </button>
            {filteredRoster.length === 0 && unlinked.length === 0 ? (
              <div className="px-2.5 py-3 text-center text-[var(--muted)]">
                Sin coincidencias para "{query}"
              </div>
            ) : (
              filteredRoster.map((r) => {
                const isSelected = r.id === group.assignedPayId;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      onSelect(r.id);
                      setOpen(false);
                    }}
                    className={`w-full px-2.5 py-1.5 text-left flex items-center justify-between gap-2 hover:bg-[var(--hover)] cursor-pointer ${
                      isSelected ? 'bg-[var(--primary-soft)] font-semibold' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[var(--text)]">{r.fullName}</div>
                      <div className="text-[11px] text-[var(--muted)] font-mono tabular-nums">
                        {r.dni || 'Sin DNI'} · {r.empresa} ({r.regimen})
                      </div>
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />}
                  </button>
                );
              })
            )}
            {unlinked.length>0&&<div className="p-2 text-[var(--muted)]">Personal sin vínculo en el mes</div>}
            {unlinked.map(p=><button type="button" key={p.id} className="w-full text-left px-2.5 py-2 hover:bg-[var(--hover)] disabled:opacity-50" disabled={!targetOpen} onClick={()=>setLinkPerson(p.id)}>{p.apellidos} {p.nombres} · Sin vínculo</button>)}
            {!targetOpen&&unlinked.length>0&&<p className="p-2">Elige un mes abierto ya creado para vincular personal.</p>}
          </div>
          {pendingPerson&&<LinkWorkerInline key={`${pendingPerson.id}:${targetPeriodId}`} person={pendingPerson} periodId={targetPeriodId} company="Todas" onCancel={()=>setLinkPerson('')} onLinked={id=>{onSelect(id);setLinkPerson('');setOpen(false);}}/>}
        </div>
      )}
    </div>
  );
}

export function ScheduleScanProgressBar({
  progress,
}: {
  progress: ScheduleScanProgress | null;
}) {
  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.index / progress.total) * 100))
      : 15;

  return (
    <div className="p-3.5 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[8px] space-y-2">
      <div className="flex items-center justify-between gap-2 text-[12.5px]">
        <div className="flex items-center gap-2 font-medium text-[var(--text)] min-w-0">
          <FileSpreadsheet className="w-4 h-4 text-[var(--primary)] shrink-0" />
          <span className="truncate">
            {progress?.stage || 'Detectando hojas y analizando horarios del Excel...'}
          </span>
        </div>
        <span className="font-mono tabular-nums text-[12px] text-[var(--muted)] shrink-0">
          {progress ? `${progress.index}/${progress.total} (${pct}%)` : '...'}
        </span>
      </div>
      <div className="h-1.5 w-full bg-[var(--border)] rounded-[4px] overflow-hidden">
        <div
          className="h-full bg-[var(--primary)] transition-all duration-150 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function SchedulePreviewStep({
  scanning,
  scanProgress,
  scanResult,
  groups,
  onChangeGroups,
  calcSettings,
  onChangeCalcSettings,
  targetPeriodId,
}: {
  scanning: boolean;
  scanProgress: ScheduleScanProgress | null;
  scanResult: WorkbookScheduleScanResult | null;
  groups: DetectedScheduleGroup[];
  onChangeGroups: (next: DetectedScheduleGroup[]) => void;
  calcSettings: ScheduleCalcSettings;
  onChangeCalcSettings: (next: ScheduleCalcSettings) => void;
  targetPeriodId: number | null;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<GroupFilter>('all');
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [imageOpenKeys, setImageOpenKeys] = useState<Record<string, boolean>>({});
  const [newDayDrafts, setNewDayDrafts] = useState<
    Record<string, { date: string; marks: string; isAbsent: boolean }>
  >({});

  const roster = scanResult?.roster || [];
  const rosterById = useMemo(() => {
    const map = new Map<string, RosterCandidate>();
    for (const r of roster) map.set(r.id, r);
    return map;
  }, [roster]);

  const metrics = useMemo(() => {
    let activeGroups = 0;
    let confirmedDays = 0;
    let reviewDays = 0;
    let absentDays = 0;
    let unassignedGroups = 0;
    let totalNetasMin = 0;

    for (const g of groups) {
      if (g.ignored) continue;
      activeGroups++;
      if (!g.assignedPayId) unassignedGroups++;
      for (const e of g.entries) {
        if (e.status === 'Inasistencia') absentDays++;
        if (e.approved) confirmedDays++;
        else reviewDays++;
      }
      totalNetasMin += g.summary.netasMin;
    }
    return {
      activeGroups,
      confirmedDays,
      reviewDays,
      absentDays,
      unassignedGroups,
      totalNetasMin,
    };
  }, [groups]);

  const filteredGroups = useMemo(() => {
    const q = normSearch(searchQuery);
    const tokens = q ? q.split(' ').filter(Boolean) : [];
    return groups.filter((g) => {
      if (filter === 'unassigned' && (g.ignored || Boolean(g.assignedPayId))) return false;
      if (filter === 'review' && (g.ignored || (g.summary.reviewDays === 0 && g.matchConfidence !== 'ambiguous' && Boolean(g.assignedPayId)))) {
        return false;
      }
      if (filter === 'confirmed' && (g.ignored || !g.assignedPayId || g.summary.reviewDays > 0)) {
        return false;
      }
      if (tokens.length === 0) return true;
      const assigned = g.assignedPayId ? rosterById.get(g.assignedPayId) : null;
      const suggestionText = g.suggestions.map((s) => s.label).join(' ');
      const hay = normSearch(
        `${g.rawLabel} ${g.rawDni} ${g.sheetName} ${assigned?.fullName || ''} ${assigned?.dni || ''} ${assigned?.empresa || ''} ${suggestionText}`
      );
      return tokens.every((t) => hay.includes(t));
    });
  }, [groups, searchQuery, filter, rosterById]);

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const updateGroup = (groupKey: string, updater: (g: DetectedScheduleGroup) => DetectedScheduleGroup) => {
    onChangeGroups(groups.map((g) => (g.groupKey === groupKey ? updater(g) : g)));
  };

  const handleAssignWorker = (groupKey: string, payId: string) => {
    updateGroup(groupKey, (g) => ({
      ...g,
      assignedPayId: payId,
      ignored: false,
      matchConfidence: payId ? 'exact' : 'none',
    }));
  };

  const handleCalcSettingChange = (partial: Partial<ScheduleCalcSettings>) => {
    const nextSettings = { ...calcSettings, ...partial };
    onChangeCalcSettings(nextSettings);
    const recomputed = groups.map((g) =>
      recomputeScheduleGroupHours(g, {
        refrigerioMin: nextSettings.refrigerioMin,
        autoApproveComplete: nextSettings.autoApproveComplete,
      })
    );
    onChangeGroups(recomputed);
  };

  const handleToggleDayApprove = (groupKey: string, date: string) => {
    updateGroup(groupKey, (g) => {
      const nextEntries = g.entries.map((e) =>
        e.date === date ? { ...e, approved: !e.approved } : e
      );
      return { ...g, entries: nextEntries };
    });
  };

  const handleToggleDayStatus = (groupKey: string, date: string) => {
    updateGroup(groupKey, (g) => {
      const nextEntries = g.entries.map((e) => {
        if (e.date !== date) return e;
        const nextStatus = e.status === 'Inasistencia' ? ('Marcado' as const) : ('Inasistencia' as const);
        return {
          ...e,
          status: nextStatus,
          manual: nextStatus === 'Inasistencia' ? 0 : calcSettings.defaultExpected,
          note:
            nextStatus === 'Inasistencia'
              ? 'Marcado como falta en revisión'
              : e.marks.length > 0
                ? 'Asistió'
                : 'Asistió (manual)',
        };
      });
      return recomputeScheduleGroupHours(
        { ...g, entries: nextEntries },
        {
          refrigerioMin: calcSettings.refrigerioMin,
          autoApproveComplete: calcSettings.autoApproveComplete,
        }
      );
    });
  };

  const handleDeleteDay = (groupKey: string, date: string) => {
    updateGroup(groupKey, (g) => {
      const nextEntries = g.entries.filter((e) => e.date !== date);
      return recomputeScheduleGroupHours(
        { ...g, entries: nextEntries },
        {
          refrigerioMin: calcSettings.refrigerioMin,
          autoApproveComplete: calcSettings.autoApproveComplete,
        }
      );
    });
  };

  const handleAddManualDay = (groupKey: string) => {
    const draft = newDayDrafts[groupKey];
    if (!draft || !/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) return;
    const marks = draft.isAbsent ? [] : extractTimeMarks(draft.marks);
    const entry: DetectedScheduleEntry = {
      date: draft.date,
      marks,
      breakMin: calcSettings.refrigerioMin,
      expected: calcSettings.defaultExpected,
      status: draft.isAbsent ? 'Inasistencia' : 'Marcado',
      overnight: false,
      approved: true,
      manual: draft.isAbsent ? 0 : marks.length === 0 ? calcSettings.defaultExpected : null,
      note: draft.isAbsent
        ? 'Falta agregada en revisión'
        : marks.length > 0
          ? 'Marcaciones ingresadas manualmente'
          : 'Asistió (manual)',
      brutasMin: 0,
      netasMin: 0,
      calcStatus: 'OTRO',
      calcNote: '',
    };
    updateGroup(groupKey, (g) => {
      const nextEntries = [...g.entries.filter((e) => e.date !== draft.date), entry];
      return recomputeScheduleGroupHours(
        { ...g, entries: nextEntries },
        {
          refrigerioMin: calcSettings.refrigerioMin,
          autoApproveComplete: calcSettings.autoApproveComplete,
        }
      );
    });
    setNewDayDrafts((prev) => ({
      ...prev,
      [groupKey]: { date: draft.date, marks: '', isAbsent: false },
    }));
  };

  const handleConfirmAllReady = () => {
    onChangeGroups(
      groups.map((g) => {
        if (g.ignored || !g.assignedPayId) return g;
        return {
          ...g,
          entries: g.entries.map((e) =>
            e.calcStatus === 'OK' || e.calcStatus === 'NOCTURNO' || e.status === 'Inasistencia'
              ? { ...e, approved: true }
              : e
          ),
        };
      })
    );
  };

  if (scanning) {
    return (
      <div className="space-y-3 py-4">
        <ScheduleScanProgressBar progress={scanProgress} />
        <p className="text-[12.5px] text-[var(--muted)]">
          Leyendo todas las pestañas del Excel para detectar horarios, asignar trabajadores y calcular horas trabajadas...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3 text-[13px]">
      {/* Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[8px]">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12.5px]">
          <div>
            <span className="text-[var(--muted)]">Hojas/bloques: </span>
            <strong className="font-mono tabular-nums">{metrics.activeGroups}</strong>
          </div>
          <div>
            <span className="text-[var(--muted)]">Confirmados: </span>
            <strong className="font-mono tabular-nums text-[var(--success)]">
              {metrics.confirmedDays}
            </strong>
          </div>
          <div>
            <span className="text-[var(--muted)]">Falta revisar: </span>
            <strong className="font-mono tabular-nums text-[var(--warning)]">
              {metrics.reviewDays}
            </strong>
          </div>
          <div>
            <span className="text-[var(--muted)]">Inasistencias: </span>
            <strong className="font-mono tabular-nums text-[var(--danger)]">
              {metrics.absentDays}
            </strong>
          </div>
          <div>
            <span className="text-[var(--muted)]">Sin asignar: </span>
            <strong className="font-mono tabular-nums text-[var(--danger)]">
              {metrics.unassignedGroups}
            </strong>
          </div>
          <div>
            <span className="text-[var(--muted)]">Total calculado: </span>
            <strong className="font-mono tabular-nums">{durationLabel(metrics.totalNetasMin)}</strong>
          </div>
        </div>
        <Button size="sm" onClick={handleConfirmAllReady}>
          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success)]" />
          <span>Confirmar días válidos</span>
        </Button>
      </div>

      {/* Calc Parameters Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 px-3.5 py-2.5 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[8px] text-[12.5px]">
        <div className="flex items-center justify-between sm:justify-start gap-2">
          <label className="text-[var(--muted)] whitespace-nowrap">Refrigerio (min):</label>
          <input
            type="number"
            min={0}
            max={240}
            value={calcSettings.refrigerioMin}
            onChange={(e) =>
              handleCalcSettingChange({
                refrigerioMin: Math.max(0, Number(e.target.value || 0)),
              })
            }
            className="w-20 bg-[var(--surface)] border border-[var(--border)] rounded-[6px] px-2 py-1 font-mono tabular-nums"
          />
        </div>
        <div className="flex items-center justify-between sm:justify-start gap-2">
          <label className="text-[var(--muted)] whitespace-nowrap">Meta diaria (min):</label>
          <input
            type="number"
            min={60}
            max={1440}
            value={calcSettings.defaultExpected}
            onChange={(e) =>
              handleCalcSettingChange({
                defaultExpected: Math.max(60, Number(e.target.value || 480)),
              })
            }
            className="w-20 bg-[var(--surface)] border border-[var(--border)] rounded-[6px] px-2 py-1 font-mono tabular-nums"
          />
        </div>
        <label className="flex items-center gap-2 cursor-pointer sm:justify-end">
          <input
            type="checkbox"
            checked={calcSettings.autoApproveComplete}
            onChange={(e) =>
              handleCalcSettingChange({ autoApproveComplete: e.target.checked })
            }
            className="accent-[var(--primary)]"
          />
          <span>Confirmar jornadas completas automáticamente</span>
        </label>
      </div>

      {scanResult && scanResult.outOfPeriodDates.length > 0 && (
        <div className="px-3 py-2 bg-[var(--warning-bg)] border border-[var(--border)] rounded-[6px] flex items-start gap-2 text-[12px] text-[var(--warning)]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Se omitieron fechas de otro mes ({scanResult.outOfPeriodDates.join(', ')}). Si corresponden al archivo, verifica el mes destino antes de guardar.
          </span>
        </div>
      )}

      {scanResult && scanResult.ocrErrors && scanResult.ocrErrors.length > 0 && (
        <div className="px-3 py-2 bg-[var(--danger-bg)] border border-[var(--border)] rounded-[6px] flex items-start gap-2 text-[12px] text-[var(--danger)]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-medium">No se pudieron leer algunas imágenes incrustadas:</div>
            <div className="text-[11.5px]">{scanResult.ocrErrors.slice(0, 3).join(' · ')}</div>
          </div>
        </div>
      )}

      {/* Search & Filter Row */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscador: escribe nombre, hoja o DNI (ej. Juan Marcos, Marcos, Jorge)..."
            className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--primary)] rounded-[6px] pl-9 pr-8 py-1.5 text-[13px] outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
              aria-label="Limpiar búsqueda"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-1 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[6px] p-0.5 text-[12px]">
          {(
            [
              ['all', `Todos (${groups.length})`],
              ['review', `Por revisar`],
              ['unassigned', `Sin asignar (${metrics.unassignedGroups})`],
              ['confirmed', `Confirmados`],
            ] as [GroupFilter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`px-2.5 py-1 rounded-[5px] cursor-pointer transition-colors ${
                filter === id
                  ? 'bg-[var(--surface)] text-[var(--text)] font-medium border border-[var(--border)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Group List */}
      {filteredGroups.length === 0 ? (
        <div className="p-6 text-center border border-[var(--border)] rounded-[8px] bg-[var(--surface-subtle)] text-[var(--muted)]">
          No hay horarios visibles con el filtro actual.
        </div>
      ) : (
        <div className="space-y-2 max-h-[42vh] overflow-y-auto pr-0.5">
          {filteredGroups.map((grp) => {
            const expanded = Boolean(expandedKeys[grp.groupKey]);
            const imageShown =
              imageOpenKeys[grp.groupKey] ??
              (grp.sourceKind === 'image_ocr' && grp.entries.length === 0);
            const assigned = grp.assignedPayId ? rosterById.get(grp.assignedPayId) : null;
            const grpConfirmed = grp.entries.filter((e) => e.approved).length;
            const grpReview = grp.entries.filter((e) => !e.approved).length;
            const needsManualImage =
              !grp.ignored && grp.sourceKind === 'image_ocr' && grp.entries.length === 0;

            const statusTone = grp.ignored
              ? 'neutral'
              : !grp.assignedPayId
                ? 'danger'
                : grp.matchConfidence === 'ambiguous' || grpReview > 0 || needsManualImage
                  ? 'warning'
                  : 'success';

            const statusText = grp.ignored
              ? 'Omitido'
              : !grp.assignedPayId
                ? 'Sin asignar'
                : grp.matchConfidence === 'ambiguous'
                  ? 'Confirmar persona'
                  : needsManualImage
                    ? 'Revisar imagen'
                    : grpReview > 0
                      ? `${grpReview} día(s) por revisar`
                      : 'Listo / Confirmado';

            return (
              <div
                key={grp.groupKey}
                className={`border border-[var(--border)] rounded-[8px] bg-[var(--surface)] transition-opacity ${
                  grp.ignored ? 'opacity-55' : ''
                }`}
              >
                <div className="p-3 flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="font-semibold text-[13.5px] text-[var(--text)]">
                          {grp.rawLabel}
                        </span>
                        <span className="text-[11.5px] font-mono text-[var(--muted)] border border-[var(--border)] bg-[var(--surface-subtle)] rounded-[4px] px-1.5 py-0.5">
                          Hoja: {grp.sheetName}
                        </span>
                        <span className="text-[11.5px] text-[var(--muted)]">
                          {grp.formatLabel}
                        </span>
                        <StatusBadge text={statusText} tone={statusTone} />
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[var(--muted)] font-mono tabular-nums">
                        <span>{grp.entries.length} día(s)</span>
                        <span className="text-[var(--success)]">{grpConfirmed} conf.</span>
                        {grpReview > 0 && (
                          <span className="text-[var(--warning)]">{grpReview} falta revisar</span>
                        )}
                        {grp.summary.absentDays > 0 && (
                          <span className="text-[var(--danger)]">{grp.summary.absentDays} falta(s)</span>
                        )}
                        <span className="text-[var(--text)] font-semibold">
                          Total: {grp.summary.netasLabel}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <WorkerSearchPicker
                        group={grp}
                        roster={roster}
                        targetPeriodId={targetPeriodId}
                        onSelect={(payId) => handleAssignWorker(grp.groupKey, payId)}
                      />
                      {grp.previewImageUrl && (
                        <Button
                          size="sm"
                          onClick={() =>
                            setImageOpenKeys((prev) => ({
                              ...prev,
                              [grp.groupKey]: !imageShown,
                            }))
                          }
                        >
                          <ImageIcon className="w-3.5 h-3.5" />
                          <span>{imageShown ? 'Ocultar imagen' : 'Ver imagen'}</span>
                        </Button>
                      )}
                      <Button
                        size="sm"
                        onClick={() => toggleExpand(grp.groupKey)}
                      >
                        {expanded ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                        <span>Ver días</span>
                      </Button>
                      <Button
                        size="sm"
                        kind="ghost"
                        onClick={() =>
                          updateGroup(grp.groupKey, (g) => ({ ...g, ignored: !g.ignored }))
                        }
                      >
                        {grp.ignored ? 'Incluir' : 'Omitir'}
                      </Button>
                    </div>
                  </div>

                  {/* Quick fuzzy suggestions when ambiguous, suggested, or unassigned */}
                  {!grp.ignored &&
                    grp.suggestions.length > 0 &&
                    (grp.matchConfidence === 'ambiguous' ||
                      grp.matchConfidence === 'suggested' ||
                      !grp.assignedPayId) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11.5px]">
                        <span className="text-[var(--muted)] inline-flex items-center gap-1">
                          <UserCheck className="w-3.5 h-3.5" />
                          Coincidencias sugeridas:
                        </span>
                        {grp.suggestions.map((s) => {
                          const active = s.payId === grp.assignedPayId;
                          return (
                            <button
                              key={s.payId}
                              type="button"
                              onClick={() => handleAssignWorker(grp.groupKey, s.payId)}
                              className={`px-2 py-0.5 rounded-[5px] border text-left cursor-pointer transition-colors ${
                                active
                                  ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--text)] font-medium'
                                  : 'border-[var(--border)] bg-[var(--surface-subtle)] hover:border-[var(--primary)] text-[var(--text)]'
                              }`}
                            >
                              {s.label} · {s.reason}
                            </button>
                          );
                        })}
                      </div>
                    )}

                  {assigned && grp.matchConfidence === 'exact' && (
                    <div className="text-[11.5px] text-[var(--muted)]">
                      Vinculado a: <span className="text-[var(--text)] font-medium">{assigned.fullName}</span>
                      {assigned.dni ? ` · DNI ${assigned.dni}` : ''} · {assigned.empresa} ({assigned.regimen})
                    </div>
                  )}

                  {grp.ocrDudas && grp.ocrDudas.length > 0 && (
                    <div className="px-2.5 py-1.5 rounded-[6px] bg-[var(--warning-bg)] border border-[var(--border)] text-[11.5px] text-[var(--warning)]">
                      <span className="font-medium">Observaciones OCR: </span>
                      {grp.ocrDudas.map((d) => `Día ${d.dia}: ${d.motivo}`).join(' · ')}
                    </div>
                  )}

                  {grp.previewImageUrl && imageShown && (
                    <div className="p-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] overflow-x-auto">
                      <img
                        src={grp.previewImageUrl}
                        alt={`Captura de ${grp.sheetName}`}
                        className="max-h-56 w-auto object-contain rounded-[4px]"
                      />
                    </div>
                  )}
                </div>

                {/* Expandable Daily Table */}
                {expanded && (
                  <div className="border-t border-[var(--border)] bg-[var(--bg)] overflow-x-auto max-h-72">
                    <table className="w-full text-left border-collapse text-[12px]">
                      <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border)] text-[var(--muted)]">
                        <tr>
                          <th className="px-3 py-1.5 font-medium">Fecha</th>
                          <th className="px-3 py-1.5 font-medium">Marcaciones</th>
                          <th className="px-3 py-1.5 font-medium">Brutas</th>
                          <th className="px-3 py-1.5 font-medium">Netas</th>
                          <th className="px-3 py-1.5 font-medium">Estado / Revisión</th>
                          <th className="px-3 py-1.5 text-right font-medium">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {grp.entries.map((e) => (
                          <tr key={e.date} className="hover:bg-[var(--hover)]">
                            <td className="px-3 py-1.5 font-mono tabular-nums whitespace-nowrap">
                              {e.date}
                            </td>
                            <td className="px-3 py-1.5 font-mono tabular-nums">
                              {e.marks.length > 0 ? (
                                e.marks.join(' · ')
                              ) : e.status === 'Inasistencia' ? (
                                <span className="text-[var(--danger)]">Inasistencia</span>
                              ) : (
                                <span className="text-[var(--muted)]">{e.calcNote || e.status}</span>
                              )}
                            </td>
                            <td className="px-3 py-1.5 font-mono tabular-nums text-[var(--muted)]">
                              {e.brutasMin > 0 ? durationLabel(e.brutasMin) : '—'}
                            </td>
                            <td className="px-3 py-1.5 font-mono tabular-nums font-medium">
                              {e.netasMin > 0 ? durationLabel(e.netasMin) : '—'}
                            </td>
                            <td className="px-3 py-1.5">
                              <button
                                type="button"
                                onClick={() => handleToggleDayStatus(grp.groupKey, e.date)}
                                className="inline-flex items-center gap-1 text-[11.5px] hover:underline cursor-pointer"
                                title="Clic para alternar Asistió / Inasistencia"
                              >
                                {e.status === 'Inasistencia' ? (
                                  <span className="text-[var(--danger)] font-medium">Falta</span>
                                ) : e.calcStatus === 'REVISAR' || e.calcStatus === 'ERROR' ? (
                                  <span className="text-[var(--warning)] font-medium">
                                    {e.calcNote || 'Por revisar'}
                                  </span>
                                ) : (
                                  <span className="text-[var(--text)]">
                                    {e.calcStatus === 'NOCTURNO' ? 'Nocturno' : e.status}
                                  </span>
                                )}
                              </button>
                            </td>
                            <td className="px-3 py-1.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleToggleDayApprove(grp.groupKey, e.date)}
                                  className={`px-2 py-0.5 rounded-[4px] border text-[11.5px] font-medium cursor-pointer inline-flex items-center gap-1 ${
                                    e.approved
                                      ? 'border-[var(--border)] bg-[var(--surface)] text-[var(--success)]'
                                      : 'border-[var(--warning)] bg-[var(--warning-bg)] text-[var(--warning)]'
                                  }`}
                                >
                                  {e.approved ? (
                                    <>
                                      <CheckCircle2 className="w-3 h-3" />
                                      <span>Confirmado</span>
                                    </>
                                  ) : (
                                    <>
                                      <Clock className="w-3 h-3" />
                                      <span>Falta revisar</span>
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteDay(grp.groupKey, e.date)}
                                  className="p-1 text-[var(--muted)] hover:text-[var(--danger)] cursor-pointer"
                                  title="Quitar día de la importación"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="px-3 py-2 border-t border-[var(--border)] bg-[var(--surface-subtle)] flex flex-wrap items-center gap-2 text-[12px]">
                      <span className="text-[var(--muted)] font-medium">Agregar día:</span>
                      <input
                        type="date"
                        value={newDayDrafts[grp.groupKey]?.date || ''}
                        onChange={(e) =>
                          setNewDayDrafts((prev) => ({
                            ...prev,
                            [grp.groupKey]: {
                              date: e.target.value,
                              marks: prev[grp.groupKey]?.marks || '',
                              isAbsent: prev[grp.groupKey]?.isAbsent || false,
                            },
                          }))
                        }
                        className="bg-[var(--surface)] border border-[var(--border)] rounded-[5px] px-2 py-1 font-mono"
                      />
                      <input
                        type="text"
                        disabled={Boolean(newDayDrafts[grp.groupKey]?.isAbsent)}
                        value={newDayDrafts[grp.groupKey]?.marks || ''}
                        onChange={(e) =>
                          setNewDayDrafts((prev) => ({
                            ...prev,
                            [grp.groupKey]: {
                              date: prev[grp.groupKey]?.date || '',
                              marks: e.target.value,
                              isAbsent: prev[grp.groupKey]?.isAbsent || false,
                            },
                          }))
                        }
                        placeholder="Ej: 08:00 17:00"
                        className="bg-[var(--surface)] border border-[var(--border)] rounded-[5px] px-2 py-1 font-mono w-40 disabled:opacity-50"
                      />
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(newDayDrafts[grp.groupKey]?.isAbsent)}
                          onChange={(e) =>
                            setNewDayDrafts((prev) => ({
                              ...prev,
                              [grp.groupKey]: {
                                date: prev[grp.groupKey]?.date || '',
                                marks: prev[grp.groupKey]?.marks || '',
                                isAbsent: e.target.checked,
                              },
                            }))
                          }
                        />
                        <span>Inasistencia</span>
                      </label>
                      <Button size="sm" onClick={() => handleAddManualDay(grp.groupKey)}>
                        <Plus className="w-3.5 h-3.5" />
                        <span>Agregar</span>
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
