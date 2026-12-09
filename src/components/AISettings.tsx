import React,{useEffect,useState} from 'react';
import {useApp} from '../store';
import {Button} from './UI';
import {exportTableXlsx} from '../excel';
const basePrompt='Transcribe únicamente los registros visibles del reloj biométrico. Devuelve un archivo XLSX con la hoja Asistencia y las columnas DNI, Fecha, Marcaciones, Estado, Observación. Usa el DNI o código que el administrador haya proporcionado, nunca lo inventes; una fila por persona y día, fecha AAAA-MM-DD, todas las horas HH:MM en orden separadas por espacios. Si falta una marca, déjala incompleta y escribe la duda en Observación. Solo escribe Inasistencia si está indicada explícitamente. No calcules sueldos ni deducciones. No uses fórmulas.';
export function AISettings(){
  const {db,mutate,toast,alertError}=useApp();
  const [provider,setProvider]=useState<'gemini'|'openai'>('gemini');
  const [model,setModel]=useState('');const [key,setKey]=useState('');const [configured,setConfigured]=useState(false);const [busy,setBusy]=useState(false);
  const bridge=window.electronWindow?.ai;
  useEffect(()=>{let active=true;setKey('');setModel('');setConfigured(false);if(bridge)void bridge.config(provider).then(v=>{if(active){setModel(v.model);setConfigured(v.configured);}},()=>{if(active)setConfigured(false);});return()=>{active=false;};},[provider,bridge]);
  async function save(){if(!bridge)return;setBusy(true);try{const v=await bridge.save({provider,model,key});setConfigured(v.configured);setKey('');toast('Credencial guardada mediante protección del sistema');}catch(e){alertError('Configuración IA',e);}finally{setBusy(false);}}
  async function remove(){if(!bridge)return;setBusy(true);try{await bridge.remove(provider);setConfigured(false);setKey('');if(db.settings.ocrEngine===provider)mutate(d=>{d.settings.ocrEngine='local';});toast('Credencial eliminada');}catch(e){alertError('Configuración IA',e);}finally{setBusy(false);}}
  const text=db.settings.externalOcrPrompt??basePrompt;
  return <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4 space-y-3">
    <h2 className="font-semibold text-[14px]">Inteligencia artificial y OCR</h2>
    <p className="text-[var(--muted)] text-[12px]">OCR local por defecto. El motor externo se usa en la lectura de imágenes de Excel únicamente con autorización. Las conexiones todavía deben validarse con una cuenta real.</p>
    <label className="block">Motor para imágenes de Excel <select className="ml-2 bg-[var(--bg)] border rounded p-1" value={db.settings.ocrEngine||'local'} onChange={e=>mutate(d=>{d.settings.ocrEngine=e.target.value as typeof d.settings.ocrEngine;})}><option value="local">Local (Tesseract)</option><option value="gemini" disabled={!bridge}>Google Gemini</option><option value="openai" disabled={!bridge}>OpenAI</option></select></label>
    {bridge&&<div className="space-y-2 border border-[var(--border)] rounded p-3"><label>Proveedor <select className="ml-2 bg-[var(--bg)] border rounded p-1" disabled={busy} value={provider} onChange={e=>setProvider(e.target.value as typeof provider)}><option value="gemini">Gemini</option><option value="openai">OpenAI</option></select></label><p>{configured?'Credencial configurada':'Sin credencial'}</p><label className="block">Modelo compatible con visión<input className="block w-full bg-[var(--bg)] border rounded p-2" value={model} onChange={e=>setModel(e.target.value)}/></label><label className="block">Clave API<input type="password" autoComplete="off" className="block w-full bg-[var(--bg)] border rounded p-2" value={key} onChange={e=>setKey(e.target.value)} /></label><div className="flex gap-2"><Button disabled={busy||!key||!model} onClick={()=>void save()}>Guardar credencial</Button><Button disabled={busy||!configured} kind="danger" onClick={()=>void remove()}>Eliminar credencial</Button></div></div>}
    <h3 className="font-semibold">IA externa sin API</h3><p className="text-[var(--muted)]">Usa únicamente imágenes que estés autorizado a compartir; la plantilla debe completarse con datos reales revisados antes de importar.</p>
    <textarea rows={7} className="w-full bg-[var(--bg)] border border-[var(--border)] rounded p-2" value={text} onChange={e=>mutate(d=>{d.settings.externalOcrPrompt=e.target.value;})}/>
    <div className="flex flex-wrap gap-2"><Button onClick={()=>void navigator.clipboard.writeText(text).then(()=>toast('Prompt copiado'),e=>alertError('Copiar prompt',e))}>Copiar prompt</Button><Button onClick={()=>exportTableXlsx('Plantilla_Asistencia_IA.xlsx',['DNI','Fecha','Marcaciones','Estado','Observación'],[])}>Obtener plantilla Excel</Button><Button onClick={()=>mutate(d=>{d.settings.externalOcrPrompt=basePrompt;})}>Restablecer prompt</Button></div>
  </section>;
}
