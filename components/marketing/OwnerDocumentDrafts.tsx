'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowLeft,RefreshCw,Search} from 'lucide-react';
import {marketingPdf,marketingRequest} from '@/lib/marketingApi';
import {draftId,MAX_PACKET,receiptValid,rowValid,verifyEmail,verifyPacket,verifyPdf,type DocumentDraft,type DraftRow,type Packet,type Receipt} from '@/lib/marketingOwnerDraft';
import OwnerDraftPdf from './OwnerDraftPdf';
import styles from './MarketingWorkspace.module.css';

type Preview={doc:Pick<Packet,'draft_id'|'title'|'company'|'email_text'|'email_sha256'|'pdf_sha256'>;bytes:ArrayBuffer;packet?:Packet};
async function read(token:string,id:string,signal:AbortSignal,expected?:Packet):Promise<Preview> {
  const path='owner-drafts/'+id;
  const doc=await marketingRequest<DocumentDraft>(token,path,{signal});
  if(!receiptValid(doc,id)||!rowValid(doc)|| (expected && (['title','company','email_text','email_sha256','pdf_sha256'] as const).some(k=>doc[k]!==expected[k])))
    throw Error('Stored document does not match.');
  await verifyEmail(doc.email_text,doc.email_sha256);
  const bytes=await marketingPdf(token,path+'/pdf',signal);
  await verifyPdf(bytes,doc.pdf_sha256);
  return {doc,bytes};
}
function link(id?:string) {
  const url=new URL(window.location.href);
  url.searchParams.delete('proposal');url.searchParams.delete('revision');
  if(id)url.searchParams.set('ownerDraft',id);else url.searchParams.delete('ownerDraft');
  window.history.replaceState(null,'',url);
}
export default function OwnerDocumentDrafts({token,attempted,initialId=''}:{token:string;attempted:Set<string>;initialId?:string}) {
  const [rows,setRows]=useState<DraftRow[]>([]),[query,setQuery]=useState(''),[refresh,setRefresh]=useState(0),[listStatus,setListStatus]=useState('Loading drafts...');
  const [preview,setPreview]=useState<Preview|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[ready,setReady]=useState(false);
  const active=useRef<AbortController|null>(null), locked=useRef(false);
  const [uncertain,setUncertain]=useState<Packet|null>(null);
  const [detailOpen,setDetailOpen]=useState(!!initialId), lastRow=useRef<HTMLButtonElement|null>(null);
  const file=useRef<HTMLInputElement>(null), heading=useRef<HTMLHeadingElement>(null);
  const rendered=useCallback(()=>setReady(true),[]);
  const reset=useCallback(()=>{
    active.current?.abort();const next=new AbortController();active.current=next;
    setPreview(null);setReady(false);setMessage('');setUncertain(null);return next;
  },[]);
  const select=useCallback(async(id:string,expected?:Packet)=>{
    if(locked.current||!draftId.test(id))return;
    const c=reset();setDetailOpen(true);link(id);setMessage('Checking stored draft...');
    try {const v=await read(token,id,c.signal,expected);c.signal.throwIfAborted();setPreview(v);setMessage('Stored draft verified.');}
    catch {if(!c.signal.aborted){setMessage('Stored draft could not be verified.');setUncertain(expected||null);}}
  },[reset,token]);
  useEffect(()=>{if(initialId)void select(initialId);return ()=>active.current?.abort();},[initialId,select]);
  useEffect(()=>{
    const c=new AbortController();setListStatus('Loading drafts...');
    marketingRequest<{items:DraftRow[]}>(token,'owner-drafts',{signal:c.signal}).then(v=>{
      if(!Array.isArray(v.items)||!v.items.every(rowValid))throw Error();
      if(!c.signal.aborted){setRows(v.items);setListStatus('');}
    }).catch(()=>{if(!c.signal.aborted){setRows([]);setListStatus('Draft list unavailable.');}});
    return ()=>c.abort();
  },[refresh,token]);
  useEffect(()=>{if(preview)heading.current?.focus({preventScroll:false});},[preview]);
  async function stage(f?:File) {
    if(locked.current||!f)return;
    const c=reset();lastRow.current=null;setDetailOpen(true);link();
    try {
      if(!/\.json$/i.test(f.name)||f.size>MAX_PACKET)throw Error('Select a JSON packet up to 3 MiB.');
      const raw=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());
      let value;try{value=JSON.parse(raw);}catch{throw Error('Invalid JSON packet.');}
      const {packet,bytes}=await verifyPacket(value);c.signal.throwIfAborted();
      if(attempted.has(packet.draft_id)){await select(packet.draft_id,packet);return;}
      setPreview({doc:packet,packet,bytes});setMessage('Local preview. Nothing uploaded.');
    } catch(e){if(!c.signal.aborted)setMessage(e instanceof Error?e.message:'Packet could not be verified.');}
  }
  async function confirm(event:React.MouseEvent<HTMLButtonElement>) {
    const p=preview?.packet,c=active.current;
    if(!p||!c||c.signal.aborted||locked.current||!ready||attempted.has(p.draft_id)||!event.nativeEvent.isTrusted||!navigator.userActivation.isActive)return;
    locked.current=true;attempted.add(p.draft_id);setBusy(true);setMessage('Saving private draft...');
    try {
      const receipt=await marketingRequest<Receipt>(token,'owner-drafts',{body:p,signal:c.signal});
      if(!receiptValid(receipt,p.draft_id)||receipt.email_sha256!==p.email_sha256||receipt.pdf_sha256!==p.pdf_sha256)throw Error();
      const saved=await read(token,p.draft_id,c.signal,p);c.signal.throwIfAborted();
      setPreview(saved);setRefresh(n=>n+1);link(p.draft_id);setMessage('Stored draft verified.');
    } catch {if(!c.signal.aborted){setPreview(null);setUncertain(p);link(p.draft_id);setMessage('Upload not verified. Check the stored draft before taking any other action.');}}
    finally {locked.current=false;if(!c.signal.aborted)setBusy(false);}
  }
  const filtered=rows.filter(r=>(r.company+' '+r.title).toLowerCase().includes(query.trim().toLowerCase()));
  function back(){
    reset();setDetailOpen(false);link();requestAnimationFrame(()=>(lastRow.current||file.current)?.focus());
  }
  return <section aria-label="Private document drafts"><div hidden={detailOpen}><div className={styles.toolbar}>
    <label>Find a draft<span><Search size={16} aria-hidden="true"/> <input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Company or title"/></span></label>
    <button aria-label="Refresh drafts" title="Refresh drafts" onClick={()=>setRefresh(n=>n+1)}><RefreshCw size={16}/></button>
    <label>Choose draft packet<input type="file" ref={file} accept=".json,application/json" disabled={busy} onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';void stage(f);}}/></label>
  </div><section className={styles.list}><h2>Drafts · {filtered.length}</h2>
    {listStatus?<p role="status">{listStatus}</p>:!filtered.length&&<p>No matching drafts.</p>}
    {filtered.map(r=><button type="button" key={r.draft_id} disabled={busy} onClick={e=>{lastRow.current=e.currentTarget;void select(r.draft_id);}}>
      <strong>{r.company}</strong><span>{r.title}</span><small>{r.created_at.slice(0,10)} · Drafted</small></button>)}</section></div>
    <article hidden={!detailOpen} className={styles.detail} aria-label="Private document preview">
      {!preview?.packet&&<button type="button" disabled={busy} onClick={back}><ArrowLeft size={16}/> Back to drafts</button>}
      {message&&<p role="status">{message}</p>}
      {uncertain&&<button onClick={()=>void select(uncertain.draft_id,uncertain)}>Check stored draft</button>}
      {!preview&&!message&&<p>Select a draft or choose a packet.</p>}
      {preview&&<><span className={styles.badge}>Private draft · no send</span><h2 ref={heading} tabIndex={-1}>{preview.doc.company}</h2><h3>{preview.doc.title}</h3>
        <section><h3>Plain email</h3><pre className={styles.email}>{preview.doc.email_text}</pre>
        <p>Email SHA-256: <code>{preview.doc.email_sha256}</code></p><p>PDF SHA-256: <code>{preview.doc.pdf_sha256}</code></p></section>
        <OwnerDraftPdf key={preview.doc.draft_id+':'+(preview.packet?'local':'stored')} bytes={preview.bytes} onReady={rendered}/>
        {preview.packet&&<div className={styles.toolbar}><button disabled={busy} onClick={back}>Cancel</button>
          <button type="button" disabled={!ready||busy} onClick={confirm}>Confirm private draft upload</button></div>}
      </>}
    </article></section>;
}
