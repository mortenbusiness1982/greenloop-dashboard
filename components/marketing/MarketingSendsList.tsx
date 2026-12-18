'use client';
// "Listos para enviar" and "Enviados" for the owner's proposals, from the send records (approve → email → send).
import {useEffect,useRef,useState} from 'react';
import {marketingRequest} from '@/lib/marketingApi';
import {sendError,canContinueAfterSendError} from './MarketingSend';

type Row={proposal_id:string;revision:number;domain:string;company:string|null;contact_name:string|null;recipient_name:string|null;email:string|null;email_subject:string|null;status:string;sent_at:string|null;error:string|null};
export const useSends=(token:string,refresh:number,enabled=true)=>{const [rows,setRows]=useState<Row[]|null>(null);
  useEffect(()=>{
    if(!enabled)return;
    const c=new AbortController();let timer:ReturnType<typeof setTimeout>;
    const load=async()=>{try{const r=await marketingRequest<{sends:Row[]}>(token,'sends',{signal:c.signal});if(!c.signal.aborted)setRows(Array.isArray(r.sends)?r.sends:[]);}
      catch{if(c.signal.aborted)return;}
      if(!c.signal.aborted)timer=setTimeout(load,10000);
    };
    void load();return ()=>{c.abort();clearTimeout(timer);};
  },[token,refresh,enabled]);
  return rows;
};
export const isReady=(r:Row)=>r.status==='awaiting_recipient'||r.status==='ready';
export const isSent=(r:Row)=>r.status==='sent'||r.status==='sending'||r.status==='failed';
export default function MarketingSendsList({token,rows,mode,es,selected,onOpen,onChanged}:{token:string;rows:Row[]|null;mode:'ready'|'sent';es:boolean;selected:string;onOpen:(id:string)=>void;onChanged:()=>void}){
  const [checked,setChecked]=useState<Set<string>>(new Set()),[confirmation,setConfirmation]=useState<readonly Row[]|null>(null);
  const [results,setResults]=useState<{company:string;message:string}[]>([]),[busy,setBusy]=useState(false);
  const running=useRef(false);
  const tr=(en:string,sp:string)=>es?sp:en;
  const eligible=(rows||[]).filter(r=>r.status==='ready'&&!!r.email);
  const chosen=eligible.filter(r=>checked.has(r.proposal_id));
  const all=eligible.length>0&&chosen.length===eligible.length;
  const toggle=(id:string)=>setChecked(old=>{const next=new Set(old);if(next.has(id))next.delete(id);else next.add(id);return next;});
  const confirm=()=>{setResults([]);setConfirmation(chosen.map(r=>({...r})));};
  const send=async()=>{
    if(!confirmation?.length||running.current)return;
    running.current=true;setBusy(true);setResults([]);
    const done:{company:string;message:string}[]=[];
    try{
      for(const [index,row] of confirmation.entries()){
        try{
          const r=await marketingRequest<{send:{proposal_id:string;revision:number;status:string}}>(token,`proposals/${row.proposal_id}/send`,{signal:new AbortController().signal,body:{revision:row.revision,confirm_email:row.email}});
          if(r.send?.proposal_id!==row.proposal_id||r.send.revision!==row.revision||r.send.status!=='sent')throw Error('Send not confirmed');
          done.push({company:row.company||row.domain,message:tr('Sent','Enviada')});
        }catch(e){
          done.push({company:row.company||row.domain,message:sendError(e,es)});
          if(!canContinueAfterSendError(e)){
            for(const remaining of confirmation.slice(index+1))done.push({company:remaining.company||remaining.domain,message:tr('Not attempted','No intentada')});
            setResults([...done]);break;
          }
        }
        setResults([...done]);
      }
    }finally{setConfirmation(null);setBusy(false);running.current=false;setChecked(new Set());onChanged();}
  };
  const list=(rows||[]).filter(mode==='ready'?isReady:isSent);
  const label=(r:Row)=>r.status==='sent'?(es?'Enviada ':'Sent ')+(r.sent_at?new Date(r.sent_at).toLocaleDateString(es?'es-ES':'en-GB'):'')
    :r.status==='sending'||r.status==='failed'?tr('Delivery unconfirmed','Entrega sin confirmar'):r.status==='ready'?(es?'Lista para enviar':'Ready to send'):r.status==='failed'?(es?'Envío fallido':'Send failed'):(es?'Buscando email':'Finding email');
  return <section className="overflow-hidden bg-[var(--gl-paper)]">
    <div className="border-b border-[var(--gl-hairline)] p-4 text-sm font-semibold">{mode==='ready'?(es?'Listas para enviar':'Ready to send'):(es?'Enviadas':'Sent')} · {rows?list.length:'…'}</div>
    {mode==='ready'&&<div className="space-y-2 border-b border-[var(--gl-hairline)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={all} disabled={!eligible.length||busy||!!confirmation} onChange={()=>setChecked(all?new Set():new Set(eligible.map(r=>r.proposal_id)))}/>{tr('Select all ready emails','Seleccionar todos los correos listos')}</label>
        <span className="text-sm">{chosen.length} {tr('selected','seleccionadas')}</span>
        <button type="button" className="min-h-11 rounded-lg px-3 text-sm font-semibold" style={{background:'var(--gl-green)',color:'#fff'}} disabled={!chosen.length||busy||!!confirmation} onClick={confirm}>{tr('Send selected','Enviar seleccionadas')}</button>
      </div>
      {confirmation&&<div role="dialog" aria-label={tr('Confirm bulk sending','Confirmar envío en bloque')} className="rounded-lg border border-[var(--gl-hairline)] p-3 text-sm">
        <p className="font-semibold">{tr(`Confirm sending ${confirmation.length} emails with their PDFs.`,`Confirma el envío de ${confirmation.length} correos con sus PDF.`)}</p>
        <ul className="max-h-64 space-y-2 overflow-auto py-2">{confirmation.map(r=><li key={r.proposal_id}><strong>{r.company||r.domain}</strong> · {r.recipient_name||r.contact_name} &lt;{r.email}&gt;<br/>{r.email_subject} · v{r.revision}</li>)}</ul>
        <div className="flex gap-2"><button type="button" className="min-h-11 rounded-lg px-3 font-semibold" style={{background:'var(--gl-green)',color:'#fff'}} disabled={busy} onClick={()=>void send()}>{busy?tr('Sending…','Enviando…'):tr(`Confirm send ${confirmation.length}`,`Confirmar envío de ${confirmation.length}`)}</button>
          <button type="button" className="min-h-11 rounded-lg border px-3" disabled={busy} onClick={()=>setConfirmation(null)}>{tr('Cancel','Cancelar')}</button></div>
      </div>}
      {results.length>0&&<ul role="status" className="text-sm">{results.map((r,i)=><li key={i}>{r.company}: {r.message}</li>)}</ul>}
    </div>}
    <div className="max-h-[65dvh] divide-y divide-[var(--gl-hairline)] overflow-y-auto">
      {rows&&!list.length&&<p className="p-4 text-sm text-[var(--gl-ink-muted)]">{mode==='ready'?(es?'Nada aprobado todavía. Abre un borrador y pulsa «Aprobar para enviar».':'Nothing approved yet.'):(es?'Aún no se ha enviado ninguna propuesta.':'No proposals sent yet.')}</p>}
      {list.map(r=><div key={r.proposal_id} className="flex items-start">
      {mode==='ready'&&<label className="flex min-h-11 min-w-11 items-center justify-center"><input type="checkbox" className="h-4 w-4" aria-label={tr('Select ','Seleccionar ')+(r.company||r.domain)} checked={checked.has(r.proposal_id)} disabled={busy||!!confirmation||r.status!=='ready'||!r.email} onChange={()=>toggle(r.proposal_id)}/></label>}
      <button type="button"  onClick={()=>onOpen(r.proposal_id)} style={{border:0,borderRadius:0}}
        className={'block w-full px-4 py-3 text-left hover:bg-[var(--gl-card-cream)] '+(selected===r.proposal_id?'bg-[var(--gl-card-cream)]':'bg-transparent')}>
        <span className="flex items-start justify-between gap-2"><strong className="text-sm">{r.company||r.domain}</strong><span className="rounded-full border border-[var(--gl-hairline)] px-2 py-0.5 text-[11px] font-bold">{label(r)}</span></span>
        {r.email_subject&&<span className="mt-1 block line-clamp-2 text-sm">{r.email_subject}</span>}
        <span className="mt-1 block break-all text-xs text-[var(--gl-ink-muted)]">{[r.recipient_name||r.contact_name,r.email].filter(Boolean).join(' · ')}</span>
      </button></div>)}
    </div></section>;
}
