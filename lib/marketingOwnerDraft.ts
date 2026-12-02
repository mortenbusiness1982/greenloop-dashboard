export const MAX_PACKET = 3 * 1024 * 1024;
export const MAX_PDF = 2 * 1024 * 1024;
export const draftId = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
const hex = /^[a-f\d]{64}$/;
const fields = ['draft_id','company','title','email_text','email_sha256','pdf_base64','pdf_sha256'];
export type Packet = Record<'draft_id'|'company'|'title'|'email_text'|'email_sha256'|'pdf_base64'|'pdf_sha256',string>;
export type DraftRow = Pick<Packet,'draft_id'|'company'|'title'> & {created_at:string;status:'drafted'};
export type Receipt = Pick<Packet,'draft_id'|'email_sha256'|'pdf_sha256'> & {status:'drafted';send_authorized:false};
export type DocumentDraft = DraftRow & Receipt & Pick<Packet,'email_text'>;
function requireValue(ok:unknown, message:string):asserts ok { if(!ok) throw Error(message); }
export function exactKeys(v:unknown, keys:readonly string[]) {
  return !!v && typeof v==='object' && !Array.isArray(v) && Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
}
const textField = (v:unknown,limit:number) => typeof v==='string' && v.trim().length>0 && v.length<=limit && !v.includes('\0');
const label=(s:string)=>textField(s,200) && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(s);
export function rowValid(r:DraftRow) {
  return r && typeof r.draft_id==='string' && draftId.test(r.draft_id) && label(r.company) && label(r.title)
    && r.status==='drafted' && typeof r.created_at==='string' && Number.isFinite(Date.parse(r.created_at));
}
export function receiptValid(r:Receipt,id:string) {
  return r && r.draft_id===id && r.status==='drafted' && r.send_authorized===false && hex.test(r.email_sha256) && hex.test(r.pdf_sha256);
}
export async function digest(bytes:ArrayBuffer) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function verifyEmail(text:string, expected:string) {
  requireValue(textField(text,20000) && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(text),'Invalid email text.');
  const encoded=new TextEncoder().encode(text);
  requireValue(new TextDecoder('utf-8',{ignoreBOM:true}).decode(encoded)===text && await digest(encoded.buffer)===expected,'Email SHA-256 mismatch.');
}
export async function verifyPdf(bytes:ArrayBuffer,expected:string) {
  requireValue(bytes.byteLength>=101 && bytes.byteLength<=MAX_PDF && new TextDecoder().decode(bytes.slice(0,5))==='%PDF-' &&
    new TextDecoder().decode(bytes.slice(-1024)).includes('%%EOF'), 'Invalid or oversized PDF.');
  requireValue(await digest(bytes)===expected,'PDF SHA-256 mismatch.');
}
export async function verifyPacket(value:unknown) {
  requireValue(exactKeys(value,fields),'Unexpected packet fields.');
  const p=value as Packet;
  requireValue(typeof p.draft_id==='string' && draftId.test(p.draft_id) && label(p.company) && label(p.title) &&
    typeof p.pdf_base64==='string' && p.pdf_base64.length<=4*Math.ceil(MAX_PDF/3) && hex.test(p.email_sha256) && hex.test(p.pdf_sha256),'Invalid packet values.');
  await verifyEmail(p.email_text,p.email_sha256);
  let raw:string;
  try {raw=atob(p.pdf_base64);} catch {throw Error('Invalid PDF encoding.');}
  requireValue(btoa(raw)===p.pdf_base64,'Noncanonical PDF encoding.');
  const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0)).buffer;
  await verifyPdf(bytes,p.pdf_sha256);
  return {packet:p,bytes};
}
