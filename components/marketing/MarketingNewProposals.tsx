'use client';
// "Nuevas propuestas" (owner decision 2026-12-06): proposals requested from the dashboard, kept apart from the general
// list. Each request shows its live state; its proposals can be opened, discarded or sent in bulk with ONE
// confirmation listing every recipient. The API still checks each send (opt-outs, one per company, Recycling, 20/day).
import {useCallback,useEffect,useRef,useState} from 'react';
import {Loader2,CheckCircle2,XCircle,Clock} from 'lucide-react';
import {marketingRequest} from '@/lib/marketingApi';
import MarketingNewRequest from './MarketingNewRequest';
import {sendError,canContinueAfterSendError} from './MarketingSend';
import WhenChip from './WhenChip';

type Prop={proposal_id:string;revision:number;state_version:number;queue_state:string;campaign:string|null;company:string|null;domain:string|null;email_subject:string|null;
  contact_name:string|null;contact_role:string|null;created_at:string;send_status:string|null;send_email:string|null;sent_at:string|null;send_revision:number|null};
type Req={request_id:string;sector:string;drafts:number;companies:string[];note:string|null;status:'queued'|'running'|'done'|'failed';code:string|null;created_at:string;finished_at:string|null;
  progress:{status:string;summary:string;items:{company:string;domain:string;step:string;note:string|null}[]}|null;proposals:Prop[]};
const NAMES:Record<string,string>={'travel-agencies':'Agencias de viajes','ecommerce':'E-commerce','private-education':'Educación privada','furniture-home':'Muebles y hogar'};
const ready=(p:Prop)=>p.send_status==='ready'&&p.send_revision===p.revision&&!!p.send_email;
const sent=(p:Prop)=>p.send_status==='sent'||p.send_status==='sending'||p.send_status==='failed';
const hidden=(p:Prop)=>p.queue_state==='disregarded'||p.queue_state==='deleted';
const btn='inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-semibold disabled:opacity-50';
const green={background:'var(--gl-green)',borderColor:'var(--gl-green)',color:'#fff'},red={background:'#dc2626',borderColor:'#dc2626',color:'#fff'},plain={background:'#fff',borderColor:'var(--gl-hairline)',color:'var(--gl-ink)'};
const clock=()=>Date.now();
const time=(s:string)=>{try{return new Date(s).toLocaleString('es-ES',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});}catch{return '';}};

