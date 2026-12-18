'use client';
// Sending a proposal to the prospect (owner decision 2026-12-06): approve → the Mac attaches the verified work
// email → Enviar with a confirmation naming recipient and company. The API re-checks everything on send:
// opt-outs (baja), one send per company, the Recycling outreach list and 20 sends a day.
import {useCallback,useEffect,useRef,useState} from 'react';
import {marketingRequest} from '@/lib/marketingApi';

export type SendRow={status:'awaiting_recipient'|'ready'|'sending'|'sent'|'failed'|'cancelled';revision:number;domain:string;recipient_name:string|null;email:string|null;sent_at:string|null;error:string|null};
const reasons:Record<string,[string,string]>={
  COMPANY_ALREADY_CONTACTED:['Ya se ha enviado una propuesta a esta empresa.','A proposal was already sent to this company.'],
  COMPANY_OPTED_OUT:['Esta empresa pidió la baja.','This company opted out.'],OPTED_OUT:['Este contacto pidió la baja.','This contact opted out.'],
  ALREADY_CONTACTED_BY_RECYCLING:['Este contacto ya está en la campaña de Recycling.','This contact is already in Recycling outreach.'],
  DAILY_SEND_LIMIT:['Límite de 20 envíos por hoy alcanzado.','Daily limit of 20 sends reached.'],
  REVISION_CHANGED:['La propuesta ha cambiado. Apruébala de nuevo.','The proposal changed. Approve it again.'],
  RECIPIENT_UNKNOWN:['Esta propuesta no tiene un contacto verificado.','This proposal has no verified contact.'],
  SEND_FAILED:['Entrega sin confirmar. Revisa el estado antes de continuar.','Delivery unconfirmed. Reconcile its status before continuing.'],
  SEND_UNCERTAIN:['Entrega sin confirmar. No reintentes el envío.','Delivery unconfirmed. Do not retry the send.'],
  DRAFT_NOT_APPROVABLE:['El borrador ya no está disponible para aprobar o enviar.','The draft is no longer eligible for approval or sending.'],
  STALE_REVIEW_CONTEXT:['El borrador ha cambiado. Actualiza la lista.','The draft changed. Refresh the list.'],
};
export const sendError=(e:unknown,es:boolean)=>{const m=e instanceof Error?e.message:'';const k=Object.keys(reasons).find(k=>m.includes(k));return k?reasons[k][es?0:1]:(es?'No se ha podido confirmar. Comprueba el estado antes de continuar.':'Not confirmed. Check its status before continuing.');};

// Only known pre-delivery failures permit the next recipient to be attempted.
export const canContinueAfterSendError=(e:unknown)=>e instanceof Error&&[
  'COMPANY_ALREADY_CONTACTED','COMPANY_OPTED_OUT','OPTED_OUT','ALREADY_CONTACTED_BY_RECYCLING',
  'REVISION_CHANGED','RECIPIENT_UNKNOWN','DRAFT_NOT_APPROVABLE','STALE_REVIEW_CONTEXT',
  'ALREADY_SENT','NOT_READY_TO_SEND','CONFIRMATION_MISMATCH','RECIPIENT_NOT_COMPANY',
].includes(e.message);

export function useSend(token:string,proposalId:string,revision:number,es:boolean){
  const [row,setRow]=useState<SendRow|null>(null),[busy,setBusy]=useState(''),[msg,setMsg]=useState('');
  const alive=useRef(true);useEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
  const load=useCallback(async()=>{try{const r=await marketingRequest<{send:SendRow|null}>(token,`proposals/${proposalId}/send`,{signal:new AbortController().signal});if(alive.current)setRow(r.send);}catch{}},[token,proposalId]);
  useEffect(()=>{void load();},[load]);
  // While the Mac looks up the address, check again every 20 seconds.
  useEffect(()=>{if(row?.status!=='awaiting_recipient')return;const t=setInterval(()=>void load(),20000);return ()=>clearInterval(t);},[row?.status,load]);
  const act=async(name:string,route:string,body:object)=>{
    setBusy(name);setMsg('');
    try{const r=await marketingRequest<{send?:SendRow}>(token,route,{signal:new AbortController().signal,body});if(alive.current){if(r.send)setRow(r.send);else await load();}return true;}
    catch(e){if(alive.current){setMsg(sendError(e,es));if(name==='send')await load();}return false;}finally{if(alive.current)setBusy('');}
  };
  const stale=!!row && row.revision!==revision && ['awaiting_recipient','ready'].includes(row.status);
  const live=row && !stale && row.status!=='cancelled'?row:null;
  return {row:live,staleApproval:stale,busy,msg,setMsg,
    approve:()=>act('approve',`proposals/${proposalId}/approve-send`,{revision}),
    cancel:()=>act('cancel',`proposals/${proposalId}/cancel-send`,{}),
    send:(who:string,company:string)=>{
      if(!live?.email)return;
      if(!window.confirm(es?`¿Enviar esta propuesta ahora?\n\nPara: ${who}\nEmpresa: ${company}\nDesde: morten@greenloopapp.com, con el PDF adjunto.\n\nNo se podrá deshacer.`
        :`Send this proposal now?\n\nTo: ${who}\nCompany: ${company}\nFrom: morten@greenloopapp.com, with the PDF attached.\n\nThis cannot be undone.`))return;
      return act('send',`proposals/${proposalId}/send`,{revision,confirm_email:live.email});
    },
    optOut:()=>{const v=live?.email||row?.domain;if(!v)return;
      if(!window.confirm(es?`¿Registrar la baja de ${v}? No se le volverá a escribir.`:`Record opt-out for ${v}? They will not be emailed again.`))return;
      return act('optout','opt-outs',{value:v,reason:'baja'}).then(ok=>{if(ok)setMsg(es?'Baja registrada.':'Opt-out recorded.');});},
  };
}
