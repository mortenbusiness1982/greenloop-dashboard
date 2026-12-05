'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowLeft,Plus,RefreshCw} from 'lucide-react';
import {WorkspaceHeader} from '@/components/crm/WorkspaceHeader';
import {useDashboardLanguage} from '@/components/crm/DashboardLanguage';
import {primary,iconButton,badge,control,tab,draftMessage} from './draftPresentation';
import {marketingPdf,marketingRequest} from '@/lib/marketingApi';
import {draftId,MAX_PACKET,receiptValid,rowValid,verifyEmail,verifyPacket,verifyPdf,type DocumentDraft,type DraftRow,type Packet,type Receipt} from '@/lib/marketingOwnerDraft';
import OwnerDraftPdf from './OwnerDraftPdf';
import EmailText from './EmailText';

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
export default function OwnerDocumentDrafts({token,attempted,initialId='',onProposals,canUpload}:{canUpload:boolean;token:string;attempted:Set<string>;initialId?:string;onProposals:()=>void}) {
  const {language}=useDashboardLanguage(),es=language==='es',tr=(en:string,sp:string)=>es?sp:en;
  const [company,setCompany]=useState(''),[day,setDay]=useState(''),[pane,setPane]=useState<'preview'|'details'>('preview');
  const [rows,setRows]=useState<DraftRow[]>([]),[query,setQuery]=useState(''),[refresh,setRefresh]=useState(0),[listStatus,setListStatus]=useState('Loading drafts...');
  const [preview,setPreview]=useState<Preview|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[ready,setReady]=useState(false);
  const active=useRef<AbortController|null>(null), locked=useRef(false);
  const [uncertain,setUncertain]=useState<Packet|null>(null);
  const [detailOpen,setDetailOpen]=useState(!!initialId), lastRow=useRef(''), listScroll=useRef(0);
  const file=useRef<HTMLInputElement>(null), heading=useRef<HTMLHeadingElement>(null);
  const reset=useCallback(()=>{
    active.current?.abort();const next=new AbortController();active.current=next;
    setPreview(null);setPane('preview');setReady(false);setMessage('');setUncertain(null);return next;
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
  useEffect(()=>{if(preview){heading.current?.focus({preventScroll:true});window.scrollTo({top:0});}},[preview]);
  async function stage(f?:File) {
    if(!canUpload||locked.current||!f)return;
    const c=reset();lastRow.current='';listScroll.current=window.scrollY;setDetailOpen(true);link();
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
    if(!canUpload||!p||!c||c.signal.aborted||locked.current||!ready||attempted.has(p.draft_id)||!event.nativeEvent.isTrusted||!navigator.userActivation.isActive)return;
    locked.current=true;attempted.add(p.draft_id);setBusy(true);setMessage('Saving private draft...');
    try {
      const receipt=await marketingRequest<Receipt>(token,'owner-drafts',{body:p,signal:c.signal});
      if(!receiptValid(receipt,p.draft_id)||receipt.email_sha256!==p.email_sha256||receipt.pdf_sha256!==p.pdf_sha256)throw Error();
      const saved=await read(token,p.draft_id,c.signal,p);c.signal.throwIfAborted();
      setPreview(saved);setRefresh(n=>n+1);link(p.draft_id);setMessage('Stored draft verified.');
    } catch {if(!c.signal.aborted){setPreview(null);setUncertain(p);link(p.draft_id);setMessage('Upload not verified. Check the stored draft before taking any other action.');}}
    finally {locked.current=false;if(!c.signal.aborted)setBusy(false);}
  }
  const filtered=rows.filter(r=>(!company||r.company===company)&&(!day||r.created_at.slice(0,10)===day)&&(r.company+' '+r.title).toLowerCase().includes(query.trim().toLowerCase()));
  const companies=Array.from(new Set(rows.map(r=>r.company))).sort();
  const days=Array.from(new Set(rows.map(r=>r.created_at.slice(0,10)))).sort().reverse();
  const uploadButton=useRef<HTMLButtonElement>(null);
  function back(){
    reset();setDetailOpen(false);link();requestAnimationFrame(()=>{
      window.scrollTo({top:listScroll.current});
      (document.getElementById('private-draft-'+lastRow.current)||uploadButton.current)?.focus({preventScroll:true});
    });
  }
  return <section className="w-full min-w-0 space-y-4" aria-label={tr('Private document drafts','Borradores privados')}>
    <WorkspaceHeader className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold text-[var(--gl-ink)]">{tr('Marketing drafts','Borradores de marketing')}</h1>
      {!detailOpen&&<div className="flex flex-wrap gap-2">
        {canUpload&&<button type="button" ref={uploadButton} className={primary} onClick={()=>file.current?.click()}><Plus size={16}/>{tr('Upload draft','Subir borrador')}</button>}
        <button className={iconButton} aria-label={tr('Refresh drafts','Actualizar borradores')} title={tr('Refresh drafts','Actualizar borradores')} disabled={listStatus==='Loading drafts...'} onClick={()=>setRefresh(n=>n+1)}><RefreshCw size={16}/></button>
      </div>}
    </WorkspaceHeader>
    {canUpload&&<input hidden type="file" ref={file} aria-label={tr('Choose draft packet','Seleccionar archivo de borrador')} accept=".json,application/json" disabled={busy||detailOpen} onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';void stage(f);}}/>}
    {!detailOpen&&<>
      <nav aria-label={tr('Marketing views','Vistas de marketing')} className="flex overflow-x-auto border-b border-[var(--gl-hairline)]">
        <span aria-current="page" className={tab(true)}>{tr('Private drafts','Borradores privados')}</span>
        <button type="button" className={tab(false)} onClick={onProposals}>{tr('Marketing proposals','Propuestas de marketing')}</button>
      </nav>
      <div className="space-y-3">
        <div className="flex border-b border-[var(--gl-hairline)]" aria-label={tr('Marketing queue','Cola de marketing')}><span className={tab(true)}>{tr('Drafts','Borradores')} <span className="opacity-70">{listStatus?'…':rows.length}</span></span></div>
        <section className="grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0" aria-label={tr('Draft filters','Filtros de borradores')}>
          <input className={control} aria-label={tr('Find a draft','Buscar borrador')} type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder={tr('Search company or title','Buscar empresa o título')}/>
          <select className={control} aria-label={tr('Company','Empresa')} value={company} onChange={e=>setCompany(e.target.value)}><option value="">{tr('All companies','Todas las empresas')}</option>{companies.map(s=><option key={s}>{s}</option>)}</select>
          <select className={control} aria-label={tr('Creation date','Fecha de creación')} value={day} onChange={e=>setDay(e.target.value)}><option value="">{tr('All creation dates','Todas las fechas de creación')}</option>{days.map(s=><option key={s}>{s}</option>)}</select>
        </section>
      </div>
      <section className="overflow-hidden bg-[var(--gl-paper)]"><div className="border-b border-[var(--gl-hairline)] p-4"><h2 className="text-sm font-semibold text-[var(--gl-ink)]">{tr('Drafts','Borradores')} · {listStatus?'…':filtered.length}</h2></div>
        <div role="region" aria-label={tr('Draft list','Lista de borradores')} className="max-h-[65dvh] divide-y divide-[var(--gl-hairline)] overflow-y-auto">
          {listStatus?<p className="p-5 text-sm" role="status">{draftMessage(listStatus,es)}</p>:!filtered.length&&<p className="p-5 text-sm">{tr('No matching drafts.','No hay borradores coincidentes.')}</p>}
          {filtered.map(r=><button type="button" key={r.draft_id} id={'private-draft-'+r.draft_id} className={`relative block w-full px-3 py-3 text-left transition ${lastRow.current===r.draft_id?'bg-[var(--gl-green-soft)]':'hover:bg-[var(--gl-card-cream)]'}`} disabled={busy} onClick={()=>{lastRow.current=r.draft_id;listScroll.current=window.scrollY;void select(r.draft_id);}}>
            <span className="flex items-start justify-between gap-3"><span className="min-w-0 break-words text-sm font-semibold text-[var(--gl-ink)]">{r.company}<span className="mt-1 line-clamp-2">{r.title}</span></span><span className={badge}>{tr('Drafted','Borrador')}</span></span>
            <span className="mt-2 block text-xs text-[var(--gl-ink-muted)]">{tr('Created','Creado')}: {r.created_at.slice(0,10)}</span></button>)}
        </div></section>
    </>}
    <article hidden={!detailOpen} className="min-w-0 space-y-4" aria-label={tr('Private document preview','Vista del documento privado')}>
      {!preview?.packet&&<button className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-[var(--gl-ink-soft)]" type="button" disabled={busy} onClick={back}><ArrowLeft size={16}/> {tr('Back to drafts','Volver a borradores')}</button>}
      {message&&<p className="rounded-lg bg-[var(--gl-paper)] px-4 py-3 text-sm font-semibold" role="status">{draftMessage(message,es)}</p>}
      {uncertain&&<button className={primary} onClick={()=>void select(uncertain.draft_id,uncertain)}>{tr('Check stored draft','Comprobar borrador guardado')}</button>}
      {preview&&<><div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between"><div className="min-w-0 break-words"><h2 className="text-xl font-bold text-[var(--gl-ink)]" ref={heading} tabIndex={-1}>{preview.doc.company}</h2><h3 className="mt-1 text-sm font-semibold">{preview.doc.title}</h3></div><span className={badge}>{tr('Private draft · no send','Borrador privado · sin envío')}</span></div>
        {!preview.packet&&<div className="sticky top-16 z-10 flex border-b border-[var(--gl-hairline)] bg-[var(--gl-bg-cream)]">{(['preview','details'] as const).map(p=><button key={p} type="button" aria-pressed={pane===p} className={tab(pane===p)} onClick={()=>setPane(p)}>{p==='preview'?tr('Preview','Vista previa'):tr('File details','Detalles del archivo')}</button>)}</div>}
        <div hidden={pane!=='preview'} className="space-y-4"><section><h3 className="mb-2 text-sm font-semibold">{tr('Plain email','Texto del correo')}</h3><pre className="whitespace-pre-wrap break-words border border-[var(--gl-hairline)] bg-white px-4 py-3 font-sans text-sm leading-6"><EmailText text={preview.doc.email_text}/></pre></section>
        <OwnerDraftPdf key={preview.doc.draft_id+':'+(preview.packet?'local':'stored')} bytes={preview.bytes} onReady={setReady} disabled={busy}/>
        </div>
        {(preview.packet||pane==='details')&&<dl className="space-y-2 break-all bg-[var(--gl-paper)] p-4 text-sm"><dt>{tr('Email SHA-256','SHA-256 del correo')}</dt><dd><code>{preview.doc.email_sha256}</code></dd><dt>PDF SHA-256</dt><dd><code>{preview.doc.pdf_sha256}</code></dd></dl>}
        {canUpload&&preview.packet&&<div className="flex flex-wrap gap-2"><button className={control+' sm:w-auto'} disabled={busy} onClick={back}>{tr('Cancel','Cancelar')}</button>
          <button className={primary} type="button" disabled={!ready||busy} onClick={confirm}>{tr('Confirm private draft upload','Confirmar carga del borrador privado')}</button></div>}
      </>}
    </article></section>;
}
