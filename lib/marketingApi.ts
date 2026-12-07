import { getToken } from '@/lib/auth';
import type {FilingQueue} from './marketingQueue';
type EligibleContent = {
  internal_only?:false;
  lead_id:string; company:{name:string;domain:string};sector:string;proposal_type:'INITIAL'|'FOLLOW_UP';commercial_stage:string;synthetic_fixture:boolean;
  contact:{recipient_ref:string|null;display_name:string|null;decision_role:string|null;email_sha256:string|null;observed_at?:string|null;verified_at:string|null;verification_evidence_sha256:string|null;affiliation_verified:boolean;decision_role_verified:boolean;suppression_clear:boolean;dedupe_clear:boolean}|null;
  evidence:Array<{source_id:string;url:string;fact:string;retrieved_at:string}>;
  email:{subject:string|null;body:string|null;html:string|null}|null;
  pdf:{filename:string;content_type:string;size_bytes:number;sha256:string};
  templates:{manifest_sha256:string;playbook_sha256:string;assets:Array<{id:string;sha256:string}>};
  stage_history:Array<{stage:string;actor:string;receipt_sha256:string;input_sha256:string;output_sha256:string}>;
  original_initial:{proposal_id:string;revision:number;content_sha256:string}|null;
  follow_up_evidence:{kind:string;source_ref:string;source_sha256:string;observed_at:string|null}|null;
  packet_sha256:string;review_manifest_sha256:string;
};
type InternalContent = Pick<EligibleContent,'lead_id'|'company'|'sector'|'proposal_type'|'synthetic_fixture'|'pdf'> & {
  internal_only:true;
  contact:{display_name:string|null;decision_role:string|null;observed_at?:string|null;verified_at:string|null;recipient_ref?:string;email_status?:string|null}|null;
  email:{subject:string;body:string;html?:never}|null;email_text?:string;email_sha256:string;
  evidence:{url:string;fact:string;retrieved_at:string};template_sha256:string;playbook_sha256:string;stage_receipts:Record<string,string>;
};
export type MarketingContent = EligibleContent|InternalContent;
function checkSession(token:string,signal:AbortSignal) {
  signal.throwIfAborted();
  if(token !== getToken()) throw new DOMException('Marketing session changed','AbortError');
}
export async function marketingRequest<T>(token:string,path:string,options:{body?:unknown;signal:AbortSignal}):Promise<T> {
  checkSession(token,options.signal);
  const response = await fetch(`/api/marketing/${path}`,{method:options.body === undefined ? 'GET':'POST',headers:{Authorization:`Bearer ${token}`,...(options.body === undefined ? {}:{'Content-Type':'application/json'})},body:options.body === undefined ? undefined:JSON.stringify(options.body),signal:options.signal,cache:'no-store'});
  const value = await response.json();
  checkSession(token,options.signal);
  if(!response.ok) throw Object.assign(new Error(typeof value?.error === 'string' ? value.error : `Marketing request failed (${response.status})`),{status:response.status});
  return value as T;
}
export async function marketingPdf(token:string,path:string,signal:AbortSignal):Promise<ArrayBuffer> {
  checkSession(token,signal);
  const response=await fetch(`/api/marketing/${path}`,{headers:{Authorization:`Bearer ${token}`},cache:'no-store',signal});
  if(!response.ok) throw Error(`PDF access failed (${response.status})`);
  const bytes=await response.arrayBuffer();checkSession(token,signal);return bytes;
}
export type MarketingState = {proposal_id:string;revision:number;content_sha256:string;state_version:number;status:'drafted';mike_verdict:string|null;owner_review_status:string;send_authorized:false;internal_only?:boolean;queue_state?:FilingQueue;campaign?:string};
export type MarketingSummary = MarketingState & {lead_id:string;company:{name:string;domain:string};sector:string;commercial_stage:string;synthetic_fixture:boolean;
  recipient?:{display_name:string;decision_role:string;verified_at:string}|null;email_subject?:string|null;
  proposal_type?:MarketingContent['proposal_type'];created_at?:string;updated_at?:string;from_dashboard_request?:boolean};
export type MarketingRevision = {proposal_id:string;revision:number;task_id:string|null;content_sha256:string;packet_sha256:string;review_manifest_sha256:string;content:MarketingContent;created_at:string};
export type MarketingEvent = {id:string;proposal_id:string;revision:number;content_sha256:string;state_version:number;comments:string;created_at:string;verdict?:string;decision?:string;review_source?:string;evidence?:{github_comment_id:string;body_sha256:string;observation_sha256:string}};
export type MarketingDetail = MarketingState & {recipient?:MarketingSummary['recipient'];current:MarketingRevision};
export type MarketingHistory = {
  revisions:Omit<MarketingRevision,'content'>[];events:MarketingEvent[];owner_reviews:MarketingEvent[];
  pagination:{offset:number;limit:number;next_offset:number|null;has_more:Record<'revisions'|'events'|'owner_reviews',boolean>};
};
export type MarketingCapabilities = {enabled:true;user_id:string;role:string;capabilities:string[];sectors?:string[];send_authorized:false};
export function assertDraftOnly(value:{status:string;send_authorized:boolean}) {if(value.status !== 'drafted' || value.send_authorized !== false) throw Error('Unexpected Marketing state. Review controls are unavailable.');}
