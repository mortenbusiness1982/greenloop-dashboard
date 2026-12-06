'use client';
// "Listos para enviar" and "Enviados" for the owner's proposals, from the send records (approve → email → send).
import {useEffect,useState} from 'react';
import {marketingRequest} from '@/lib/marketingApi';

type Row={proposal_id:string;revision:number;domain:string;company:string|null;contact_name:string|null;recipient_name:string|null;email:string|null;email_subject:string|null;status:string;sent_at:string|null;error:string|null};
export const useSends=(token:string,refresh:number)=>{const [rows,setRows]=useState<Row[]|null>(null);
  useEffect(()=>{const c=new AbortController();marketingRequest<{sends:Row[]}>(token,'sends',{signal:c.signal}).then(r=>setRows(Array.isArray(r.sends)?r.sends:[])).catch(()=>{if(!c.signal.aborted)setRows([]);});return ()=>c.abort();},[token,refresh]);
  return rows;};
export const isReady=(r:Row)=>r.status==='awaiting_recipient'||r.status==='ready'||r.status==='failed';
export const isSent=(r:Row)=>r.status==='sent'||r.status==='sending';
export default function MarketingSendsList({rows,mode,es,selected,onOpen}:{rows:Row[]|null;mode:'ready'|'sent';es:boolean;selected:string;onOpen:(id:string)=>void}){
  const list=(rows||[]).filter(mode==='ready'?isReady:isSent);
  const label=(r:Row)=>r.status==='sent'||r.status==='sending'?(es?'Enviada ':'Sent ')+(r.sent_at?new Date(r.sent_at).toLocaleDateString(es?'es-ES':'en-GB'):'')
    :r.status==='ready'?(es?'Lista para enviar':'Ready to send'):r.status==='failed'?(es?'Envío fallido':'Send failed'):(es?'Buscando email':'Finding email');
  return <section className="overflow-hidden bg-[var(--gl-paper)]">
    <div className="border-b border-[var(--gl-hairline)] p-4 text-sm font-semibold">{mode==='ready'?(es?'Listas para enviar':'Ready to send'):(es?'Enviadas':'Sent')} · {rows?list.length:'…'}</div>
    <div className="max-h-[65dvh] divide-y divide-[var(--gl-hairline)] overflow-y-auto">
      {rows&&!list.length&&<p className="p-4 text-sm text-[var(--gl-ink-muted)]">{mode==='ready'?(es?'Nada aprobado todavía. Abre un borrador y pulsa «Aprobar para enviar».':'Nothing approved yet.'):(es?'Aún no se ha enviado ninguna propuesta.':'No proposals sent yet.')}</p>}
      {list.map(r=><button key={r.proposal_id} type="button" onClick={()=>onOpen(r.proposal_id)} style={{border:0,borderRadius:0}}
        className={'block w-full px-4 py-3 text-left hover:bg-[var(--gl-card-cream)] '+(selected===r.proposal_id?'bg-[var(--gl-card-cream)]':'bg-transparent')}>
        <span className="flex items-start justify-between gap-2"><strong className="text-sm">{r.company||r.domain}</strong><span className="rounded-full border border-[var(--gl-hairline)] px-2 py-0.5 text-[11px] font-bold">{label(r)}</span></span>
        {r.email_subject&&<span className="mt-1 block line-clamp-2 text-sm">{r.email_subject}</span>}
        <span className="mt-1 block break-all text-xs text-[var(--gl-ink-muted)]">{[r.recipient_name||r.contact_name,r.email].filter(Boolean).join(' · ')}</span>
      </button>)}
    </div></section>;
}
