'use client';
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {getToken} from '@/lib/auth';
import {WorkspaceHeader} from '@/components/crm/WorkspaceHeader';
import {marketingRequest,assertDraftOnly,type MarketingSummary,type MarketingDetail,type MarketingCapabilities,type MarketingEvent,type MarketingRevision,type MarketingHistory} from '@/lib/marketingApi';
import MarketingRevisionContent from './MarketingRevisionContent';
import MarketingStoredPdf from './MarketingStoredPdf';
import OwnerDocumentDrafts from './OwnerDocumentDrafts';
import MarketingOwnerReview from './MarketingOwnerReview';
import styles from './MarketingWorkspace.module.css';

function EventHistory({events,owner=false}:{events:MarketingEvent[];owner?:boolean}) {
  return <section><h3>{owner?'Owner decisions & change requests':'Mike review & correction history'}</h3>
    {!events.length ? <p>No entries on this page.</p> : <ol>{events.map(event=><li key={`${event.state_version}:${event.id}`}><strong>{event.verdict || event.decision} · revision {event.revision}</strong><p className={styles.email}>{event.comments}</p><small>{event.created_at} · state {event.state_version}</small><details><summary>Exact revision and observation binding</summary><p>Content SHA-256: {event.content_sha256}</p>{!owner && <><p>Source: {event.review_source || 'trusted_bridge_observation'}. This is the authenticated bridge’s recorded observation, not a Mike login.</p><p>GitHub comment: {event.evidence?.github_comment_id}</p><p>Body SHA-256: {event.evidence?.body_sha256}</p><p>Observation SHA-256: {event.evidence?.observation_sha256}</p></>}</details></li>)}</ol>}
  </section>;
}
function PrivateContact({token,proposalId,revision,expectedHash}:{token:string;proposalId:string;revision:number;expectedHash:string}) {
  const [email,setEmail]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const active=useRef<AbortController|null>(null);useEffect(()=>()=>active.current?.abort(),[]);
  return <section><h3>Private business email</h3>{email?<p>{email}</p>:<button disabled={busy} onClick={async()=>{const controller=new AbortController();active.current=controller;setBusy(true);setError('');try{const result=await marketingRequest<{professional_email:string;email_sha256:string}>(token,`proposals/${proposalId}/revisions/${revision}/contact`,{signal:controller.signal});if(result.email_sha256!==expectedHash)throw Error('Contact binding mismatch');if(!controller.signal.aborted)setEmail(result.professional_email);}catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Contact access failed');}finally{if(!controller.signal.aborted)setBusy(false);}}}>{busy?'Loading…':'Reveal authorized business email'}</button>}{error&&<p role="alert">{error}</p>}<p>Read separately using your Marketing contact capability. Not copied to browser storage.</p></section>;
}

function subscribeCredential(change:()=>void) {
  window.addEventListener('greenloop-auth-change',change);
  window.addEventListener('storage',change);
  return ()=>{window.removeEventListener('greenloop-auth-change',change);window.removeEventListener('storage',change);};
}
type InitialSelection={initialProposal?:string;initialRevision?:number;initialOwnerDraft?:string;ownerFiles?:boolean;agentDraftRead?:boolean};
export default function MarketingWorkspace(props:InitialSelection) {
  const token=useSyncExternalStore(subscribeCredential,getToken,()=>null);
  // Use an opaque mount key, not the bearer token. Deep links belong only to the initial session.
  const [identity,setIdentity]=useState({token,version:token?1:0});
  if(token!==identity.token)setIdentity({token,version:identity.version+1});
  useEffect(()=>{
    if(identity.version<2)return;
    const url=new URL(window.location.href);url.searchParams.delete('proposal');url.searchParams.delete('revision');url.searchParams.delete('ownerDraft');window.history.replaceState(null,'',url);
  },[identity.version]);
  return token?<SessionWorkspace key={identity.version} token={token} ownerFiles={props.ownerFiles} agentDraftRead={props.agentDraftRead} {...(identity.version===1?props:{})}/>:<p>Sign in to access Marketing.</p>;
}

// A changed read key hides the old value during render, before effect cleanup runs.
function useRead<T>(token:string,path:string,refresh=0) {
  const key=refresh+':'+path;
  const [result,setResult]=useState<{key:string;data?:T;error?:string}|null>(null);
  useEffect(()=>{
    if(!path)return;
    const controller=new AbortController();
    marketingRequest<T>(token,path,{signal:controller.signal}).then(data=>{
      if(!controller.signal.aborted)setResult({key,data});
    }).catch(e=>{if(!controller.signal.aborted)setResult({key,error:e instanceof Error?e.message:'Marketing read failed'});});
    return ()=>controller.abort();
  },[token,path,key]);
  return result?.key===key?result:null;
}

function SessionWorkspace({token,initialProposal='',initialRevision=0,ownerFiles=false,agentDraftRead=false,initialOwnerDraft=''}:{token:string}&InitialSelection) {
  const [privateView,setPrivateView]=useState(!!initialOwnerDraft||!initialProposal);
  const [draftLink,setDraftLink]=useState(initialOwnerDraft);
  const [attemptedDrafts]=useState(()=>new Set<string>());
  const [selected,setSelected]=useState(initialProposal),[revision,setRevision]=useState(initialRevision);
  const [offset,setOffset]=useState(0),[sector,setSector]=useState('all'),[reviewFilter,setReviewFilter]=useState('all');
  const [refresh,setRefresh]=useState(0);
  const access=useRead<MarketingCapabilities>(token,'capabilities',refresh);
  const caps=access?.data;
  const allowed=caps?.enabled===true && caps.send_authorized===false && caps.capabilities?.includes('marketing.read');
  const canUpload=ownerFiles && caps?.enabled===true && caps.send_authorized===false && caps.capabilities.includes('marketing.owner.upload');
  const ownerTab=canUpload || agentDraftRead && caps?.enabled===true && caps.send_authorized===false && caps.capabilities.includes('marketing.owner.drafts.read');
  const showFiles=ownerTab && privateView;
  const list=useRead<{items:MarketingSummary[]}>(token,allowed&&!showFiles?'proposals?limit=50&offset='+offset:'',refresh);
  const items=Array.isArray(list?.data?.items)?list.data.items:[];
  let error=access?.error||list?.error;
  if(access&&!allowed)error=error||'Marketing access is unavailable';
  if(list&&!Array.isArray(list.data?.items))error=error||'Unexpected proposal list';
  if(!error)try{items.forEach(assertDraftOnly);}catch{error='Unexpected Marketing state';}
  const loading=!error&&(!access||!list);
  const choose=(id:string,rev=0)=>{setSelected(id);setRevision(rev);const url=new URL(window.location.href);url.searchParams.set('proposal',id);if(rev)url.searchParams.set('revision',String(rev));else url.searchParams.delete('revision');window.history.replaceState(null,'',url);};
  const filtered=items.filter(item=>(sector==='all'||item.sector===sector)&&(reviewFilter==='all'||item.owner_review_status===reviewFilter));
  const switchView=(files:boolean)=>{
    setPrivateView(files);setDraftLink('');setSelected('');setRevision(0);
    const url=new URL(window.location.href);for(const key of ['proposal','revision','ownerDraft'])url.searchParams.delete(key);window.history.replaceState(null,'',url);
  };
  if(showFiles)return <OwnerDocumentDrafts canUpload={!!canUpload} token={token} initialId={draftLink} attempted={attemptedDrafts} onProposals={()=>switchView(false)}/>;
  return <div className={styles.root}>
    <WorkspaceHeader><h1>{showFiles?'Marketing drafts':'Marketing proposals'}</h1><span className={styles.badge}>Drafts · sending unavailable</span></WorkspaceHeader>
    {ownerTab&&<nav aria-label="Marketing views" className={styles.views}>{['Private drafts','Marketing proposals'].map((name,i)=><button type="button" key={name}
      aria-pressed={privateView===(i===0)} onClick={()=>{if(privateView!==(i===0))switchView(i===0);}}>{name}</button>)}</nav>}
    <div className={styles.notice}><strong>Separate Marketing workspace</strong><p>Records and immutable revisions come from the dedicated Marketing API. Morten reviews each draft and can request changes, reject it or approve preparation. This screen has no send action.</p>{caps&&<small>Marketing role: {caps.role}</small>}</div>
    {error&&<p role="alert" className={styles.notice}>{error}</p>}
    <div className={styles.toolbar}><button onClick={()=>setRefresh(x=>x+1)} disabled={loading}>Refresh records</button>
      <label>Sector on this page<select value={sector} onChange={e=>setSector(e.target.value)}><option value="all">All sectors</option>{[...new Set(items.map(i=>i.sector))].map(s=><option key={s}>{s}</option>)}</select></label>
      <label>Owner status on this page<select value={reviewFilter} onChange={e=>setReviewFilter(e.target.value)}>{['all','PENDING','CHANGES_REQUESTED','REJECTED','APPROVED_FOR_PREPARATION'].map(v=><option key={v} value={v}>{v==='all'?'All review states':v}</option>)}</select></label>
      <button disabled={offset===0||loading} onClick={()=>setOffset(x=>Math.max(0,x-50))}>Previous page</button><button disabled={items.length<50||loading} onClick={()=>setOffset(x=>x+50)}>Next page</button>
    </div>
    {loading?<p role="status">Loading authorized Marketing records…</p>:!error&&caps&&<div className={styles.split}>
      <section className={styles.list} aria-label="Persistent Marketing proposals"><h2>Proposals · {filtered.length}</h2><small>Page {offset/50+1} · up to 50 records</small>{!filtered.length&&<p>No records match this page.</p>}{filtered.map(item=><button key={item.proposal_id} aria-pressed={selected===item.proposal_id} onClick={()=>choose(item.proposal_id)}><strong>{item.company.name}</strong><small>{item.lead_id} · {item.sector}</small><span>Revision {item.revision} · drafted</span><small>Owner: {item.owner_review_status}</small>{item.synthetic_fixture&&<span className={styles.badge}>SYNTHETIC FIXTURE</span>}</button>)}</section>
      <article className={styles.detail} aria-label="Persistent proposal details">
        {selected?<ProposalDetail key={selected} token={token} id={selected} revision={revision} caps={caps} choose={r=>choose(selected,r)} refresh={()=>setRefresh(x=>x+1)}/>:<p>Select a proposal to inspect its evidence and review history.</p>}
      </article>
    </div>}
  </div>;
}

const historyLimit=10;
function ProposalDetail({token,id,revision,caps,choose,refresh}:{token:string;id:string;revision:number;caps:MarketingCapabilities;choose:(r:number)=>void;refresh:()=>void}) {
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
  if(detail.proposal_id!==id || detail.current?.proposal_id!==id || detail.current.revision!==detail.revision || detail.current.content_sha256!==detail.content_sha256 ||
    !current || current.proposal_id!==id || current.revision!==(revision||detail.revision) || !current.content?.email?.html || !current.content.email.body)
    return <p role="alert">Revision binding or email content is incomplete.</p>;
  const page=history.pagination;
  const streams=['revisions','events','owner_reviews'] as const;
  if(page?.offset!==offset || page.limit!==historyLimit ||
    !streams.every(k=>Array.isArray(history[k]) && history[k].length<=historyLimit && history[k].every(r=>r.proposal_id===id) && typeof page.has_more?.[k]==='boolean') ||
    page.next_offset!==(streams.some(k=>page.has_more[k])?offset+page.limit:null) ||
    history.revisions.some(r=>r.revision===current.revision && r.content_sha256!==current.content_sha256))
    return <p role="alert">Unexpected Marketing history page. Refresh records before review.</p>;
  const numbers=[...new Set([detail.revision,current.revision,...history.revisions.map(r=>r.revision)])];
  return <>
    <span className={styles.badge}>{current.content.synthetic_fixture?'SYNTHETIC FIXTURE · ':''}{current.content.proposal_type} · drafted</span><h2>{current.content.company.name}</h2>
    <label>Immutable revision<select value={current.revision} onChange={e=>choose(Number(e.target.value))}>{numbers.map(n=><option key={n} value={n}>Revision {n}{n===detail.revision?' · current':''}</option>)}</select></label>
    <p>{current.created_at} · Task {current.task_id??'unavailable'}</p><code>{current.content_sha256}</code>
    <p>Current owner state: <strong>{detail.owner_review_status}</strong></p>
    {historical&&<div className={styles.notice}>Historical immutable content. Current review states above refer to revision {detail.revision}; events below show their exact revision bindings.</div>}
    <MarketingRevisionContent content={current.content}/>
    {caps.capabilities.includes('marketing.contact.read')&&<div key={current.revision}>
      <PrivateContact token={token} proposalId={id} revision={current.revision} expectedHash={current.content.contact.email_sha256}/>
      <MarketingStoredPdf token={token} proposalId={id} revision={current.revision} sha256={current.content.pdf.sha256} size={current.content.pdf.size_bytes}/>
    </div>}
    <section><h3>Proposal history · page {offset/historyLimit+1}</h3>
      <button disabled={!offset} onClick={()=>setOffset(offset-historyLimit)}>Previous history page</button>
      <button disabled={page.next_offset===null} onClick={()=>{if(page.next_offset!==null)setOffset(page.next_offset);}}>Next history page</button>
    </section>
    <EventHistory events={history.events}/><EventHistory events={history.owner_reviews} owner/>
    <MarketingOwnerReview key={current.revision+':'+detail.state_version} token={token} context={detail} allowed={caps.capabilities.includes('marketing.owner.review')} current={!historical} onSaved={refresh}/>
  </>;
}
