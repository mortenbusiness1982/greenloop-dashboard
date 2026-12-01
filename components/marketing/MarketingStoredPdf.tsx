'use client';
import { useEffect,useRef,useState } from 'react';
import { marketingPdf } from '@/lib/marketingApi';
import { verifyLocalMarketingPdf } from '@/lib/marketingPdf';
export default function MarketingStoredPdf({token,proposalId,revision,sha256,size}:{token:string;proposalId:string;revision:number;sha256:string;size:number}) {
  const [url,setUrl]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const controller=useRef<AbortController|null>(null),activeUrl=useRef('');
  useEffect(()=>()=>{controller.current?.abort();if(activeUrl.current)URL.revokeObjectURL(activeUrl.current);},[]);
  return <section><h3>Stored proposal PDF</h3><p>Revision {revision} · {size.toLocaleString()} bytes</p><code>{sha256}</code>
    <p><button disabled={busy} onClick={async()=>{
      controller.current?.abort();const next=new AbortController();controller.current=next;setBusy(true);setMessage('');
      if(activeUrl.current) URL.revokeObjectURL(activeUrl.current);activeUrl.current='';setUrl('');
      try {
        const bytes=await marketingPdf(token,`proposals/${proposalId}/revisions/${revision}/pdf`,next.signal);
        if(bytes.byteLength !== size || bytes.byteLength>2*1024*1024) throw Error('Stored PDF size mismatch');
        await verifyLocalMarketingPdf(bytes,sha256); if(next.signal.aborted)return;
        const blob=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));activeUrl.current=blob;setUrl(blob);setMessage('Stored PDF matches this immutable revision’s SHA-256.');
      } catch(error) {if(!next.signal.aborted)setMessage(error instanceof Error?error.message:'Unable to load PDF');}finally{if(!next.signal.aborted)setBusy(false);}
    }}>{busy?'Verifying stored PDF…':'Load and verify stored PDF'}</button></p>
    {message && <p role="status">{message}</p>}
    {url && <a href={url} target="_blank" rel="noopener noreferrer">Open verified stored PDF</a>}
  </section>;
}
