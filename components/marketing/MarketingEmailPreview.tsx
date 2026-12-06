'use client';
// The email exactly as the recipient sees it (HTML with the signature beside Bella), in a sandboxed frame,
// plus the owner's test send to his own address. The frame runs no code and loads only GreenLoop's own image.
import {useEffect,useRef,useState} from 'react';
import {Send} from 'lucide-react';
import {marketingRequest} from '@/lib/marketingApi';
import {buildIsolatedEmailPreview} from '@/lib/emailPreview';

export default function MarketingEmailPreview({token,proposalId,revision,es}:{token:string;proposalId:string;revision:number;es:boolean}){
  const [preview,setPreview]=useState<{subject:string;html:string}|null>(null),[error,setError]=useState('');
  const [width,setWidth]=useState<'desktop'|'mobile'>('desktop');
  useEffect(()=>{const c=new AbortController();
    marketingRequest<{subject:string;html:string}>(token,`proposals/${proposalId}/revisions/${revision}/email-preview`,{signal:c.signal})
      .then(v=>{if(!c.signal.aborted)setPreview(v);}).catch(e=>{if(!c.signal.aborted)setError(e instanceof Error?e.message:'Preview unavailable');});
    return ()=>c.abort();},[token,proposalId,revision]);
  return <section aria-label={es?'Vista previa con firma':'Preview with signature'}>
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3>{es?'Vista previa con firma':'Preview with signature'}</h3>
      <div className="flex gap-1 text-xs">{(['desktop','mobile'] as const).map(w=><button key={w} type="button" aria-pressed={width===w} onClick={()=>setWidth(w)}
        className={'min-h-9 rounded-md border px-3 '+(width===w?'border-[var(--gl-green)] text-[var(--gl-green-deep)]':'border-[var(--gl-hairline)]')}>{w==='desktop'?(es?'Ordenador':'Desktop'):(es?'Móvil':'Mobile')}</button>)}</div></div>
    {error&&<p role="alert">{error}</p>}
    {preview&&<div className="overflow-hidden rounded-lg border border-[var(--gl-hairline)] bg-white">
      <div className="border-b border-[var(--gl-hairline)] px-4 py-2 text-sm"><strong>{es?'Asunto':'Subject'}:</strong> {preview.subject}</div>
      <iframe title={es?'Vista previa del correo':'Email preview'} sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer"
        srcDoc={buildIsolatedEmailPreview(preview.html)} style={{width:width==='mobile'?375:'100%',maxWidth:'100%',height:620,border:0,display:'block',margin:'0 auto'}}/>
    </div>}
  </section>;
}

export function TestSendButton({token,proposalId,revision,es}:{token:string;proposalId:string;revision:number;es:boolean}){
  const [state,setState]=useState<'idle'|'busy'|'sent'|'error'>('idle'),[msg,setMsg]=useState('');
  const active=useRef<AbortController|null>(null);useEffect(()=>()=>active.current?.abort(),[]);
  return <span className="inline-flex flex-col">
    <button type="button" disabled={state==='busy'} onClick={async()=>{
      const c=new AbortController();active.current=c;setState('busy');setMsg('');
      try{await marketingRequest(token,`proposals/${proposalId}/test-send`,{signal:c.signal,body:{revision}});
        if(!c.signal.aborted){setState('sent');setMsg(es?'Prueba enviada a mortenbusiness@gmail.com':'Test sent to mortenbusiness@gmail.com');}}
      catch(e){if(!c.signal.aborted){setState('error');setMsg(e instanceof Error?e.message:'Test send failed');}}
    }} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--gl-hairline)] bg-white px-4 text-sm font-bold text-[var(--gl-ink)] disabled:opacity-50">
      <Send size={16} aria-hidden="true"/>{state==='busy'?(es?'Enviando prueba…':'Sending test…'):(es?'Enviar prueba':'Send test')}</button>
    {msg&&<small role="status" className={state==='error'?'text-red-700':'text-[var(--gl-green-deep)]'}>{msg}</small>}
  </span>;
}
