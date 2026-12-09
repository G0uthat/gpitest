import type { AppDatabase, Person } from './types';
export const workerSearchText = (v: string) => v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ');
export function searchUnlinkedWorkers(db: AppDatabase, pid: number | null, company = 'Todas', query = ''): Person[] {
  const linked = new Set(db.pays.filter(p => !p.eliminado && p.periodo === pid && (company === 'Todas' || workerSearchText(p.empresa) === workerSearchText(company))).map(p => p.persona));
  const tokens = workerSearchText(query).split(' ').filter(Boolean);
  return db.people.filter(p => !linked.has(p.id) && tokens.every(t => workerSearchText(`${p.apellidos} ${p.nombres} ${p.dni}`).includes(t))).sort((a,b) => `${a.apellidos} ${a.nombres}`.localeCompare(`${b.apellidos} ${b.nombres}`, 'es'));
}
export type LiveRosterEntry = { id:string; dni:string; apellidos:string; nombres:string; fullName:string; empresa:string; regimen:string; vinculo?:string };
export function refreshWorkerRoster(db: AppDatabase, pid: number | null, scanned: LiveRosterEntry[], allowExisting: (id:string)=>boolean = () => true): LiveRosterEntry[] {
  const current = db.pays.filter(p => !p.eliminado && p.periodo === pid && allowExisting(p.id));
  const valid = new Set(current.map(p => p.id));
  const result = scanned.filter(r => r.id.startsWith('__preview_') || valid.has(r.id)).filter(r=>r.id.startsWith('__preview_'));
  for (const p of current) {
    const person = db.people.find(x => x.id === p.persona); if (!person) continue;
    result.push({ id:p.id, dni:person.dni, apellidos:person.apellidos, nombres:person.nombres, fullName:`${person.apellidos} ${person.nombres}`.trim(), empresa:p.empresa, regimen:p.regimen, vinculo:p.vinculo || p.id });
  }
  return result.sort((a,b)=>a.fullName.localeCompare(b.fullName,'es'));
}
