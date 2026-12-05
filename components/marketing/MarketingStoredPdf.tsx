'use client';
import { useEffect,useRef,useState } from 'react';
import { marketingPdf } from '@/lib/marketingApi';
import { verifyLocalMarketingPdf } from '@/lib/marketingPdf';
import OwnerDraftPdf from './OwnerDraftPdf';
const previewOnly=()=>{};
export default function MarketingStoredPdf({token,proposalId,revision,sha256,size,es,autoLoad=false}:{token:string;proposalId:string;revision:number;sha256:string;size:number;es:boolean;autoLoad?:boolean}) {
  const [data,setData]=useState<ArrayBuffer|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  // With autoLoad the PDF opens with the proposal, through the same verified load as the button.
  const button=useRef<HTMLButtonElement|null>(null);
  useEffect(()=>{if(autoLoad)button.current?.click();},[autoLoad]);
  return <section><h3>{es?'PDF guardado de la propuesta':'Stored proposal PDF'}</h3><p>{es?'Revisión':'Revision'} {revision} · {size.toLocaleString()} bytes</p><code>{sha256}</code>
    <p><button ref={autoLoad?button:undefined} disabled={busy} onClick={async()=>{
      controller.current?.abort();const next=new AbortController();controller.current=next;setBusy(true);setMessage('');
      setData(null);
      try {
        const bytes=await marketingPdf(token,`proposals/${proposalId}/revisions/${revision}/pdf`,next.signal);
        if(bytes.byteLength !== size || bytes.byteLength>2*1024*1024) throw Error('Stored PDF size mismatch');
        await verifyLocalMarketingPdf(bytes,sha256); if(next.signal.aborted)return;
        setData(bytes);setMessage(es?'El SHA-256 del PDF coincide con esta revisión.':'Stored PDF matches this immutable revision’s SHA-256.');
      } catch(error) {if(!next.signal.aborted)setMessage(error instanceof Error?error.message:'Unable to load PDF');}finally{if(!next.signal.aborted)setBusy(false);}
    }}>{busy?(es?'Verificando el PDF…':'Verifying stored PDF…'):(es?'Cargar y verificar el PDF guardado':'Load and verify stored PDF')}</button></p>
    {message && <p role="status">{message}</p>}
    {data && <OwnerDraftPdf bytes={data} onReady={previewOnly} disabled={false}/>}
  </section>;
}
