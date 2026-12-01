'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {WorkspaceHeader} from '@/components/crm/WorkspaceHeader';
import {marketingRequest,assertDraftOnly,type MarketingSummary,type MarketingDetail,type MarketingCapabilities,type MarketingEvent} from '@/lib/marketingApi';
import MarketingRevisionContent from './MarketingRevisionContent';
import MarketingStoredPdf from './MarketingStoredPdf';
import MarketingOwnerReview from './MarketingOwnerReview';
import styles from './MarketingWorkspace.module.css';

function EventHistory({events,owner=false}:{events:MarketingEvent[];owner?:boolean}) {
  return <section><h3>{owner?'Owner decisions & change requests':'Mike review & correction history'}</h3>
    {!events.length ? <p>{owner?'No owner decision recorded.':'No Mike review observation recorded. No review success is implied.'}</p> : <ol>{events.map(event=><li key={`${event.state_version}:${event.id}`}><strong>{event.verdict || event.decision} · revision {event.revision}</strong><p className={styles.email}>{event.comments}</p><small>{event.created_at} · state {event.state_version}</small><details><summary>Exact revision and observation binding</summary><p>Content SHA-256: {event.content_sha256}</p>{!owner && <><p>Source: {event.review_source || 'trusted_bridge_observation'}. This is the authenticated bridge’s recorded observation, not a Mike login.</p><p>GitHub comment: {event.evidence?.github_comment_id}</p><p>Body SHA-256: {event.evidence?.body_sha256}</p><p>Observation SHA-256: {event.evidence?.observation_sha256}</p></>}</details></li>)}</ol>}
  </section>;
}
function PrivateContact({proposalId,revision,expectedHash}:{proposalId:string;revision:number;expectedHash:string}) {
  const [email,setEmail]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const active=useRef<AbortController|null>(null);useEffect(()=>()=>active.current?.abort(),[]);
  return <section><h3>Private business email</h3>{email?<p>{email}</p>:<button disabled={busy} onClick={async()=>{const controller=new AbortController();active.current=controller;setBusy(true);setError('');try{const result=await marketingRequest<{professional_email:string;email_sha256:string}>(`proposals/${proposalId}/revisions/${revision}/contact`,{signal:controller.signal});if(result.email_sha256!==expectedHash)throw Error('Contact binding mismatch');if(!controller.signal.aborted)setEmail(result.professional_email);}catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Contact access failed');}finally{if(!controller.signal.aborted)setBusy(false);}}}>{busy?'Loading…':'Reveal authorized business email'}</button>}{error&&<p role="alert">{error}</p>}<p>Read separately using your Marketing contact capability. Not copied to browser storage.</p></section>;
}
export default function MarketingWorkspace({initialProposal='',initialRevision=0}:{initialProposal?:string;initialRevision?:number}) {
  const [caps,setCaps]=useState<MarketingCapabilities|null>(null),[items,setItems]=useState<MarketingSummary[]>([]);
  const [selected,setSelected]=useState(initialProposal),[revision,setRevision]=useState(initialRevision),[detail,setDetail]=useState<MarketingDetail|null>(null);
  const [offset,setOffset]=useState(0),[sector,setSector]=useState('all'),[reviewFilter,setReviewFilter]=useState('all');
  const [error,setError]=useState(''),[loading,setLoading]=useState(true),[detailLoading,setDetailLoading]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const detailAbort=useRef<AbortController|null>(null);
  useEffect(()=>{
    const controller=new AbortController();setLoading(true);setError('');setCaps(null);setItems([]);
    Promise.all([marketingRequest<MarketingCapabilities>('capabilities',{signal:controller.signal}),marketingRequest<{items:MarketingSummary[]}>('proposals?limit=50&offset='+offset,{signal:controller.signal})]).then(([capability,list])=>{
      if(capability.enabled!==true || capability.send_authorized!==false || !capability.capabilities.includes('marketing.read') || !Array.isArray(list.items))throw Error('Marketing access is unavailable');
      list.items.forEach(assertDraftOnly);if(controller.signal.aborted)return;setCaps(capability);setItems(list.items);
    }).catch(e=>{if(!controller.signal.aborted){setError(e.message);setDetail(null);}}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[offset,refresh]);
  const loadDetail=useCallback(async()=>{
    detailAbort.current?.abort();if(!selected || !caps)return;
    const controller=new AbortController();detailAbort.current=controller;setDetailLoading(true);setDetail(null);
    try{const result=await marketingRequest<MarketingDetail>(`proposals/${selected}`,{signal:controller.signal});assertDraftOnly(result);if(!result.current || result.current.content_sha256!==result.content_sha256)throw Error('Current revision binding mismatch');if(!controller.signal.aborted){setDetail(result);setError('');}}
    catch(e){if(!controller.signal.aborted){setError(e instanceof Error?e.message:'Unable to read proposal');throw e;}}
    finally{if(!controller.signal.aborted)setDetailLoading(false);}
  },[selected,caps]);
  useEffect(()=>{void loadDetail().catch(()=>{});return()=>detailAbort.current?.abort();},[loadDetail]);
  const choose=(id:string,rev=0)=>{if(id!==selected)setDetail(null);setSelected(id);setRevision(rev);setError('');const url=new URL(window.location.href);url.searchParams.set('proposal',id);if(rev)url.searchParams.set('revision',String(rev));else url.searchParams.delete('revision');window.history.replaceState(null,'',url);};
  const current=detail?.revisions.find(r=>r.revision===(revision||detail.revision));
  const filtered=items.filter(item=>(sector==='all'||item.sector===sector)&&(reviewFilter==='all'||item.owner_review_status===reviewFilter));
  const onSaved=async()=>{await loadDetail();const list=await marketingRequest<{items:MarketingSummary[]}>('proposals?limit=50&offset='+offset);list.items.forEach(assertDraftOnly);setItems(list.items);};
  return <div className={styles.root}>
    <WorkspaceHeader><h1>Marketing proposals</h1><span className={styles.badge}>Drafts · sending unavailable</span></WorkspaceHeader>
    <div className={styles.notice}><strong>Separate Marketing workspace</strong><p>Records and immutable revisions come from the dedicated Marketing API. Morten reviews each draft and can request changes, reject it or approve preparation. This screen has no send action.</p>{caps&&<small>Marketing role: {caps.role}</small>}</div>
    {error&&<p role="alert" className={styles.notice}>{error}</p>}
    <div className={styles.toolbar}><button onClick={()=>setRefresh(x=>x+1)} disabled={loading}>Refresh records</button>
      <label>Sector on this page<select value={sector} onChange={e=>setSector(e.target.value)}><option value="all">All sectors</option>{[...new Set(items.map(i=>i.sector))].map(s=><option key={s}>{s}</option>)}</select></label>
      <label>Owner status on this page<select value={reviewFilter} onChange={e=>setReviewFilter(e.target.value)}>{['all','PENDING','CHANGES_REQUESTED','REJECTED','APPROVED_FOR_PREPARATION'].map(v=><option key={v} value={v}>{v==='all'?'All review states':v}</option>)}</select></label>
      <button disabled={offset===0||loading} onClick={()=>setOffset(x=>Math.max(0,x-50))}>Previous page</button><button disabled={items.length<50||loading} onClick={()=>setOffset(x=>x+50)}>Next page</button>
    </div>
    {loading?<p role="status">Loading authorized Marketing records…</p>:caps&&<div className={styles.split}>
      <section className={styles.list} aria-label="Persistent Marketing proposals"><h2>Proposals · {filtered.length}</h2><small>Page {offset/50+1} · up to 50 records</small>{!filtered.length&&<p>No records match this page.</p>}{filtered.map(item=><button key={item.proposal_id} aria-pressed={selected===item.proposal_id} onClick={()=>choose(item.proposal_id)}><strong>{item.company.name}</strong><small>{item.lead_id} · {item.sector}</small><span>Revision {item.revision} · drafted</span><small>Owner: {item.owner_review_status}</small>{item.synthetic_fixture&&<span className={styles.badge}>SYNTHETIC FIXTURE</span>}</button>)}</section>
      <article className={styles.detail} aria-label="Persistent proposal details">
        {detailLoading?<p role="status">Loading immutable revisions…</p>:!detail?<p>Select a proposal to inspect its evidence and review history.</p>:!current?<p role="alert">The requested revision is not present. <button onClick={()=>choose(selected)}>View latest revision</button></p>:<>
          <span className={styles.badge}>{current.content.synthetic_fixture?'SYNTHETIC FIXTURE · ':''}{current.content.proposal_type} · drafted</span><h2>{current.content.company.name}</h2>
          <label>Immutable revision<select value={current.revision} onChange={e=>choose(selected,Number(e.target.value))}>{detail.revisions.map(r=><option key={r.revision} value={r.revision}>Revision {r.revision}{r.revision===detail.revision?' · current':''}</option>)}</select></label>
          <p>{current.created_at} · Task {current.task_id}</p><code>{current.content_sha256}</code>
          <p>Current owner state: <strong>{detail.owner_review_status}</strong></p>
          {current.revision!==detail.revision&&<div className={styles.notice}>Historical immutable content. Current review states above refer to revision {detail.revision}; events below show their exact revision bindings.</div>}
          <MarketingRevisionContent content={current.content}/>
          {caps.capabilities.includes('marketing.contact.read')?<PrivateContact key={`${selected}:${current.revision}`} proposalId={selected} revision={current.revision} expectedHash={current.content.contact.email_sha256}/>:<section><h3>Private business email</h3><p>Your Marketing role cannot read private contact details.</p></section>}
          <MarketingStoredPdf key={`${selected}:${current.revision}:${current.content.pdf.sha256}`} proposalId={selected} revision={current.revision} sha256={current.content.pdf.sha256} size={current.content.pdf.size_bytes}/>
          {detail.reviews.length>0&&<EventHistory events={detail.reviews}/>}<EventHistory events={detail.owner_reviews} owner/>
          <MarketingOwnerReview key={`${selected}:${current.revision}:${detail.state_version}`} context={detail} allowed={caps.capabilities.includes('marketing.owner.review')} current={current.revision===detail.revision} onSaved={onSaved}/>
        </>}
      </article>
    </div>}
  </div>;
}
