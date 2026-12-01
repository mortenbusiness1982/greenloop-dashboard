import { getToken } from '@/lib/auth';
export type MarketingContent = {
  lead_id:string; company:{name:string;domain:string};sector:string;proposal_type:'INITIAL'|'FOLLOW_UP';commercial_stage:string;synthetic_fixture:boolean;
  contact:{recipient_ref:string;display_name:string;decision_role:string;email_sha256:string;verified_at:string;verification_evidence_sha256:string;affiliation_verified:boolean;decision_role_verified:boolean;suppression_clear:boolean;dedupe_clear:boolean};
  evidence:Array<{source_id:string;url:string;fact:string;retrieved_at:string}>;
  email:{subject:string;body:string;html:string};
  pdf:{filename:string;content_type:string;size_bytes:number;sha256:string};
  templates:{manifest_sha256:string;playbook_sha256:string;assets:Array<{id:string;sha256:string}>};
  stage_history:Array<{stage:string;actor:string;receipt_sha256:string;input_sha256:string;output_sha256:string}>;
  original_initial:{proposal_id:string;revision:number;content_sha256:string}|null;
  follow_up_evidence:{kind:string;source_ref:string;source_sha256:string;observed_at:string}|null;
  packet_sha256:string;review_manifest_sha256:string;
};
export async function marketingRequest<T>(path:string,options:{body?:unknown;signal?:AbortSignal}={}):Promise<T> {
  const token = getToken(); if(!token) throw Error('Sign in to access Marketing.');
  const response = await fetch(`/api/marketing/${path}`,{method:options.body === undefined ? 'GET':'POST',headers:{Authorization:`Bearer ${token}`,...(options.body === undefined ? {}:{'Content-Type':'application/json'})},body:options.body === undefined ? undefined:JSON.stringify(options.body),signal:options.signal,cache:'no-store'});
  const value = await response.json();
  if(!response.ok) throw Object.assign(new Error(typeof value?.error === 'string' ? value.error : `Marketing request failed (${response.status})`),{status:response.status});
  return value as T;
}
export async function marketingPdf(path:string,signal:AbortSignal):Promise<ArrayBuffer> {
  const token=getToken();if(!token) throw Error('Sign in to access Marketing.');
  const response=await fetch(`/api/marketing/${path}`,{headers:{Authorization:`Bearer ${token}`},cache:'no-store',signal});
  if(!response.ok) throw Error(`PDF access failed (${response.status})`);
  return response.arrayBuffer();
}
export type MarketingState = {proposal_id:string;revision:number;content_sha256:string;state_version:number;status:'drafted';mike_verdict:string|null;owner_review_status:string;send_authorized:false};
export type MarketingSummary = MarketingState & {lead_id:string;company:{name:string;domain:string};sector:string;commercial_stage:string;synthetic_fixture:boolean};
export type MarketingRevision = {proposal_id:string;revision:number;task_id:string;content_sha256:string;packet_sha256:string;review_manifest_sha256:string;content:MarketingContent;created_at:string};
export type MarketingEvent = {id:string;revision:number;content_sha256:string;state_version:number;comments:string;created_at:string;verdict?:string;decision?:string;review_source?:string;bridge_user_id?:string;owner_user_id?:string;evidence?:{github_comment_id:string;body_sha256:string;observation_sha256:string}};
export type MarketingDetail = MarketingState & {current:MarketingRevision;revisions:MarketingRevision[];reviews:MarketingEvent[];owner_reviews:MarketingEvent[]};
export type MarketingCapabilities = {enabled:true;user_id:string;role:string;capabilities:string[];send_authorized:false};
export function assertDraftOnly(value:{status:string;send_authorized:boolean}) {if(value.status !== 'drafted' || value.send_authorized !== false) throw Error('Unexpected Marketing state. Review controls are unavailable.');}
