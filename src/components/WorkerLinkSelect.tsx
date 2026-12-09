import React, { useState } from 'react';
import { useApp } from '../store';
import { registerWorkerMonthLink } from '../services';
import { searchUnlinkedWorkers } from '../workerDirectory';
import type { Person } from '../types';
const field='bg-[var(--bg)] border border-[var(--border)] rounded p-1.5 text-[12px]';
export function LinkWorkerInline({person,periodId,company,onLinked,onCancel}:{person:Person;periodId:number|null;company:string;onLinked:(id:string)=>void;onCancel:()=>void}) {
  const {db,mutate,toast,requestWorkerAuth}=useApp();
  const [emp,setEmp]=useState(company==='Todas'?'':company);
  const [reg,setReg]=useState<'Planilla'|'RH'|''>('');
  const [error,setError]=useState('');
  const companies=Array.from(new Set(['GPI','ERCON','GPS',...db.pays.map(p=>p.empresa).filter(Boolean),...(company==='Todas'?[]:[company])]));
  const period=db.periods.find(p=>p.id===periodId&&!p.eliminado);
  const save=()=>{if(!reg||!emp)return;requestWorkerAuth(`Vincular ${person.apellidos} ${person.nombres} a ${emp} (${reg})`,()=>{try{let id='';mutate(d=>{id=registerWorkerMonthLink(d,person.id,periodId,{empresa:emp,regimen:reg}).id;});onLinked(id);toast('Trabajador vinculado al mes');}catch(e){setError(e instanceof Error?e.message:String(e));}});};
  return <div className="w-full border border-[var(--warning)] rounded p-2 space-y-2 bg-[var(--surface)] text-[12px]">
    <div className="font-medium">{person.apellidos} {person.nombres} · Sin vínculo en este filtro</div>
    <div>Destino: {period?`${period.mes} ${period.anio}`:'Selecciona un periodo existente'}. Sueldo pendiente de definir.</div>
    <div className="flex flex-wrap gap-2"><select aria-label="Empresa del vínculo" className={field} value={emp} onChange={e=>setEmp(e.target.value)}><option value="">Empresa...</option>{companies.filter(c=>company==='Todas'||c===company).map(c=><option key={c}>{c}</option>)}</select><select aria-label="Régimen del vínculo" className={field} value={reg} onChange={e=>setReg(e.target.value as typeof reg)}><option value="">Régimen...</option><option value="Planilla">Planilla</option><option value="RH">Honorarios</option></select></div>
    {error&&<p role="alert" className="text-[var(--danger)]">{error}</p>}
    <div className="flex gap-2"><button type="button" className={field} onClick={onCancel}>Cancelar</button><button type="button" className={field+' font-semibold text-[var(--primary)] disabled:opacity-50'} disabled={!emp||!reg||!period||Boolean(period.cerrado)} onClick={save}>Vincular y seleccionar</button></div>
  </div>;
}
export function MonthlyWorkerSelect({value,onValue,children,className,periodId,disabled=false}:{value:string;onValue:(id:string)=>void;children?:React.ReactNode;className?:string;periodId?:number|null;disabled?:boolean}) {
  const {db,pid,company}=useApp();const target=periodId===undefined?pid:periodId;
  const [personId,setPersonId]=useState('');const person=db.people.find(p=>p.id===personId);
  const unlinked=searchUnlinkedWorkers(db,target,company);
  const period=db.periods.find(p=>p.id===target&&!p.eliminado);
  return <div className="flex-1 min-w-0 space-y-1"><select aria-label="Trabajador o vínculo" disabled={disabled} value={personId?`__person_${personId}`:value} className={className||field+' w-full'} onChange={e=>{const v=e.target.value;if(v.startsWith('__person_'))setPersonId(v.slice(9));else{setPersonId('');onValue(v);}}}>{children}{unlinked.length>0&&<optgroup label="Personal sin vínculo en este mes / empresa">{unlinked.map(p=><option key={p.id} value={`__person_${p.id}`} disabled={!period||Boolean(period.cerrado)}>{p.apellidos} {p.nombres} · Sin vínculo</option>)}</optgroup>}</select>{person&&<LinkWorkerInline key={`${person.id}:${target}:${company}`} person={person} periodId={target} company={company} onCancel={()=>setPersonId('')} onLinked={id=>{setPersonId('');onValue(id);}}/>}</div>;
}
