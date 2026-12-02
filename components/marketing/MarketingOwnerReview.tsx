'use client';
import { useLayoutEffect,useRef,useState } from 'react';
import { marketingRequest } from '@/lib/marketingApi';
import styles from './MarketingWorkspace.module.css';
export type OwnerReviewContext = {proposal_id:string;revision:number;content_sha256:string;state_version:number;owner_review_status:string};
export default function MarketingOwnerReview({token,context,allowed,current,verified,onSaved}:{token:string;context:OwnerReviewContext;allowed:boolean;current:boolean;verified:boolean;onSaved:()=>void}) {
  const pending=useRef<AbortController|null>(null);
  useLayoutEffect(()=>()=>pending.current?.abort(),[]);
  const [decision,setDecision]=useState('REQUEST_CHANGES');
  const [comments,setComments]=useState('');
  const [confirm,setConfirm]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [uncertain,setUncertain]=useState(false);
  const canApprove=verified && context.owner_review_status !== 'APPROVED_FOR_PREPARATION';
  if(!allowed) return <section><h3>Owner review</h3><p>This account has no Marketing owner-review capability.</p></section>;
  if(!current) return <section><h3>Owner review</h3><p>Historical revision — owner actions are available only on the current revision.</p></section>;
  return <section><h3>Owner review · separate from sending</h3><p>Approval records preparation approval for this exact revision. It cannot send email or authorize sending.</p>
    <p>Current owner state: <strong>{context.owner_review_status}</strong></p>
    {!canApprove && <p>{verified?'This revision already has preparation approval.':'Recipient verification is incomplete on this revision.'}</p>}
    <form onSubmit={async event=>{
      event.preventDefault(); if(busy || uncertain || !comments.trim() || (decision==='APPROVE' && !canApprove)) return;
      if(!confirm) {setConfirm(true);return;}
      if(pending.current)return;
      const controller=new AbortController();pending.current=controller;setBusy(true);setMessage('');
      const body={idempotency_key:crypto.randomUUID(),expected_state_version:context.state_version,revision:context.revision,content_sha256:context.content_sha256,decision,comments};
      try {
        await marketingRequest(token,`proposals/${context.proposal_id}/owner-reviews`,{body,signal:controller.signal});
        if(!controller.signal.aborted)onSaved();
      } catch(error) {
        if(controller.signal.aborted)return;
        const status=(error as {status?:number}).status;
        setMessage(status===409 ? 'This revision or review state changed. Refresh and inspect it before making a new decision.' : `${error instanceof Error ? error.message:'Decision failed'}. Refresh to reconcile the server state; no automatic retry was made.`);
        setUncertain(true);
      } finally {pending.current=null;if(!controller.signal.aborted)setBusy(false);}
    }}>
      <fieldset disabled={busy || uncertain}>
        <label>Decision<select aria-label="Decision" value={decision} onChange={e=>{setDecision(e.target.value);setConfirm(false);}}><option value="REQUEST_CHANGES">Request changes</option><option value="REJECT">Reject proposal</option><option value="APPROVE" disabled={!canApprove}>Approve for preparation only</option></select></label>
        <label>Owner comments<textarea aria-label="Owner comments" value={comments} maxLength={4000} rows={4} required onChange={e=>{setComments(e.target.value);setConfirm(false);}} /></label>
        {confirm && <div className={styles.notice}>Confirm <strong>{decision}</strong> for revision {context.revision}, state {context.state_version}.<br/><code>{context.content_sha256}</code><p>{comments}</p></div>}
        <button type="submit" disabled={!comments.trim() || (decision==='APPROVE' && !canApprove)}>{busy ? 'Saving…':confirm ? 'Confirm owner decision':'Review decision'}</button>
        {confirm && <button type="button" onClick={()=>setConfirm(false)}>Cancel</button>}
      </fieldset>
    </form>
    {message && <p role="status">{message}</p>}
    {uncertain && <button type="button" onClick={onSaved}>Refresh authoritative state</button>}
  </section>;
}
