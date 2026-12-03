import {draftId,exactKeys} from './marketingOwnerDraft.ts';

export type BatchRow={turn_id:string;campaign:string;domains:string[];max_drafts:number;pool_sha256:string;scope_sha256:string;status:'pending'|'confirmed'};
const fields=['turn_id','campaign','domains','max_drafts','pool_sha256','scope_sha256','status'];
const domain=/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
export const batchTurn=(v:unknown):v is string=>typeof v==='string' && draftId.test(v);
export const batchHash=(v:unknown):v is string=>typeof v==='string' && /^[0-9a-f]{64}$/.test(v);
export function batchRow(v:unknown):v is BatchRow {
  if(!exactKeys(v,fields))return false;
  const r=v as BatchRow;
  return batchTurn(r.turn_id)&&typeof r.campaign==='string'&&r.campaign.length>0&&r.campaign.length<=100&&r.campaign.trim()===r.campaign&&!/[\p{Cc}\p{Cf}\p{Cs}]/u.test(r.campaign)
    &&Array.isArray(r.domains)&&r.domains.length>0&&r.domains.length<=30&&r.domains.every(d=>typeof d==='string'&&d.length<=253&&domain.test(d))
    &&new Set(r.domains).size===r.domains.length
    &&Number.isSafeInteger(r.max_drafts)&&r.max_drafts>0&&r.max_drafts<=10&&batchHash(r.pool_sha256)&&batchHash(r.scope_sha256)
    &&(r.status==='pending'||r.status==='confirmed');
}
export function batchList(v:unknown):v is {items:BatchRow[]} {
  if(!exactKeys(v,['items']))return false;
  const {items}=v as {items:unknown};
  return Array.isArray(items)&&items.every(batchRow)&&new Set(items.map(r=>r.turn_id)).size===items.length;
}
export function confirmedScope(before:BatchRow,receipt:unknown):receipt is BatchRow {
  return batchRow(receipt)&&receipt.status==='confirmed'&&before.turn_id===receipt.turn_id&&before.campaign===receipt.campaign
    &&before.max_drafts===receipt.max_drafts&&before.pool_sha256===receipt.pool_sha256&&before.scope_sha256===receipt.scope_sha256
    &&before.domains.length===receipt.domains.length&&before.domains.every((domain,i)=>domain===receipt.domains[i]);
}
