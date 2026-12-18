'use client';
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {getToken} from '@/lib/auth';
import {WorkspaceHeader} from '@/components/crm/WorkspaceHeader';
import {useDashboardLanguage} from '@/components/crm/DashboardLanguage';
import {ArrowLeft,Archive,ChevronLeft,ChevronRight,Clock,FileText,RefreshCw,Search,Trash2,X} from 'lucide-react';
import {badge,control,iconButton,tab} from './draftPresentation';
import {marketingRequest,assertDraftOnly,type MarketingState,type MarketingSummary,type MarketingDetail,type MarketingCapabilities,type MarketingEvent,type MarketingRevision,type MarketingHistory} from '@/lib/marketingApi';
import MarketingRevisionContent from './MarketingRevisionContent';
import MarketingStoredPdf from './MarketingStoredPdf';
import OwnerDocumentDrafts from './OwnerDocumentDrafts';
import MarketingOwnerReview from './MarketingOwnerReview';
import MarketingFiling from './MarketingFiling';
import MarketingBatchRequests from './MarketingBatchRequests';
import MarketingProgress from './MarketingProgress';
import MarketingEmailPreview,{TestSendButton} from './MarketingEmailPreview';
import MarketingProposalEditor from './MarketingProposalEditor';
import MarketingNewProposals from './MarketingNewProposals';
import WhenChip from './WhenChip';
import {sendError} from './MarketingSend';
import MarketingSendsList,{useSends,isReady,isSent} from './MarketingSendsList';
import {filingQueues,queueLabels,type FilingQueue} from '@/lib/marketingQueue';
import styles from './MarketingWorkspace.module.css';

