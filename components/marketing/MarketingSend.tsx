'use client';
// Sending a proposal to the prospect (owner decision 2026-12-06): Aprobar → the Mac attaches the verified work
// email → green Enviar with a confirmation naming recipient and company. The API re-checks everything on send:
// opt-outs (baja), one send per company, the Recycling outreach list and 20 sends a day.
import {useCallback,useEffect,useRef,useState} from 'react';
import {Check,Send,X,Ban} from 'lucide-react';
import {marketingRequest} from '@/lib/marketingApi';

type SendRow={status:'awaiting_recipient'|'ready'|'sending'|'sent'|'failed'|'cancelled';revision:number;domain:string;recipient_name:string|null;email:string|null;sent_at:string|null;error:string|null};
const reasons:Record<string,[string,string]>={
  COMPANY_ALREADY_CONTACTED:['Ya se ha enviado una propuesta a esta empresa.','A proposal was already sent to this company.'],
  COMPANY_OPTED_OUT:['Esta empresa pidió la baja.','This company opted out.'],OPTED_OUT:['Este contacto pidió la baja.','This contact opted out.'],
  ALREADY_CONTACTED_BY_RECYCLING:['Este contacto ya está en la campaña de Recycling.','This contact is already in Recycling outreach.'],
  DAILY_SEND_LIMIT:['Límite de 20 envíos por hoy alcanzado.','Daily limit of 20 sends reached.'],
  REVISION_CHANGED:['La propuesta ha cambiado. Apruébala de nuevo.','The proposal changed. Approve it again.'],
  RECIPIENT_UNKNOWN:['Esta propuesta no tiene un contacto verificado.','This proposal has no verified contact.'],
  SEND_FAILED:['El envío ha fallado. No se ha enviado nada; puedes reintentarlo.','Sending failed. Nothing was sent; you can retry.'],
};
const say=(e:unknown,es:boolean)=>{const m=e instanceof Error?e.message:'';const k=Object.keys(reasons).find(k=>m.includes(k));return k?reasons[k][es?0:1]:(es?'No se ha podido confirmar. Actualiza e inténtalo de nuevo.':'Not confirmed. Refresh and try again.');};

export default function SendControl({token,proposalId,revision,company,es}:{token:string;proposalId:string;revision:number;company:string;es:boolean}){
  const [row,setRow]=useState<SendRow|null>(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState('');
  const alive=useRef(true);useEffect(()=>()=>{alive.current=false;},[]);
  const load=useCallback(async()=>{try{const r=await marketingRequest<{send:SendRow|null}>(token,`proposals/${proposalId}/send`,{signal:new AbortController().signal});if(alive.current)setRow(r.send);}catch{}},[token,proposalId]);
  useEffect(()=>{void load();},[load]);
  // While the Mac looks up the address, check again every 20 seconds.
  useEffect(()=>{if(row?.status!=='awaiting_recipient')return;const t=setInterval(()=>void load(),20000);return ()=>clearInterval(t);},[row?.status,load]);
  const act=async(route:string,body:object,confirmText?:string)=>{
    if(confirmText && !window.confirm(confirmText))return;
    setBusy(true);setMsg('');
    try{const r=await marketingRequest<{send?:SendRow}>(token,`proposals/${proposalId}/${route}`,{signal:new AbortController().signal,body});if(alive.current&&r.send)setRow(r.send);}
    catch(e){if(alive.current)setMsg(say(e,es));}finally{if(alive.current)setBusy(false);}
  };
  const optOut=async()=>{
    const v=row?.email||row?.domain;if(!v)return;
    if(!window.confirm(es?`¿Registrar la baja de ${v}? No se le volverá a escribir.`:`Record opt-out for ${v}? They will not be emailed again.`))return;
    setBusy(true);try{await marketingRequest(token,'opt-outs',{signal:new AbortController().signal,body:{value:v,reason:'baja'}});await load();setMsg(es?'Baja registrada.':'Opt-out recorded.');}
    catch(e){setMsg(say(e,es));}finally{setBusy(false);}
  };
  const btn='inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold disabled:opacity-50';
  const stale=row && row.revision!==revision && ['awaiting_recipient','ready'].includes(row.status);
  company=company||row?.domain||'';
  const who=row?.email?`${row.recipient_name?row.recipient_name+' ':''}<${row.email}>`:'';
  let body;
  if(row?.status==='sent'||row?.status==='sending')body=<>
    <span className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--gl-green-soft,#E7F2EC)] px-4 text-sm font-bold text-[var(--gl-green-deep)]"><Check size={16} aria-hidden="true"/>
      {(es?'Enviado a ':'Sent to ')+who}{row.sent_at?' · '+new Date(row.sent_at).toLocaleString(es?'es-ES':'en-GB',{dateStyle:'short',timeStyle:'short'}):''}</span>
    <button type="button" disabled={busy} onClick={()=>void optOut()} className={btn+' border border-[var(--gl-hairline)] bg-white text-[var(--gl-ink)]'}><Ban size={16} aria-hidden="true"/>{es?'Registrar baja':'Record opt-out'}</button></>;
  else if(row?.status==='ready' && !stale)body=<>
    <button type="button" disabled={busy} onClick={()=>void act('send',{revision,confirm_email:row.email},
      es?`¿Enviar esta propuesta ahora?\n\nPara: ${who}\nEmpresa: ${company}\nDesde: morten@greenloopapp.com, con el PDF adjunto.\n\nNo se podrá deshacer.`
        :`Send this proposal now?\n\nTo: ${who}\nCompany: ${company}\nFrom: morten@greenloopapp.com, with the PDF attached.\n\nThis cannot be undone.`)}
      className={btn+' bg-[var(--gl-green)] text-white'}><Send size={16} aria-hidden="true"/>{busy?(es?'Enviando…':'Sending…'):(es?'Enviar':'Send')}</button>
    <small className="self-center text-[var(--gl-ink-muted)]">{(es?'Para: ':'To: ')+who}</small>
    <button type="button" disabled={busy} onClick={()=>void act('cancel-send',{})} className={btn+' border border-[var(--gl-hairline)] bg-white text-[var(--gl-ink)]'}><X size={16} aria-hidden="true"/>{es?'Cancelar':'Cancel'}</button></>;
  else if(row?.status==='awaiting_recipient' && !stale)body=<>
    <span className="inline-flex min-h-11 items-center rounded-lg border border-[var(--gl-hairline)] px-4 text-sm text-[var(--gl-ink-muted)]">{es?'Aprobada · esperando email verificado…':'Approved · waiting for verified email…'}</span>
    <button type="button" disabled={busy} onClick={()=>void act('cancel-send',{})} className={btn+' border border-[var(--gl-hairline)] bg-white text-[var(--gl-ink)]'}><X size={16} aria-hidden="true"/>{es?'Cancelar':'Cancel'}</button></>;
  else body=<button type="button" disabled={busy} onClick={()=>void act('approve-send',{revision})}
      className={btn+' bg-[var(--gl-green)] text-white'}><Check size={16} aria-hidden="true"/>{row?.status==='failed'?(es?'Reintentar envío':'Retry sending'):(es?'Aprobar para enviar':'Approve for sending')}</button>;
  return <span className="inline-flex flex-wrap items-start gap-2">{body}{msg&&<small role="alert" className="w-full text-red-700">{msg}</small>}</span>;
}