export default function MarketingNewProposals({token,es,selected,onOpen,refreshKey,onChanged}:{token:string;es:boolean;selected:string;onOpen:(id:string)=>void;refreshKey:number;onChanged:()=>void}){
  const [reqs,setReqs]=useState<Req[]|null>(null),[checked,setChecked]=useState<Set<string>>(new Set()),[showAll,setShowAll]=useState(false);
  const [bulk,setBulk]=useState<null|{phase:'approving'|'waiting'|'confirm'|'sending'|'done';ids:string[];excluded:[string,string][];results:[string,string][];started:number;targets?:Prop[]}>(null);
  const [msg,setMsg]=useState(''),[now,setNow]=useState(0),[kick,setKick]=useState(0);
  const alive=useRef(true);useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const sendLock=useRef(false);
  const bulkRef=useRef(bulk);useEffect(()=>{bulkRef.current=bulk;},[bulk]);
  const fetchReqs=useCallback(async()=>{try{const r=await marketingRequest<{requests:Req[]}>(token,'requests',{signal:new AbortController().signal});return Array.isArray(r.requests)?r.requests:[];}catch{return null;}},[token]);
  // While waiting for verified emails: all ready -> one confirmation; after 6 minutes the missing ones are left out.
  const checkWaiting=useCallback((list:Req[])=>{const b=bulkRef.current;if(b?.phase!=='waiting')return;
    const ps=b.ids.map(id=>list.flatMap(r=>r.proposals).find(p=>p.proposal_id===id)).filter((p):p is Prop=>!!p);
    if(ps.length===b.ids.length&&ps.every(ready))setBulk({...b,phase:'confirm',targets:ps.map(p=>({...p}))});
    else if(Date.now()-b.started>6*60000){const late=ps.filter(p=>!ready(p)),targets=ps.filter(ready).map(p=>({...p}));
      setBulk({...b,phase:'confirm',targets,ids:targets.map(p=>p.proposal_id),excluded:[...b.excluded,...late.map(p=>[p.company||p.domain||'',es?'sin email verificado todavía':'no verified email yet'] as [string,string])]});}
  },[es]);
  const load=useCallback(async()=>{const list=await fetchReqs();if(!alive.current)return;if(list){setReqs(list);setNow(Date.now());checkWaiting(list);}else setReqs(p=>p??[]);},[fetchReqs,checkWaiting]);
  // Poll: every 5 s while something is queued, running or waiting for emails; otherwise every 30 s.
  useEffect(()=>{let stop=false,timer:ReturnType<typeof setTimeout>|undefined;
    const run=async()=>{const list=await fetchReqs();if(stop||!alive.current)return;
      if(list){setReqs(list);setNow(Date.now());checkWaiting(list);}else setReqs(p=>p??[]);
      const busy=!!list?.some(r=>r.status==='queued'||r.status==='running')||bulkRef.current?.phase==='waiting';
      timer=setTimeout(run,busy?5000:30000);};
    void run();return ()=>{stop=true;if(timer)clearTimeout(timer);};
  },[fetchReqs,checkWaiting,refreshKey,kick]);
  const all=(reqs||[]).flatMap(r=>r.proposals);
  const byId=(id:string)=>all.find(p=>p.proposal_id===id);
  const toggle=(id:string)=>setChecked(prev=>{const n=new Set(prev);if(n.has(id))n.delete(id);else n.add(id);return n;});
  const chosen=[...checked].map(byId).filter((p):p is Prop=>!!p&&!sent(p)&&!hidden(p));

  const startSend=async()=>{
    const list=chosen;if(!list.length)return;
    setMsg('');setBulk({phase:'approving',ids:[],excluded:[],results:[],started:clock()});
    const ok:string[]=[],excluded:[string,string][]=[];
    for(const p of list){
      if(ready(p)){ok.push(p.proposal_id);continue;}
      try{await marketingRequest(token,`proposals/${p.proposal_id}/approve-send`,{signal:new AbortController().signal,body:{revision:p.revision,expected_state_version:p.state_version}});ok.push(p.proposal_id);}
      catch(e){excluded.push([p.company||p.domain||'',sendError(e,es)]);}
    }
    await load();
    setBulk({phase:ok.length?'waiting':'done',ids:ok,excluded,results:[],started:clock()});setKick(x=>x+1);
  };
  const confirmSend=async()=>{
    if(!bulk?.targets?.length||sendLock.current)return;sendLock.current=true;const targets=bulk.targets;setBulk(b=>b&&{...b,phase:'sending'});let results:[string,string][]=[];
    for(const [index,p] of targets.entries()){const id=p.proposal_id;
      try{const r=await marketingRequest<{send:{proposal_id:string;revision:number;status:string}}>(token,`proposals/${id}/send`,{signal:new AbortController().signal,body:{revision:p.revision,confirm_email:p.send_email}});if(r.send?.proposal_id!==id||r.send.revision!==p.revision||r.send.status!=='sent')throw Error('Send not confirmed');results=[...results,[p.company||'',es?'Enviada':'Sent']];}
      catch(e){results=[...results,[p.company||'',sendError(e,es)]];
        if(!canContinueAfterSendError(e)){results=[...results,...targets.slice(index+1).map(p=>[p.company||'',es?'No intentada':'Not attempted'] as [string,string])];break;}
      }
      const shown=results;if(alive.current)setBulk(b=>b&&{...b,results:shown});
    }
    setChecked(new Set());await load();const final=results;setBulk(b=>b&&{...b,phase:'done',results:final});sendLock.current=false;
  };
  const discard=async()=>{
    const list=chosen;if(!list.length)return;
    if(!window.confirm(es?`¿Descartar ${list.length} propuestas?`:`Discard ${list.length} proposals?`))return;
    let failed=0;
    for(const p of list){try{await marketingRequest(token,`proposals/${p.proposal_id}/queue`,{signal:new AbortController().signal,body:{expected_state_version:p.state_version,queue_state:'disregarded',campaign:p.campaign??''}});}catch{failed++;}}
    setChecked(new Set());setMsg(failed?(es?`${failed} sin confirmar; actualiza.`:`${failed} not confirmed.`):'');await load();onChanged();
  };

  const state=(p:Prop)=>sent(p)?[p.send_status==='sent'?(es?'Enviada':'Sent'):(es?'Entrega sin confirmar':'Delivery unconfirmed'),'bg-[var(--gl-green-soft)] text-[var(--gl-green-deep)]']:ready(p)?[es?'Lista para enviar':'Ready','bg-[var(--gl-green-soft)] text-[var(--gl-green-deep)]']
    :p.send_status==='awaiting_recipient'?[es?'Buscando email':'Finding email','bg-[var(--gl-amber-soft)] text-[var(--gl-amber-ink)]']:p.send_status==='failed'?[es?'Envío fallido':'Send failed','bg-red-50 text-red-800']
    :hidden(p)?[es?'Descartada':'Discarded','bg-[var(--gl-card-cream)] text-[var(--gl-ink-muted)]']:[es?'Borrador':'Draft','bg-[var(--gl-card-cream)] text-[var(--gl-ink-soft)]'];
  const header=(r:Req)=>{
    if(r.status==='queued')return [<Clock key="i" size={16} className="text-[var(--gl-ink-muted)]" aria-hidden="true"/>,es?'En cola · el Mac la recoge en menos de un minuto':'Queued'];
    if(r.status==='running')return [<Loader2 key="i" size={16} className="animate-spin text-[var(--gl-green)]" aria-hidden="true"/>,r.progress?.summary||(es?'Procesando…':'Processing…')];
    if(r.status==='done')return [<CheckCircle2 key="i" size={16} className="text-[var(--gl-green)]" aria-hidden="true"/>,(es?'Terminada · ':'Finished · ')+(r.progress?.summary||'')];
    return [<XCircle key="i" size={16} className="text-red-700" aria-hidden="true"/>,(es?'No se pudo completar · ':'Not completed · ')+(r.progress?.summary||r.code||'')];
  };
  return <div className="space-y-4">
    <MarketingNewRequest token={token} es={es} alwaysOpen onSent={()=>setKick(x=>x+1)}/>
    {(checked.size>0||bulk)&&<div className="sticky top-16 z-10 rounded-lg border border-[var(--gl-hairline)] bg-[var(--gl-paper)] p-3 shadow-sm">
      {!bulk&&<div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold">{chosen.length} {es?'seleccionadas':'selected'}</span>
        <button type="button" className={btn} style={green} disabled={!chosen.length} onClick={()=>void startSend()}>{es?'Enviar seleccionadas':'Send selected'}</button>
        <button type="button" className={btn} style={red} disabled={!chosen.length} onClick={()=>void discard()}>{es?'Descartar seleccionadas':'Discard selected'}</button>
        <button type="button" className={btn} style={plain} onClick={()=>setChecked(new Set())}>{es?'Quitar selección':'Clear'}</button></div>}
      {bulk&&(bulk.phase==='approving'||bulk.phase==='waiting')&&<p className="flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin text-[var(--gl-green)]" aria-hidden="true"/>
        {bulk.phase==='approving'?(es?'Aprobando…':'Approving…'):(es?`Añadiendo emails verificados… ${bulk.ids.map(byId).filter(p=>p&&ready(p)).length} de ${bulk.ids.length}`:`Attaching verified emails… ${bulk.ids.map(byId).filter(p=>p&&ready(p)).length} of ${bulk.ids.length}`)}</p>}
      {bulk&&(bulk.phase==='confirm'||bulk.phase==='sending'||bulk.phase==='done')&&<div className="space-y-2 text-sm">
        {bulk.phase==='confirm'&&<><p className="font-semibold">{es?`Confirmar envío de ${bulk.ids.length} propuestas desde morten@greenloopapp.com, con el PDF adjunto:`:`Confirm sending ${bulk.ids.length} proposals:`}</p>
          <ul className="list-disc pl-5">{(bulk.targets||[]).map(p=><li key={p.proposal_id}><strong>{p.company}</strong> · {p.contact_name} &lt;{p.send_email}&gt; · {p.email_subject} · v{p.revision}</li>)}</ul></>}
        {bulk.results.length>0&&<ul className="pl-1">{bulk.results.map(([c,r],i)=><li key={i}>{c}: {r}</li>)}</ul>}
        {bulk.excluded.length>0&&<div><p className="text-[var(--gl-ink-muted)]">{es?'No se enviarán:':'Not sent:'}</p><ul className="pl-1">{bulk.excluded.map(([c,r],i)=><li key={i}>{c}: {r}</li>)}</ul></div>}
        <div className="flex gap-2">{bulk.phase==='confirm'&&bulk.ids.length>0&&<button type="button" className={btn} style={green} onClick={()=>void confirmSend()}>{es?`Enviar ${bulk.ids.length}`:`Send ${bulk.ids.length}`}</button>}
          {bulk.phase==='sending'?<span className="flex items-center gap-2"><Loader2 size={16} className="animate-spin" aria-hidden="true"/>{es?'Enviando…':'Sending…'}</span>
            :<button type="button" className={btn} style={plain} onClick={()=>{setBulk(null);if(bulk.phase==='done')onChanged();}}>{bulk.phase==='done'?(es?'Cerrar':'Close'):(es?'Cancelar':'Cancel')}</button>}</div>
        {bulk.phase==='confirm'&&<p className="text-xs text-[var(--gl-ink-muted)]">{es?'Si cancelas, quedan aprobadas en «Lista para enviar» y puedes enviarlas después.':'If you cancel, they stay approved.'}</p>}
      </div>}
    </div>}
    {msg&&<p role="status" className="text-sm">{msg}</p>}
    <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">{es?'Solicitudes':'Requests'}</h2>
      <label className="flex items-center gap-2 text-xs text-[var(--gl-ink-muted)]"><input type="checkbox" checked={showAll} onChange={e=>setShowAll(e.target.checked)}/>{es?'Mostrar descartadas':'Show discarded'}</label></div>
    {reqs===null?<p role="status" className="text-sm">{es?'Cargando…':'Loading…'}</p>:!reqs.length?<p className="text-sm text-[var(--gl-ink-muted)]">{es?'Aún no hay solicitudes. Rellena el formulario y pulsa «Generar».':'No requests yet.'}</p>:
    reqs.map(r=>{const [icon,text]=header(r);const ps=r.proposals.filter(p=>showAll||!hidden(p));
      return <section key={r.request_id} className="overflow-hidden rounded-lg border border-[var(--gl-hairline)] bg-[var(--gl-paper)]">
        <div className="border-b border-[var(--gl-hairline)] px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{NAMES[r.sector]||r.sector} · {r.drafts} · {time(r.created_at)}</strong>
            <span className="flex items-center gap-2 text-xs">{icon}<span>{text}</span></span></div>
          {(r.note||r.companies.length>0)&&<p className="mt-1 text-xs text-[var(--gl-ink-muted)]">{[r.companies.join(', '),r.note].filter(Boolean).join(' · ')}</p>}
          {r.status==='queued'&&now-Date.parse(r.created_at)>5*60000&&<p className="mt-1 text-xs text-red-700">{es?'El Mac no la ha recogido en 5 minutos. Comprueba que el Mac está encendido.':'The Mac has not picked it up in 5 minutes.'}</p>}
        </div>
        {ps.length>0?<ul className="divide-y divide-[var(--gl-hairline)]">{ps.map(p=>{const [label,tone]=state(p),can=!sent(p)&&!hidden(p);
          return <li key={p.proposal_id} className={'flex items-start gap-1 '+(selected===p.proposal_id?'bg-[var(--gl-card-cream)]':'')}>
            <label className="flex min-h-11 min-w-11 items-center justify-center"><input type="checkbox" className="h-4 w-4" disabled={!can||!!bulk} checked={checked.has(p.proposal_id)} onChange={()=>toggle(p.proposal_id)} aria-label={(es?'Seleccionar ':'Select ')+p.company}/></label>
            <button type="button" onClick={()=>onOpen(p.proposal_id)} style={{border:0,borderRadius:0,background:'transparent'}} className="block min-w-0 flex-1 px-2 py-3 text-left hover:bg-[var(--gl-card-cream)]">
              <span className="flex items-start justify-between gap-2"><strong className="text-sm">{p.company}</strong><span className={'rounded-full px-2 py-0.5 text-[11px] font-bold '+tone}>{label}</span></span>
              {p.email_subject&&<span className="mt-1 block line-clamp-2 text-sm">{p.email_subject}</span>}
              <span className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[var(--gl-ink-muted)]"><WhenChip iso={p.created_at} es={es}/><span className="min-w-0 break-all">{[p.contact_name,p.contact_role,p.send_email].filter(Boolean).join(' · ')}</span></span>
            </button></li>;})}</ul>
        :r.status==='running'||r.status==='queued'?<p className="flex items-center gap-2 px-4 py-3 text-sm text-[var(--gl-ink-muted)]"><Loader2 size={14} className="animate-spin" aria-hidden="true"/>{es?'Las propuestas aparecerán aquí según estén listas.':'Proposals appear here as they are ready.'}</p>
        :<p className="px-4 py-3 text-sm text-[var(--gl-ink-muted)]">{es?'Sin propuestas.':'No proposals.'}</p>}
        {r.progress&&r.progress.items.some(i=>i.step==='skipped'||i.step==='failed')&&<details className="border-t border-[var(--gl-hairline)] px-4 py-2 text-xs text-[var(--gl-ink-muted)]"><summary className="cursor-pointer">{es?'Empresas descartadas por el sistema':'Companies skipped'} ({r.progress.items.filter(i=>i.step==='skipped'||i.step==='failed').length})</summary>
          <ul className="mt-1">{r.progress.items.filter(i=>i.step==='skipped'||i.step==='failed').map(i=><li key={i.domain}>{i.company}{i.note?' · '+i.note:''}</li>)}</ul></details>}
      </section>;})}
  </div>;
}
