'use client';
import {useEffect,useRef,useState} from 'react';
import {Check} from 'lucide-react';
import {marketingRequest} from '@/lib/marketingApi';
import {batchList,confirmedScope,type BatchRow} from '@/lib/marketingBatch';
import {primary} from './draftPresentation';

function BatchRequest({row,token,es}:{row:BatchRow;token:string;es:boolean}){
  const [status,setStatus]=useState<'pending'|'confirmed'|'saving'|'uncertain'>(row.status);
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  async function confirm(){
    if(active.current||status!=='pending')return;
    const tx=new AbortController();active.current=tx;setStatus('saving');
    try{
      const result=await marketingRequest<unknown>(token,'batch-requests/'+row.turn_id+'/confirm',{
        signal:tx.signal,body:{scope_sha256:row.scope_sha256}});
      if(!confirmedScope(row,result))throw Error('Unexpected batch receipt');
      if(!tx.signal.aborted)setStatus('confirmed');
    }catch{if(!tx.signal.aborted)setStatus('uncertain');}
  }
  const stateText={
    pending:es?'Pendiente':'Pending',confirmed:es?'Confirmado':'Confirmed',saving:es?'Confirmando…':'Confirming…',
    uncertain:es?'Confirmación sin verificar. Actualiza la lista antes de continuar.':'Confirmation unverified. Refresh the list before continuing.'
  };
  return <li data-batch-turn={row.turn_id} className="space-y-2 border-t border-[var(--gl-hairline)] py-3">
    <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="break-all font-semibold">{row.campaign}</h3>
      <span data-batch-status={status} role="status">{stateText[status]}</span></div>
    <dl className="space-y-1"><div><dt className="inline font-medium">{es?'Dominios':'Domains'}: </dt>
      <dd className="inline break-all">{row.domains.join(', ')}</dd></div>
      <div><dt className="inline font-medium">{es?'Máximo de borradores':'Maximum drafts'}: </dt><dd className="inline">{row.max_drafts}</dd></div></dl>
    <details className="text-xs text-[var(--gl-ink-muted)]"><summary>{es?'Identificación del lote':'Batch identifiers'}</summary>
      <dl className="space-y-1 py-2">{[['Turn ID',row.turn_id],['Pool SHA-256',row.pool_sha256],['Scope SHA-256',row.scope_sha256]].map(([label,value])=>
        <div key={label}><dt>{label}</dt><dd><code className="break-all">{value}</code></dd></div>)}</dl></details>
    {status==='pending'&&<button type="button" className={primary} onClick={confirm}><Check size={16} aria-hidden="true"/>{es?'Confirmar lote':'Confirm batch'}</button>}
  </li>;
}
export default function MarketingBatchRequests({token,es}:{token:string;es:boolean}){
  const [rows,setRows]=useState<BatchRow[]|null>(null),[failed,setFailed]=useState(false);
  useEffect(()=>{
    const tx=new AbortController();
    marketingRequest<unknown>(token,'batch-requests',{signal:tx.signal}).then(value=>{
      if(!batchList(value))throw Error('Unexpected batch list');
      if(!tx.signal.aborted)setRows(value.items);
    }).catch(()=>{if(!tx.signal.aborted)setFailed(true);});
    return ()=>tx.abort();
  },[token]);
  return <section aria-labelledby="marketing-batches" className="min-w-0 space-y-2 text-sm">
    <h2 id="marketing-batches" className="font-semibold">{es?'Solicitudes de lote':'Batch requests'}</h2>
    {failed?<p role="alert">{es?'No se pudo verificar la lista de lotes.':'Could not verify the batch list.'}</p>:
      !rows?<p role="status">{es?'Cargando…':'Loading…'}</p>:!rows.length?<p>{es?'No hay solicitudes.':'No batch requests.'}</p>:<>
        <p>{es?'Confirmar encarga la preparación de borradores para estos dominios. No aprueba ni envía mensajes.':
          'Confirming orders draft preparation for the listed domains. It does not approve or send messages.'}</p>
        <ul>{rows.map(row=><BatchRequest key={row.turn_id} row={row} token={token} es={es}/>)}</ul></>}
  </section>;
}
