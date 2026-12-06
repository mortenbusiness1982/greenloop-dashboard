'use client';
// New proposals from the dashboard (owner decision 2026-12-06): pick an installed playbook, how many, optional
// companies and a short note. The Mac finds the companies and runs the usual pipeline; progress appears below.
import {useEffect,useState} from 'react';
import {Loader2,Plus,Sparkles} from 'lucide-react';
import {marketingRequest} from '@/lib/marketingApi';

type Playbook={id:string;name:string;description:string};
const field='min-h-11 w-full rounded-lg border border-[var(--gl-hairline)] bg-white px-3 text-sm text-[var(--gl-ink)]';
export default function MarketingNewRequest({token,es,onSent,alwaysOpen=false}:{token:string;es:boolean;onSent:()=>void;alwaysOpen?:boolean}){
  const [open,setOpen]=useState(alwaysOpen),[playbooks,setPlaybooks]=useState<Playbook[]|null>(null);
  const [sector,setSector]=useState(''),[drafts,setDrafts]=useState(3),[companies,setCompanies]=useState(''),[note,setNote]=useState('');
  const [busy,setBusy]=useState(false),[msg,setMsg]=useState<[string,boolean]|null>(null);
  useEffect(()=>{if(!open||playbooks)return;const c=new AbortController();
    marketingRequest<{playbooks:Playbook[]}>(token,'playbooks',{signal:c.signal}).then(r=>{const l=Array.isArray(r.playbooks)?r.playbooks:[];setPlaybooks(l);if(l[0])setSector(s=>s||l[0].id);}).catch(()=>{if(!c.signal.aborted)setPlaybooks([]);});
    return ()=>c.abort();},[open,playbooks,token]);
  const chosen=playbooks?.find(p=>p.id===sector);
  const submit=async()=>{
    const list=companies.split(/[,\n]/).map(s=>s.trim()).filter(Boolean);
    if(list.length>10){setMsg([es?'Máximo 10 empresas.':'At most 10 companies.',false]);return;}
    if(/@/.test(companies+note)){setMsg([es?'Sin emails en la solicitud.':'No email addresses in the request.',false]);return;}
    setBusy(true);setMsg(null);
    try{await marketingRequest(token,'requests',{signal:new AbortController().signal,body:{sector,drafts,companies:list,note:note.trim()}});
      setMsg([es?'Solicitud recibida. El Mac la recoge en menos de un minuto; sigue su estado abajo.':'Request received. The Mac picks it up within a minute; follow it below.',true]);setCompanies('');setNote('');onSent();}
    catch(e){const m=e instanceof Error?e.message:'';
      setMsg([m.includes('TOO_MANY_OPEN')?(es?'Ya hay 3 solicitudes en cola. Espera a que termine una.':'3 requests are already queued.'):
        m.includes('PLAYBOOK_NOT_INSTALLED')?(es?'Ese sector no tiene playbook instalado.':'That sector has no installed playbook.'):(es?'No se ha podido enviar. Inténtalo de nuevo.':'Not sent. Try again.'),false]);}
    finally{setBusy(false);}
  };
  if(!open)return <button type="button" onClick={()=>setOpen(true)} style={{background:'var(--gl-green)',borderColor:'var(--gl-green)',color:'#fff'}}
    className="inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 text-sm font-semibold"><Plus size={16} aria-hidden="true"/>{es?'Nueva solicitud':'New request'}</button>;
  return <section aria-label={es?'Nueva solicitud':'New request'} className="rounded-lg border border-[var(--gl-hairline)] bg-[var(--gl-paper)] p-4">
    <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold">{es?'Nueva solicitud de propuestas':'New proposal request'}</h2>
      {!alwaysOpen&&<button type="button" onClick={()=>setOpen(false)} className="text-sm text-[var(--gl-ink-muted)]" style={{border:0,background:'transparent'}}>{es?'Cerrar':'Close'}</button>}</div>
    {playbooks===null?<p role="status" className="text-sm">{es?'Cargando sectores…':'Loading sectors…'}</p>:!playbooks.length?
      <p className="text-sm text-[var(--gl-ink-muted)]">{es?'El Mac aún no ha publicado los sectores disponibles. Vuelve a intentarlo en un minuto.':'The Mac has not published the available sectors yet. Try again in a minute.'}</p>:
    <div className="grid gap-3 md:grid-cols-[2fr_1fr]">
      <label className="block text-sm"><span className="mb-1 block font-semibold text-[var(--gl-ink-soft)]">{es?'Sector (playbook)':'Sector (playbook)'}</span>
        <select className={field} value={sector} onChange={e=>setSector(e.target.value)}>{playbooks.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          <option disabled value="">{es?'Otro sector: requiere un playbook nuevo':'Other sector: needs a new playbook'}</option></select>
        {chosen?.description&&<span className="mt-1 block text-xs text-[var(--gl-ink-muted)]">{chosen.description}</span>}</label>
      <label className="block text-sm"><span className="mb-1 block font-semibold text-[var(--gl-ink-soft)]">{es?'Cuántas':'How many'}</span>
        <select className={field} value={drafts} onChange={e=>setDrafts(Number(e.target.value))}>{Array.from({length:10},(_,i)=>i+1).map(n=><option key={n} value={n}>{n}</option>)}</select></label>
      <label className="block text-sm md:col-span-2"><span className="mb-1 block font-semibold text-[var(--gl-ink-soft)]">{es?'Empresas concretas (opcional, separadas por comas)':'Specific companies (optional, comma-separated)'}</span>
        <input className={field} value={companies} maxLength={1000} onChange={e=>setCompanies(e.target.value)} placeholder={es?'p. ej. Wonders, naturitas.es':'e.g. Wonders, naturitas.es'}/></label>
      <label className="block text-sm md:col-span-2"><span className="mb-1 block font-semibold text-[var(--gl-ink-soft)]">{es?'Nota (opcional)':'Note (optional)'}</span>
        <input className={field} value={note} maxLength={300} onChange={e=>setNote(e.target.value)} placeholder={es?'p. ej. solo Andalucía, agencias de aventura':'e.g. Andalusia only'}/></label>
      <div className="md:col-span-2"><button type="button" disabled={busy||!sector} onClick={()=>void submit()} style={{background:'var(--gl-green)',borderColor:'var(--gl-green)',color:'#fff'}}
        className="inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 text-sm font-semibold disabled:opacity-50">{busy?<Loader2 size={16} className="animate-spin" aria-hidden="true"/>:<Sparkles size={16} aria-hidden="true"/>}{busy?(es?'Procesando…':'Processing…'):(es?'Generar':'Generate')}</button>
        <span className="ml-3 text-xs text-[var(--gl-ink-muted)]">{es?'Usa créditos de Apollo dentro del límite diario.':'Uses Apollo credits within the daily cap.'}</span></div>
    </div>}
    {msg&&<p role="status" className={'mt-2 text-sm '+(msg[1]?'text-[var(--gl-green-deep)]':'text-red-700')}>{msg[0]}</p>}
  </section>;
}
