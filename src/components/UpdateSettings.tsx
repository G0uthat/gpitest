import React,{useState} from 'react';
import {Button} from './UI';
export function UpdateSettings(){
  const [status,setStatus]=useState('');const [busy,setBusy]=useState(false);
  const bridge=window.electronWindow?.checkUpdates;
  async function check(){if(!bridge)return;setBusy(true);try{const v=await bridge();setStatus(v.state==='available'?`Nueva versión ${v.latest} disponible (instalada: ${v.installed}).`:v.state==='current'?`Versión instalada ${v.installed}; no se detectó una versión posterior.`:'No se pudo consultar una Release pública.');}catch{setStatus('No se pudo comprobar la actualización.');}finally{setBusy(false);}}
  return <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4 space-y-2"><h2 className="font-semibold text-[14px]">Actualizaciones</h2><p className="text-[var(--muted)]">El actualizador independiente comprueba GitHub antes de abrir la aplicación. Descarga y verifica las versiones disponibles; la instalación se autoriza por separado. Aquí también puedes comprobar versiones estables.</p><Button disabled={!bridge||busy} onClick={()=>void check()}>{busy?'Comprobando…':'Buscar actualizaciones'}</Button>{status&&<p role="status">{status}</p>}<p className="select-all text-[12px] text-[var(--muted)]">https://github.com/G0uthat/gpitest/releases</p></section>;
}