function EventHistory({events,owner=false}:{events:MarketingEvent[];owner?:boolean}) {
  return <section><h3>{owner?'Owner decisions & change requests':'Prior review history'}</h3>
    {!events.length ? <p>No entries on this page.</p> : <ol>{events.map(event=><li key={`${event.state_version}:${event.id}`}><strong>{event.verdict || event.decision} · revision {event.revision}</strong><p className={styles.email}>{event.comments}</p><small>{event.created_at} · state {event.state_version}</small><details><summary>Exact revision and observation binding</summary><p>Content SHA-256: {event.content_sha256}</p>{!owner && <><p>Source: {event.review_source || 'trusted_bridge_observation'}. This is the authenticated bridge’s recorded observation, not a Mike login.</p><p>GitHub comment: {event.evidence?.github_comment_id}</p><p>Body SHA-256: {event.evidence?.body_sha256}</p><p>Observation SHA-256: {event.evidence?.observation_sha256}</p></>}</details></li>)}</ol>}
  </section>;
}
function PrivateContact({token,proposalId,revision,expectedHash}:{token:string;proposalId:string;revision:number;expectedHash:string}) {
  const [email,setEmail]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const active=useRef<AbortController|null>(null);useEffect(()=>()=>active.current?.abort(),[]);
  return <section><h3>Private business email</h3>{email?<p>{email}</p>:<button disabled={busy} onClick={async()=>{const controller=new AbortController();active.current=controller;setBusy(true);setError('');try{const result=await marketingRequest<{professional_email:string;email_sha256:string}>(token,`proposals/${proposalId}/revisions/${revision}/contact`,{signal:controller.signal});
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(result.professional_email));
    if(result.email_sha256!==expectedHash||Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')!==expectedHash)throw Error('Contact binding mismatch');
    if(!controller.signal.aborted)setEmail(result.professional_email);}catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Contact access failed');}finally{if(!controller.signal.aborted)setBusy(false);}}}>{busy?'Loading…':'Reveal authorized business email'}</button>}{error&&<p role="alert">{error}</p>}<p>Read separately using your Marketing contact capability. Not copied to browser storage.</p></section>;
}

function subscribeCredential(change:()=>void) {
  window.addEventListener('greenloop-auth-change',change);
  window.addEventListener('storage',change);
  return ()=>{window.removeEventListener('greenloop-auth-change',change);window.removeEventListener('storage',change);};
}
type InitialSelection={initialProposal?:string;initialRevision?:number;initialOwnerDraft?:string;ownerFiles?:boolean;agentDraftRead?:boolean;batchStaging?:boolean};
export default function MarketingWorkspace(props:InitialSelection) {
  const token=useSyncExternalStore(subscribeCredential,getToken,()=>null);
  // Use an opaque mount key, not the bearer token. Deep links belong only to the initial session.
  const [identity,setIdentity]=useState({token,version:token?1:0});
  if(token!==identity.token)setIdentity({token,version:identity.version+1});
  useEffect(()=>{
    if(identity.version<2)return;
    const url=new URL(window.location.href);url.searchParams.delete('proposal');url.searchParams.delete('revision');url.searchParams.delete('ownerDraft');window.history.replaceState(null,'',url);
  },[identity.version]);
  return token?<SessionWorkspace key={identity.version} token={token} ownerFiles={props.ownerFiles} agentDraftRead={props.agentDraftRead} batchStaging={props.batchStaging} {...(identity.version===1?props:{})}/>:<p>Sign in to access Marketing.</p>;
}

// A changed read key hides the old value during render, before effect cleanup runs.
function useRead<T>(token:string,path:string,refresh=0,body='') {
  const key=refresh+':'+path+':'+body;
  const [result,setResult]=useState<{key:string;data?:T;error?:string}|null>(null);
  useEffect(()=>{
    if(!path)return;
    const controller=new AbortController();
    marketingRequest<T>(token,path,{signal:controller.signal,body:body?JSON.parse(body):undefined}).then(data=>{
      if(!controller.signal.aborted)setResult({key,data});
    }).catch(e=>{if(!controller.signal.aborted)setResult({key,error:e instanceof Error?e.message:'Marketing read failed'});});
    return ()=>controller.abort();
  },[token,path,key,body]);
  return result?.key===key?result:null;
}

function SessionWorkspace({token,initialProposal='',initialRevision=0,ownerFiles=false,agentDraftRead=false,initialOwnerDraft='',batchStaging=false}:{token:string}&InitialSelection) {
  const [privateView,setPrivateView]=useState(!!initialOwnerDraft||ownerFiles&&!initialProposal);
  const [draftLink,setDraftLink]=useState(initialOwnerDraft);
  const [attemptedDrafts]=useState(()=>new Set<string>());
  const [selected,setSelected]=useState(initialProposal),[revision,setRevision]=useState(initialRevision);
  const [internalSelection,setInternalSelection]=useState('');
  const {language}=useDashboardLanguage(),tr=(en:string,es:string)=>language==='es'?es:en;
  const [offset,setOffset]=useState(0),[sector,setSector]=useState(''),[reviewFilter,setReviewFilter]=useState('');
  const [query,setQuery]=useState(''),[search,setSearch]=useState('');
  const [queue,setQueue]=useState<FilingQueue|'all'|'sent'>('drafted');
  const [view,setView]=useState<'proposals'|'new'>('proposals');
  const [campaignInput,setCampaignInput]=useState(''),[campaign,setCampaign]=useState('');
  const lastRow=useRef(''),queueScroll=useRef(0);
  const [refresh,setRefresh]=useState(0),[sendRefresh,setSendRefresh]=useState(0);
  const [checked,setChecked]=useState<Set<string>>(()=>new Set());
  const [bulk,setBulk]=useState<{current:number;total:number}|null>(null),[bulkMsg,setBulkMsg]=useState('');
  const [allDrafts,setAllDrafts]=useState<MarketingSummary[]|null>(null),[selecting,setSelecting]=useState(false);
  const [approvalBusy,setApprovalBusy]=useState(false);
  const approvalLock=useRef(false);
  const access=useRead<MarketingCapabilities>(token,'capabilities',refresh);
  const caps=access?.data;
  const batchOwner=batchStaging && caps?.enabled===true && caps.send_authorized===false && Array.isArray(caps.capabilities)&&caps.capabilities.includes('marketing.batch.confirm');
  const batches=batchOwner&&!selected&&!draftLink?<MarketingBatchRequests key={refresh} token={token} es={language==='es'}/>:null;
  const allowed=caps?.enabled===true && caps.send_authorized===false && caps.capabilities?.includes('marketing.read');
  const canUpload=ownerFiles && caps?.enabled===true && caps.send_authorized===false && caps.capabilities.includes('marketing.owner.upload');
  const ownerTab=canUpload || agentDraftRead && caps?.enabled===true && caps.send_authorized===false && caps.capabilities.includes('marketing.owner.drafts.read');
  const showFiles=ownerTab && privateView;
  const filing=!!allowed && caps?.capabilities.includes('marketing.owner.queue');
  const owner=caps?.role==='OWNER';
  const sendView=owner&&(queue==='ready_to_send'||queue==='sent')?(queue==='sent'?'sent':'ready'):null;
  const sends=useSends(token,refresh+sendRefresh,owner);
  const ownerReqs=useRead<{requests:{request_id:string}[]}>(token,owner?'requests':'',refresh);
  const dashboardIds=(ownerReqs?.data?.requests||[]).map(r=>r.request_id);
  const filters={...(sector?{sector}:{}),...(reviewFilter?{owner_review_status:reviewFilter}:{}),...(filing&&queue!=='all'&&queue!=='sent'?{queue_state:queue}:{})};
  const searchBody=search || filing&&campaign ? JSON.stringify({...(search?{q:search}:{}),...(filing&&campaign?{campaign}:{}),limit:50,offset,...filters}) : '';
  const params=new URLSearchParams({limit:'50',offset:String(offset),...filters});
  const list=useRead<{items:MarketingSummary[];has_more?:boolean;queue_counts?:Record<FilingQueue,number>}>(token,allowed&&!showFiles&&!sendView?
    (searchBody?'proposals/search':'proposals?'+params):'',refresh,searchBody);
  const counts=list?.data?.queue_counts;
  const items=Array.isArray(list?.data?.items)?list.data.items:[];
  let error=access?.error||list?.error;
  if(access&&!allowed&&!batchOwner)error=error||'Marketing access is unavailable';
  if(list&&!Array.isArray(list.data?.items))error=error||'Unexpected proposal list';
  if(!error)try{items.forEach(assertDraftOnly);}catch{error='Unexpected Marketing state';}
  const loading=!error&&(!access||(allowed&&!list));
  const choose=(id:string,rev=0)=>{setSelected(id);setRevision(rev);const url=new URL(window.location.href);if(id)url.searchParams.set('proposal',id);else url.searchParams.delete('proposal');if(rev)url.searchParams.set('revision',String(rev));else url.searchParams.delete('revision');url.hash='';window.history.replaceState(null,'',url);};
  useEffect(()=>{
    if(selected||!list?.data||!lastRow.current)return;
    const row=document.getElementById('marketing-row-'+lastRow.current);
    if(row){document.getElementById('marketing-queue')?.scrollTo(0,queueScroll.current);row.focus({preventScroll:true});}
    lastRow.current='';
  },[selected,list]);
  // Bulk filing uses the same per-proposal queue call as the detail view, one record at a time,
  // each bound to the state version shown in the list. Nothing is sent; internal drafts never go to Ready.
  const pageIds=items.map(i=>i.proposal_id);
  const approvalEligible=(i:MarketingSummary)=>i.internal_only===true&&i.queue_state==='drafted'&&i.owner_review_status==='PENDING'&&!(sends||[]).some(r=>
    r.proposal_id===i.proposal_id&&(isSent(r)||(r.revision===i.revision&&isReady(r))));
  const currentApprovalRows=(allDrafts||items).filter(i=>checked.has(i.proposal_id)&&approvalEligible(i));
  const approvalAvailable=owner&&queue==='drafted';
  const bulkBusy=!!bulk||approvalBusy||selecting;
  const clearSelection=()=>{setChecked(new Set());setAllDrafts(null);};
  const selectMatchingDrafts=async()=>{
    if(!approvalAvailable||bulkBusy)return;
    setSelecting(true);setBulkMsg('');
    try{
      const gathered=new Map<string,MarketingSummary>();
      for(let page=0;;page+=50){
        const body=searchBody?{...JSON.parse(searchBody),offset:page}:undefined;
        const queryParams=new URLSearchParams(params);queryParams.set('offset',String(page));
        const result=await marketingRequest<{items:MarketingSummary[];has_more?:boolean}>(token,body?'proposals/search':'proposals?'+queryParams,{signal:new AbortController().signal,body});
        result.items.forEach(row=>{assertDraftOnly(row);if(approvalEligible(row))gathered.set(row.proposal_id,row);});
        if(!result.has_more)break;
      }
      const rows=[...gathered.values()];setAllDrafts(rows);setChecked(new Set(rows.map(r=>r.proposal_id)));
    }catch{clearSelection();setBulkMsg(tr('Could not select all matching drafts. Refresh and retry.','No se pudieron seleccionar todos los borradores. Actualiza e inténtalo de nuevo.'));}
    finally{setSelecting(false);}
  };
  const approveSelected=async()=>{
    const rows=currentApprovalRows;if(!rows.length||bulkBusy||approvalLock.current)return;
    if(!window.confirm(tr(`Approve ${rows.length} selected drafts for sending? Emails will be verified and no message will be sent.`,`¿Aprobar ${rows.length} borradores seleccionados para el envío? Se verificarán los correos y no se enviará ningún mensaje.`)))return;
    approvalLock.current=true;setApprovalBusy(true);setBulkMsg('');
    let approved=0;const failures:string[]=[];
    try{
      for(const row of rows){
        try{
          const r=await marketingRequest<{send:{proposal_id:string;revision:number;status:string}}>(token,`proposals/${row.proposal_id}/approve-send`,{signal:new AbortController().signal,body:{revision:row.revision,expected_state_version:row.state_version}});
          if(r.send?.proposal_id!==row.proposal_id||r.send.revision!==row.revision||!['ready','awaiting_recipient'].includes(r.send.status))throw Error('Approval not confirmed');
          approved++;
        }catch(e){failures.push(row.company.name+': '+sendError(e,language==='es'));}
      }
      setBulkMsg(tr(`${approved} approved. Verified recipients will become ready to send.`,`${approved} aprobadas. Los destinatarios verificados estarán listos para enviar.`)+(failures.length?' '+failures.join(' | '):''));
      clearSelection();setRefresh(x=>x+1);
    }finally{approvalLock.current=false;setApprovalBusy(false);}
  };
  const allChecked=pageIds.length>0 && pageIds.every(id=>checked.has(id));
  const toggle=(id:string)=>setChecked(prev=>{const next=new Set(prev);if(next.has(id))next.delete(id);else next.add(id);return next;});
  const moveSelected=async(target:FilingQueue)=>{
    const rows=items.filter(i=>checked.has(i.proposal_id) && i.queue_state!==target);
    if(!rows.length||bulkBusy||allDrafts)return;
    if(target==='deleted' && !window.confirm(tr(`Move ${rows.length} proposals to Deleted items?`,`¿Mover ${rows.length} propuestas a la papelera?`)))return;
    let ok=0,failed=0;setBulkMsg('');
    for(const [index,row] of rows.entries()){
      setBulk({current:index+1,total:rows.length});
      try{
        const saved=await marketingRequest<MarketingState>(token,`proposals/${row.proposal_id}/queue`,{signal:new AbortController().signal,
          body:{expected_state_version:row.state_version,queue_state:target,campaign:row.campaign??''}});
        assertDraftOnly(saved);
        if(saved.proposal_id!==row.proposal_id || saved.queue_state!==target)throw Error('receipt');
        ok++;
      }catch{failed++;}
    }
    setBulk(null);setChecked(new Set());
    if(selected && rows.some(r=>r.proposal_id===selected))choose('');
    setBulkMsg(failed?tr(`${ok} moved. ${failed} could not be confirmed; refresh and check them.`,`${ok} movidas. ${failed} sin confirmar; actualiza y revísalas.`)
      :tr(`${ok} moved to ${queueLabels[target][0]}.`,`${ok} movidas a ${queueLabels[target][1]}.`));
    setRefresh(x=>x+1);
  };
  const switchView=(files:boolean)=>{
    setPrivateView(files);setDraftLink('');setSelected('');setRevision(0);
    const url=new URL(window.location.href);for(const key of ['proposal','revision','ownerDraft'])url.searchParams.delete(key);window.history.replaceState(null,'',url);
  };
  if(showFiles)return <>{batches}<OwnerDocumentDrafts canUpload={!!canUpload} token={token} initialId={draftLink} attempted={attemptedDrafts} onProposals={()=>switchView(false)}/></>;
  return <div className="w-full min-w-0 space-y-4">
    <WorkspaceHeader className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold text-[var(--gl-ink)]">{tr('Marketing proposals','Propuestas de marketing')}</h1>
      <button className={iconButton} title="Refresh records" aria-label="Refresh records" onClick={()=>{clearSelection();setRefresh(x=>x+1);}} disabled={loading||bulkBusy}><RefreshCw size={16}/></button></WorkspaceHeader>
    {ownerTab&&<nav aria-label="Marketing views" className="flex border-b border-[var(--gl-hairline)]">
      <button className={tab(false)} onClick={()=>switchView(true)}>{tr('Private drafts','Borradores privados')}</button><span className={tab(true)} aria-current="page">{tr('Marketing proposals','Propuestas de marketing')}</span></nav>}
    {error&&<p role="alert" className={styles.notice}>{error}</p>}
    {batches}
    {allowed&&owner&&<nav aria-label={tr('Marketing sections','Secciones de marketing')} className="flex border-b border-[var(--gl-hairline)]">
      {([['proposals',tr('Marketing proposals','Propuestas de marketing')],['new',tr('New proposals','Nuevas propuestas')]] as const).map(([v,label])=>
        <button key={v} type="button" className={tab(view===v)} aria-pressed={view===v} disabled={bulkBusy} onClick={()=>{clearSelection();setView(v);choose('');}}>{label}</button>)}</nav>}
    {allowed&&owner&&view==='proposals'&&<MarketingProgress key={'pg'+refresh} token={token} es={language==='es'} hideIds={dashboardIds} onOpen={id=>{setInternalSelection(id);choose(id);}}/>}
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(320px,2fr)_3fr] [&>*]:min-w-0">
    {allowed&&owner&&view==='new'&&<div className={selected?'hidden lg:block':''}><MarketingNewProposals token={token} es={language==='es'} selected={selected} refreshKey={refresh}
      onChanged={()=>setRefresh(x=>x+1)} onOpen={id=>{setInternalSelection(id);choose(id);if(window.innerWidth<1024)window.scrollTo(0,0);}}/></div>}
    {allowed&&!(owner&&view==='new')&&<div className={selected?'hidden lg:block':''}><div className="space-y-3"><div className="flex flex-wrap items-center justify-between border-b border-[var(--gl-hairline)]">
      {filing?<nav aria-label="Marketing queues" className="flex flex-wrap">
        {([...filingQueues,...(owner?['sent'] as const:[]),'all'] as const).map(q=><button key={q} type="button" className={tab(queue===q)} aria-pressed={queue===q} disabled={bulkBusy} onClick={()=>{setOffset(0);setQueue(q);clearSelection();}}>
          {q==='all'?tr('All statuses','Todos los estados'):q==='sent'?tr('Sent','Enviadas'):queueLabels[q][language==='es'?1:0]} {q==='sent'?sends?.filter(isSent).length:q==='ready_to_send'&&owner?sends?.filter(isReady).length:q!=='all' && counts?.[q]}
        </button>)}</nav>:<span className={tab(true)}>{tr('Drafted','Borradores')}</span>}
      </div>
      {sendView?<MarketingSendsList key={sendView} token={token} onChanged={()=>setSendRefresh(x=>x+1)} rows={sends} mode={sendView} es={language==='es'} selected={selected} onOpen={id=>{setInternalSelection(id);choose(id);if(window.innerWidth<1024)window.scrollTo(0,0);}}/>:<>
      <form className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" onSubmit={e=>{e.preventDefault();if(bulkBusy)return;clearSelection();setOffset(0);setSearch(query.trim());setCampaign(campaignInput.trim());}}>
        <div className="flex min-w-0 gap-1"><input aria-label="Search proposals" disabled={bulkBusy} type="search" maxLength={160} className={control} placeholder={tr('Search proposals','Buscar propuestas')} value={query} onChange={e=>{setQuery(e.target.value);if(!e.target.value){clearSelection();setSearch('');setOffset(0);}}}/>
          <button type="submit" className={iconButton+' shrink-0'} disabled={bulkBusy} aria-label="Apply search" title="Apply search"><Search size={16}/></button></div>
        <label className="sr-only" htmlFor="marketing-sector">Sector</label><select className={control} disabled={bulkBusy} id="marketing-sector" value={sector} onChange={e=>{clearSelection();setSector(e.target.value);setOffset(0);}}>
          <option value="">{tr('All sectors','Todos los sectores')}</option>{[...new Set([...(Array.isArray(caps?.sectors)?caps.sectors:[]),sector,...items.map(i=>i.sector)])].filter(s=>typeof s==='string'&&s).sort().map(s=><option key={s}>{s}</option>)}</select>
        <select className={control} aria-label="Owner status" disabled={bulkBusy} value={reviewFilter} onChange={e=>{clearSelection();setReviewFilter(e.target.value);setOffset(0);}}>
          <option value="">{tr('All owner states','Todos los estados de revisión')}</option>{['PENDING','CHANGES_REQUESTED','APPROVED_FOR_PREPARATION','REJECTED'].map(v=><option key={v} value={v}>{v.replaceAll('_',' ')}</option>)}</select>
        {filing&&<input className={control} type="search" aria-label="Filter by campaign" disabled={bulkBusy} placeholder={tr('Filter by campaign','Filtrar por campaña')} maxLength={100} value={campaignInput} onChange={e=>{setCampaignInput(e.target.value);if(!e.target.value){clearSelection();setCampaign('');setOffset(0);}}}/>}</form>
      {filing&&<div role="group" aria-label={tr('Bulk actions','Acciones en bloque')} className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{bulk?tr(`Moving ${bulk.current} of ${bulk.total}…`,`Moviendo ${bulk.current} de ${bulk.total}…`):tr(`${checked.size} selected`,`${checked.size} seleccionadas`)}</span>
        {approvalAvailable&&<>
          <button type="button" className="min-h-11 rounded-lg border px-3 text-sm font-semibold" onClick={()=>void selectMatchingDrafts()} disabled={bulkBusy||!sends}>{selecting?tr('Selecting…','Seleccionando…'):tr('Select all matching drafts','Seleccionar todos los borradores')}</button>
          <button type="button" className="min-h-11 rounded-lg border bg-[var(--gl-green)] px-3 text-sm font-semibold text-white" style={{background:'var(--gl-green)',color:'#fff'}} onClick={()=>void approveSelected()} disabled={bulkBusy||!sends||!currentApprovalRows.length}>{approvalBusy?tr('Approving…','Aprobando…'):tr('Approve selected for sending','Aprobar seleccionadas para enviar')}</button>
        </>}
        {([['disregarded',X,tr('Disregard','Descartar')],['saved_for_later',Clock,tr('Save for later','Guardar para después')],['drafted',FileText,tr('Back to drafts','Volver a borradores')],['deleted',Trash2,tr('Delete','Papelera')]] as const)
          .filter(([q])=>queue!==q).map(([q,Icon,label])=><button key={q} type="button" disabled={!checked.size||bulkBusy||!!allDrafts} onClick={()=>void moveSelected(q)}
            className={'inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-semibold disabled:opacity-50 '+(q==='deleted'?'border-red-200 bg-red-50 text-red-700':q==='disregarded'?'border-[var(--gl-green)] bg-[var(--gl-green)] text-white':'border-[var(--gl-hairline)] bg-white text-[var(--gl-ink)]')}><Icon size={16} aria-hidden="true"/>{label}</button>)}
        {checked.size>0&&!bulkBusy&&<button type="button" className="inline-flex min-h-11 items-center gap-1 px-2 text-sm text-[var(--gl-ink-muted)]" onClick={clearSelection}><Archive size={14} aria-hidden="true"/>{tr('Clear selection','Quitar selección')}</button>}
      </div>}
      {bulkMsg&&<p role="status" className="text-sm">{bulkMsg}</p>}
      <section className="overflow-hidden bg-[var(--gl-paper)]"><div className="flex items-center justify-between border-b border-[var(--gl-hairline)] p-4">
        {filing&&<label className="mr-3 flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={allChecked} disabled={!pageIds.length||bulkBusy} onChange={()=>{setAllDrafts(null);setChecked(allChecked?new Set():new Set(pageIds));}} aria-label={tr('Select all on this page','Seleccionar todas en esta página')}/></label>}
        <h2 className="mr-auto text-sm font-semibold">{tr('Proposals','Propuestas')} · {loading?'…':items.length} {tr('on this page','en esta página')}</h2>
        <div className="flex items-center gap-2 text-xs"><button className={iconButton} aria-label="Previous page" disabled={!offset||loading||bulkBusy} onClick={()=>{if(!allDrafts)clearSelection();setOffset(offset-50);}}><ChevronLeft size={16}/></button>{offset/50+1}
        <button className={iconButton} aria-label="Next page" disabled={loading||bulkBusy||!(list?.data?.has_more??items.length===50)} onClick={()=>{if(!allDrafts)clearSelection();setOffset(offset+50);}}><ChevronRight size={16}/></button></div></div>
      <div id="marketing-queue" role="region" aria-label="Marketing proposal queue" className="max-h-[65dvh] divide-y divide-[var(--gl-hairline)] overflow-y-auto">
        {loading?<p role="status" className="p-4">Loading proposals…</p>:!error&&!items.length&&<p className="p-4">No matching proposals.</p>}
        {!error&&items.map(item=><div key={item.proposal_id} className={'flex items-start gap-1 '+(selected===item.proposal_id?'bg-[var(--gl-card-cream)]':'')}>
          {filing&&<label className="flex min-h-11 min-w-11 items-center justify-center"><input type="checkbox" className="h-4 w-4" checked={checked.has(item.proposal_id)} disabled={bulkBusy} onChange={()=>toggle(item.proposal_id)} aria-label={tr('Select ','Seleccionar ')+item.company.name}/></label>}
          <button id={'marketing-row-'+item.proposal_id} aria-current={selected===item.proposal_id?'true':undefined} className="block min-w-0 flex-1 px-2 py-3 text-left hover:bg-[var(--gl-card-cream)]" onClick={()=>{lastRow.current=item.proposal_id;setInternalSelection(item.internal_only===true?item.proposal_id:'');queueScroll.current=document.getElementById('marketing-queue')?.scrollTop||0;choose(item.proposal_id);if(window.innerWidth<1024)window.scrollTo(0,0);}}>
          <span className="flex items-start justify-between gap-2"><strong className="min-w-0 break-words text-sm">{item.company.name}{item.from_dashboard_request&&<span title={tr('Requested from New proposals','Pedida desde Nuevas propuestas')} className="ml-2 inline-flex items-center rounded-full px-2 py-0.5 align-middle text-[10px] font-bold uppercase tracking-wide" style={{background:'var(--gl-green-soft)',color:'var(--gl-green-deep)'}}>{tr('New','Nueva')}</span>}</strong>{item.internal_only!==true&&<span className={badge}>{item.owner_review_status.replaceAll('_',' ')}</span>}</span>
          {item.email_subject&&<span className="mt-1 block line-clamp-2 text-sm">{item.email_subject}</span>}
          <span className="mt-1 block break-words text-xs text-[var(--gl-ink-muted)]">{item.internal_only===true?[item.recipient?.display_name,item.recipient?.decision_role].filter(Boolean).join(' · '):item.recipient?.display_name&&item.recipient.verified_at?
            [item.recipient.display_name,item.recipient.decision_role,tr('Verification recorded','Verificación registrada')].filter(Boolean).join(' · '):tr('Recipient verification unavailable','Verificación del destinatario no disponible')}</span>
          <span className="mt-2 flex flex-wrap items-center gap-2 text-xs"><WhenChip iso={item.updated_at||item.created_at} es={language==='es'}/><span>{[item.campaign||item.sector,'v'+item.revision,item.synthetic_fixture?'SYNTHETIC FIXTURE':''].filter(Boolean).join(' · ')}</span></span>
        </button></div>)}</div></section></>}</div></div>}
    {allowed&&caps&&<div className={selected?'':'hidden lg:block'}>
      {selected?<><button className="inline-flex min-h-11 items-center gap-2 text-sm font-medium lg:hidden" onClick={()=>choose('')}><ArrowLeft size={16}/>{tr('Back to proposals','Volver a propuestas')}</button>
      <article className={styles.root+' '+styles.detail} aria-label="Proposal">
        <ProposalDetail key={selected+':'+refresh+':'+sendRefresh} token={token} id={selected} internalRow={selected===internalSelection} revision={revision} caps={caps} choose={r=>choose(selected,r)} refresh={()=>setRefresh(x=>x+1)}/>
      </article></>:<p className="p-6 text-sm text-[var(--gl-ink-muted)]">{tr('Select a proposal to view its email and PDF.','Selecciona una propuesta para ver su email y su PDF.')}</p>}
    </div>}
    </div>
  </div>;
}

// Outreach-style actions for one proposal. Sending: approve, verified email attached by the Mac, confirm and send.
function ProposalActions({token,record,revision,es,owner,refresh}:{token:string;record:MarketingState;revision:number;es:boolean;owner:boolean;refresh:()=>void}){
  const [busy,setBusy]=useState(''),[msg,setMsg]=useState('');
  const move=async(queue:FilingQueue)=>{
    if(queue==='deleted' && !window.confirm(es?'¿Mover esta propuesta a la papelera?':'Move this proposal to Deleted items?'))return;
    setBusy(queue);setMsg('');
    try{const saved=await marketingRequest<MarketingState>(token,`proposals/${record.proposal_id}/queue`,{signal:new AbortController().signal,
        body:{expected_state_version:record.state_version,queue_state:queue,campaign:record.campaign??''}});
      assertDraftOnly(saved);refresh();}
    catch{setMsg(es?'No se ha podido confirmar. Actualiza e inténtalo de nuevo.':'Not confirmed. Refresh and try again.');}
    finally{setBusy('');}
  };
  const btn='inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold disabled:opacity-50';
  return <div className="flex flex-wrap items-start gap-2" role="group" aria-label={es?'Acciones':'Actions'}>
    {owner&&<TestSendButton token={token} proposalId={record.proposal_id} revision={revision} es={es}/>}
    {record.queue_state!=='saved_for_later'&&<button type="button" disabled={!!busy} onClick={()=>void move('saved_for_later')} className={btn+' border border-[var(--gl-hairline)] bg-white text-[var(--gl-ink)]'}><Clock size={16} aria-hidden="true"/>{es?'Guardar para después':'Save for later'}</button>}
    {record.queue_state!=='drafted'&&<button type="button" disabled={!!busy} onClick={()=>void move('drafted')} className={btn+' border border-[var(--gl-hairline)] bg-white text-[var(--gl-ink)]'}><FileText size={16} aria-hidden="true"/>{es?'Volver a borradores':'Back to drafts'}</button>}
    {record.queue_state!=='disregarded'&&<button type="button" disabled={!!busy} onClick={()=>void move('disregarded')} className={btn+' border border-red-200 bg-red-50 text-red-700'}><X size={16} aria-hidden="true"/>{es?'Descartar':'Disregard'}</button>}
    {record.queue_state!=='deleted'&&<button type="button" disabled={!!busy} onClick={()=>void move('deleted')} className={btn+' border border-red-200 bg-red-50 text-red-700'}><Trash2 size={16} aria-hidden="true"/>{es?'Papelera':'Delete'}</button>}
    {msg&&<p role="alert" className="w-full text-sm">{msg}</p>}
  </div>;
}

const historyLimit=10;
function ProposalDetail({token,id,revision,caps,choose,refresh,internalRow}:{token:string;id:string;revision:number;caps:MarketingCapabilities;choose:(r:number)=>void;refresh:()=>void;internalRow:boolean}) {
  const {language}=useDashboardLanguage();
  const es=language==='es';
  const [offset,setOffset]=useState(0);
  const base='proposals/'+id;
  const headRead=useRead<MarketingDetail>(token,base);
  const historyRead=useRead<MarketingHistory>(token,`${base}/history?offset=${offset}&limit=${historyLimit}`);
  const detail=headRead?.data,history=historyRead?.data;
  const historical=!!revision && !!detail && revision!==detail.revision;
  const revisionRead=useRead<MarketingRevision>(token,historical?`${base}/revisions/${revision}`:'');
  const current=historical?revisionRead?.data:detail?.current;
  const error=headRead?.error || historyRead?.error || (historical && revisionRead?.error);
  if(error)return <p role="alert">{error} {historical&&<button onClick={()=>choose(0)}>View latest revision</button>}</p>;
  if(!detail||!history||(historical&&!revisionRead))return <p role="status">Loading immutable revisions…</p>;
  try{assertDraftOnly(detail);}catch{return <p role="alert">Unexpected Marketing state.</p>;}
  const internalOnly=internalRow || detail.internal_only===true || detail.current?.content?.internal_only===true || current?.content?.internal_only===true;
  if(detail.proposal_id!==id || detail.current?.proposal_id!==id || detail.current.revision!==detail.revision || detail.current.content_sha256!==detail.content_sha256 ||
    !current || current.proposal_id!==id || current.revision!==(revision||detail.revision) || !current.content?.pdf ||
    (!internalOnly && (!current.content.email?.html || !current.content.email.body)))
    return <p role="alert">Revision binding or email content is incomplete.</p>;
  const page=history.pagination;
  const streams=['revisions','events','owner_reviews'] as const;
  if(page?.offset!==offset || page.limit!==historyLimit ||
    !streams.every(k=>Array.isArray(history[k]) && history[k].length<=historyLimit && history[k].every(r=>r.proposal_id===id) && typeof page.has_more?.[k]==='boolean') ||
    page.next_offset!==(streams.some(k=>page.has_more[k])?offset+page.limit:null) ||
    history.revisions.some(r=>r.revision===current.revision && r.content_sha256!==current.content_sha256))
    return <p role="alert">Unexpected Marketing history page. Refresh records before review.</p>;
  const numbers=[...new Set([detail.revision,current.revision,...history.revisions.map(r=>r.revision)])];
  const contact=internalOnly || current.content.internal_only?null:current.content.contact;
  if(internalOnly && current.content.internal_only && caps.role==='OWNER' && caps.capabilities.includes('marketing.owner.queue'))
    return <MarketingProposalEditor key={current.revision+':'+detail.state_version} token={token} detail={detail} current={current} numbers={numbers.sort((a,b)=>b-a)} choose={choose} refresh={refresh} es={es} ownerReviews={history.owner_reviews}/>;
  return <>
    <span className={styles.badge}>{current.content.synthetic_fixture?(es?'DATOS SINTÉTICOS · ':'SYNTHETIC FIXTURE · '):''}{current.content.proposal_type} · {es?'borrador':'drafted'}</span><h2>{current.content.company.name}</h2>
    {internalOnly&&<p className={styles.notice}><strong>{es?'Solo uso interno':'Internal only'}</strong> · {es?'No apto para aprobación ni envío.':'Not eligible for approval or sending.'}</p>}
    <label>{es?'Revisión inmutable':'Immutable revision'}<select value={current.revision} onChange={e=>choose(Number(e.target.value))}>{numbers.map(n=><option key={n} value={n}>{es?'Revisión':'Revision'} {n}{n===detail.revision?(es?' · actual':' · current'):''}</option>)}</select></label>
    <details><summary className="cursor-pointer text-xs text-[var(--gl-ink-muted)]">{es?'Detalles técnicos':'Technical details'}</summary><p>{current.created_at} · {es?'Tarea':'Task'} {current.task_id??(es?'no disponible':'unavailable')}</p><code>{current.content_sha256}</code></details>
    <p>{es?'Estado de revisión actual:':'Current owner state:'} <strong>{detail.owner_review_status}</strong></p>
    {!historical&&caps.capabilities.includes('marketing.owner.queue')&&<ProposalActions key={'a'+detail.state_version} token={token} record={detail} revision={current.revision} es={es} owner={caps.role==='OWNER'} refresh={refresh}/>}
    {!historical&&caps.capabilities.includes('marketing.owner.queue')&&<MarketingFiling key={detail.state_version} record={detail} internalOnly={internalOnly} token={token} es={es} refresh={refresh}/>}
    {historical&&<div className={styles.notice}>Historical immutable content. Current review states above refer to revision {detail.revision}; events below show their exact revision bindings.</div>}
    <nav aria-label="Proposal sections" className="grid grid-cols-2 border-b border-[var(--gl-hairline)] bg-[var(--gl-bg-cream)] sm:flex">
      {[['marketing-email',es?'Correo y PDF':'Email & PDF'],['marketing-recipient',es?'Verificación':'Verification'],['marketing-owner-review',es?'Revisión del responsable':'Owner review'],['marketing-history',es?'Historial':'History']].map(([key,label])=><a className="inline-flex min-h-11 items-center px-3 text-sm" href={'#'+key} key={key}>{label}</a>)}</nav>
    <MarketingEmailPreview key={'p'+current.revision} token={token} proposalId={id} revision={current.revision} es={es}/>
    <details><summary className="cursor-pointer text-sm">{es?'Texto del correo':'Email text'}</summary><MarketingRevisionContent content={current.content} es={es} emailOnly/></details>
    {caps.capabilities.includes('marketing.contact.read')&&<div key={current.revision}>
      <MarketingStoredPdf autoLoad token={token} proposalId={id} revision={current.revision} sha256={current.content.pdf.sha256} size={current.content.pdf.size_bytes} es={es}/>
    </div>}
    <div id="marketing-recipient"><MarketingRevisionContent content={current.content} internalOnly={internalOnly} es={es} privateContact={!internalOnly && caps.capabilities.includes('marketing.contact.read')}/>
      {caps.capabilities.includes('marketing.contact.read')&&contact?.email_sha256&&<PrivateContact key={current.revision} token={token} proposalId={id} revision={current.revision} expectedHash={contact.email_sha256}/>}</div>
    <div id="marketing-owner-review"><MarketingOwnerReview key={current.revision+':'+detail.state_version} token={token} context={detail} internalOnly={internalOnly} es={es} allowed={caps.capabilities.includes('marketing.owner.review')} current={!historical}
      verified={!!contact?.verified_at && [contact.affiliation_verified,contact.decision_role_verified,contact.dedupe_clear,contact.suppression_clear].every(v=>v===true)} onSaved={refresh}/></div>
    <section id="marketing-history"><h3>Proposal history · page {offset/historyLimit+1}</h3>
      <button disabled={!offset} onClick={()=>setOffset(offset-historyLimit)}>Previous history page</button>
      <button disabled={page.next_offset===null} onClick={()=>{if(page.next_offset!==null)setOffset(page.next_offset);}}>Next history page</button>
    </section>
    <EventHistory events={history.owner_reviews} owner/>{history.events.length>0&&<EventHistory events={history.events}/>}
  </>;
}
