'use client';
// Owner view of one Marketing proposal, laid out like the Recycling Outreach editor:
// Vista previa · Contacto · Mensaje · Investigación, with one action bar at the bottom.
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {marketingPdf,marketingRequest,type MarketingDetail,type MarketingRevision,type MarketingEvent} from '@/lib/marketingApi';
import {verifyLocalMarketingPdf} from '@/lib/marketingPdf';
import type {FilingQueue} from '@/lib/marketingQueue';
import MarketingEmailPreview from './MarketingEmailPreview';
import EmailText from './EmailText';
import {useSend} from './MarketingSend';
import WhenChip from './WhenChip';

type Pane='preview'|'contact'|'message'|'research';
const L=(es:boolean,a:string,b:string)=>es?b:a;
const fmt=(s?:string|null,es=true)=>{if(!s)return '';try{return new Date(s).toLocaleString(es?'es-ES':'en-GB',{dateStyle:'medium',timeStyle:'short'});}catch{return s;}};

function Btn({children,onClick,disabled,loading,tone='primary',title}:{children:ReactNode;onClick:()=>void;disabled?:boolean;loading?:boolean;tone?:'primary'|'neutral'|'danger';title?:string}){
  const t=tone==='danger'?'border-red-600 bg-red-600 text-white hover:bg-red-700':tone==='neutral'?'border-[var(--gl-hairline)] bg-white text-[var(--gl-ink)] hover:bg-[var(--gl-card-cream)]'
    :'border-[var(--gl-green)] bg-[var(--gl-green)] text-white hover:bg-[var(--gl-green-deep)]';
  // Inline colours: the workspace stylesheet gives every button a paper background that would hide white text.
  const c=tone==='danger'?{background:'#dc2626',borderColor:'#dc2626',color:'#fff'}:tone==='neutral'?{background:'#fff',borderColor:'var(--gl-hairline)',color:'var(--gl-ink)'}
    :{background:'var(--gl-green)',borderColor:'var(--gl-green)',color:'#fff'};
  return <button type="button" title={title} onClick={onClick} disabled={disabled||loading} style={{...c,borderRadius:8}} className={`min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${t}`}>{loading?'…':children}</button>;
}
const Row=({label,children}:{label:string;children:ReactNode})=><div className="grid gap-1 py-2 sm:grid-cols-[180px_1fr]"><dt className="text-sm text-[var(--gl-ink-muted)]">{label}</dt><dd className="break-words text-sm font-semibold text-[var(--gl-ink)]">{children}</dd></div>;

export default function MarketingProposalEditor({token,detail,current,numbers,choose,refresh,es,ownerReviews}:{token:string;detail:MarketingDetail;current:MarketingRevision;numbers:number[];choose:(r:number)=>void;refresh:()=>void;es:boolean;ownerReviews:MarketingEvent[]}){
  const content=current.content as Extract<MarketingRevision['content'],{internal_only:true}>;
  const id=detail.proposal_id,company=content.company.name,contact=content.contact;
  const [pane,setPane]=useState<Pane>('preview'),[busy,setBusy]=useState(''),[msg,setMsg]=useState(''),[note,setNote]=useState('');
  const [editing,setEditing]=useState(false),[subject,setSubject]=useState(content.email?.subject||''),[message,setMessage]=useState(content.email?.body||'');
  const send=useSend(token,id,current.revision,es);
  const alive=useRef(true);useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const row=send.row,queue=detail.queue_state??'drafted';
  const who=row?.email?`${row.recipient_name||contact?.display_name||''} <${row.email}>`.trim():'';
  const sent=row?.status==='sent'||row?.status==='sending'||row?.status==='failed';
  const status=sent?[row?.status==='sent'?L(es,'Sent','Enviada'):L(es,'Delivery unconfirmed','Entrega sin confirmar'),'border-[var(--gl-green)]/25 bg-[var(--gl-green-soft)] text-[var(--gl-green-deep)]']
    :row?.status==='ready'?[L(es,'Ready to send','Lista para enviar'),'border-[var(--gl-green)]/25 bg-[var(--gl-green-soft)] text-[var(--gl-green-deep)]']
    :row?.status==='awaiting_recipient'?[L(es,'Approved · finding email','Aprobada · buscando email'),'border-[var(--gl-amber)]/30 bg-[var(--gl-amber-soft)] text-[var(--gl-amber-ink)]']
    :row?.status==='failed'?[L(es,'Send failed','Envío fallido'),'border-red-200 bg-red-50 text-red-800']
    :[{drafted:L(es,'Draft','Borrador'),saved_for_later:L(es,'Saved for later','Guardada'),disregarded:L(es,'Disregarded','Descartada'),deleted:L(es,'Deleted','Papelera')}[queue as string]??queue,'border-[var(--gl-hairline)] bg-[var(--gl-card-cream)] text-[var(--gl-ink-soft)]'];

  const move=async(q:FilingQueue)=>{
    if(q==='deleted'&&!window.confirm(L(es,'Move this proposal to Deleted items?','¿Mover esta propuesta a la papelera?')))return;
    setBusy(q);setMsg('');
    try{await marketingRequest(token,`proposals/${id}/queue`,{signal:new AbortController().signal,body:{expected_state_version:detail.state_version,queue_state:q,campaign:detail.campaign??''}});refresh();}
    catch{if(alive.current)setMsg(L(es,'Not confirmed. Refresh and try again.','No se ha podido confirmar. Actualiza e inténtalo de nuevo.'));}finally{if(alive.current)setBusy('');}
  };
  const test=async()=>{setBusy('test');setMsg('');
    try{await marketingRequest(token,`proposals/${id}/test-send`,{signal:new AbortController().signal,body:{revision:current.revision}});setMsg(L(es,'Test sent to mortenbusiness@gmail.com.','Prueba enviada a mortenbusiness@gmail.com.'));}
    catch(e){setMsg(L(es,'Test send failed: ','No se pudo enviar la prueba: ')+(e instanceof Error?e.message:''));}finally{if(alive.current)setBusy('');}};
  const changes=async()=>{if(!note.trim())return;setBusy('changes');setMsg('');
    try{await marketingRequest(token,`proposals/${id}/owner-reviews`,{signal:new AbortController().signal,body:{idempotency_key:crypto.randomUUID(),expected_state_version:detail.state_version,
      revision:current.revision,content_sha256:current.content_sha256,decision:'REQUEST_CHANGES',comments:note.trim()}});setNote('');refresh();}
    catch{if(alive.current)setMsg(L(es,'Not saved. Refresh and try again.','No se ha guardado. Actualiza e inténtalo de nuevo.'));}finally{if(alive.current)setBusy('');}};
  const canEdit=current.revision===detail.revision && !row && !send.staleApproval && ['drafted','saved_for_later'].includes(queue) && !!content.email?.subject && !!content.email?.body;
  const saveEmail=async()=>{
    setBusy('manual');setMsg('');
    try{await marketingRequest(token,`proposals/${id}/manual-email`,{signal:new AbortController().signal,body:{
      idempotency_key:crypto.randomUUID(),expected_state_version:detail.state_version,revision:current.revision,
      content_sha256:current.content_sha256,subject:subject.trim(),body:message.trim()}});setEditing(false);refresh();}
    catch{if(alive.current)setMsg(L(es,'Unable to save. Refresh and check the draft before trying again.','No se pudo guardar. Actualiza y comprueba el borrador antes de reintentar.'));}
    finally{if(alive.current)setBusy('');}
  };
  const openPdf=async()=>{const w=window.open('','_blank');setBusy('pdf');
    try{const bytes=await marketingPdf(token,`proposals/${id}/revisions/${current.revision}/pdf`,new AbortController().signal);
      await verifyLocalMarketingPdf(bytes,content.pdf.sha256);const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
      if(w)w.location.href=url;else window.open(url,'_blank');setTimeout(()=>URL.revokeObjectURL(url),60000);}
    catch{w?.close();setMsg(L(es,'Unable to open the PDF.','No se ha podido abrir el PDF.'));}finally{if(alive.current)setBusy('');}};

  const tabs:[Pane,string][]=[['preview',L(es,'Preview','Vista previa')],['contact',L(es,'Contact','Contacto')],['message',L(es,'Message','Mensaje')],['research',L(es,'Research','Investigación')]];
  const recipientLine=row?.email?who:[contact?.display_name,contact?.decision_role].filter(Boolean).join(' · ')||L(es,'No verified contact','Sin contacto verificado');
  const pdfName=`GreenLoop Marketing - ${company}.pdf`;
  const anyBusy=!!busy||!!send.busy||editing;
  return <div className="min-w-0">
    <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
      <div><div className="flex flex-wrap items-center gap-2"><h2 className="text-xl font-bold text-[var(--gl-ink)]">{company}</h2><WhenChip iso={current.created_at} es={es}/><span className="text-xs text-[var(--gl-ink-muted)]">v{current.revision}</span></div>
        <p className="mt-1 break-all text-sm text-[var(--gl-ink-muted)]">{L(es,'Recipient','Destinatario')}: <span className="font-semibold text-[var(--gl-ink)]">{recipientLine}</span></p></div>
      <span className={`w-fit rounded-full border px-3 py-1 text-xs font-semibold ${status[1]}`}>{status[0]}</span>
    </div>
    <div role="tablist" className="sticky top-16 z-10 mb-4 grid grid-cols-4 border-b border-[var(--gl-hairline)] bg-[var(--gl-bg-cream)] sm:flex">
      {tabs.map(([k,label])=><button key={k} type="button" role="tab" aria-selected={pane===k} onClick={()=>setPane(k)}
        style={{border:0,borderBottom:'2px solid '+(pane===k?'var(--gl-green)':'transparent'),borderRadius:0,background:'transparent'}}
        className={`min-h-11 min-w-0 border-b-2 px-1 py-2 text-xs font-medium sm:px-4 sm:text-sm ${pane===k?'border-[var(--gl-green)] text-[var(--gl-green-deep)]':'border-transparent text-[var(--gl-ink-muted)]'}`}>{label}</button>)}
    </div>
    <div className="min-w-0 space-y-4">
      {!sent&&<div className="rounded-xl border border-[var(--gl-amber)]/30 bg-[var(--gl-amber-soft)] px-4 py-3 text-sm font-semibold text-[var(--gl-amber-ink)]">
        {row?.status==='ready'?L(es,'Ready. Enviar asks you to confirm recipient and company before sending.','Lista. Enviar te pedirá confirmar destinatario y empresa antes de enviar.')
          :row?.status==='awaiting_recipient'?L(es,'Approved. The verified email is being attached; Enviar unlocks in a moment.','Aprobada. Se está añadiendo el email verificado; Enviar se activa en un momento.')
          :L(es,'Real sending is locked until you approve. Enviar prueba goes only to mortenbusiness@gmail.com.','El envío real está bloqueado hasta aprobar. Enviar prueba solo llega a mortenbusiness@gmail.com.')}</div>}

      <div hidden={pane!=='preview'}>
        <div className="mb-3 rounded-xl border border-[var(--gl-green)]/25 bg-[var(--gl-green-soft)] px-4 py-3 text-sm text-[var(--gl-green-deep)]">
          <span className="font-bold text-[var(--gl-ink)]">{L(es,'Attachments','Adjuntos')}:</span>
          <div className="mt-2"><button type="button" onClick={()=>void openPdf()} disabled={busy==='pdf'} className="min-h-11 max-w-full break-all rounded-lg border border-[var(--gl-hairline)] bg-white px-3 py-2 text-left text-xs font-semibold text-[var(--gl-green-deep)] hover:bg-[var(--gl-paper)]">
            {pdfName} · {busy==='pdf'?L(es,'Opening…','Abriendo…'):L(es,'Open PDF','Abrir PDF')}</button></div>
        </div>
        <MarketingEmailPreview key={'p'+current.revision} token={token} proposalId={id} revision={current.revision} es={es}/>
      </div>

      <div hidden={pane!=='contact'} className="rounded-xl bg-white p-4"><dl className="divide-y divide-[var(--gl-hairline)]">
        <Row label={L(es,'Name','Nombre')}>{contact?.display_name||'—'}</Row>
        <Row label={L(es,'Role','Cargo')}>{contact?.decision_role||'—'}</Row>
        <Row label={L(es,'Email','Email')}>{row?.email||<span className="font-normal text-[var(--gl-ink-muted)]">{L(es,'Attached automatically when you approve (verified in Apollo).','Se añade automáticamente al aprobar (verificado en Apollo).')}</span>}</Row>
        <Row label={L(es,'Company','Empresa')}>{company} · {content.company.domain}</Row>
        <Row label={L(es,'Email status','Estado del email')}>{contact?.email_status==='verified'?L(es,'Verified','Verificado'):(contact?.email_status||'—')}{contact?.verified_at?' · '+fmt(contact.verified_at,es):''}</Row>
        <Row label={L(es,'Campaign','Campaña')}>{detail.campaign||content.sector}</Row>
        {sent&&<Row label={L(es,'Sent','Enviada')}>{fmt(row?.sent_at,es)}</Row>}
      </dl></div>

      <div hidden={pane!=='message'} className="space-y-4">
        <div className="rounded-xl bg-white p-4">
          {editing?<div className="space-y-3">
            <label className="block text-sm font-semibold">{L(es,'Subject','Asunto')}<input value={subject} onChange={e=>setSubject(e.target.value)} maxLength={200} disabled={!!busy} className="mt-1 w-full rounded-lg border px-3 py-2"/></label>
            <label className="block text-sm font-semibold">{L(es,'Message','Mensaje')}<textarea value={message} onChange={e=>setMessage(e.target.value)} maxLength={10000} rows={14} disabled={!!busy} className="mt-1 w-full rounded-lg border px-3 py-2 font-normal"/></label>
            <p className="text-sm">{L(es,'Saving creates a new draft version with the same PDF.','Al guardar se crea un nuevo borrador con el mismo PDF.')}</p>
            <div className="flex flex-wrap gap-2"><Btn onClick={()=>void saveEmail()} disabled={!!busy||!canEdit||!subject.trim()||!message.trim()||(subject===content.email?.subject&&message===content.email?.body)} loading={busy==='manual'}>{L(es,'Save email','Guardar correo')}</Btn>
            <Btn tone="neutral" onClick={()=>{setSubject(content.email?.subject||'');setMessage(content.email?.body||'');setEditing(false);}} disabled={!!busy}>{L(es,'Cancel','Cancelar')}</Btn></div>
          </div>:<>
          {content.email?.subject&&<p className="mb-3 text-sm"><strong>{L(es,'Subject','Asunto')}:</strong> {content.email.subject}</p>}
          <div className="text-sm leading-6">{content.email?.body?<EmailText text={content.email.body}/>:<pre className="whitespace-pre-wrap">{content.email_text}</pre>}</div>
          {canEdit&&<div className="mt-3"><Btn onClick={()=>setEditing(true)} disabled={anyBusy} tone="neutral">{L(es,'Edit email','Editar correo')}</Btn></div>}
          {!sent&&(row||send.staleApproval)&&<p className="mt-3 text-sm">{L(es,'Cancel approval to edit this email.','Cancela la aprobación para editar este correo.')}</p>}
          </>}
        </div>
        {!sent&&<div className="rounded-xl bg-white p-4"><label className="block"><span className="mb-1.5 block text-sm font-semibold text-[var(--gl-ink-soft)]">{L(es,'Ask for changes (the agent writes a new version)','Pedir cambios (el agente redacta una nueva versión)')}</span>
          <textarea value={note} maxLength={4000} rows={4} onChange={e=>setNote(e.target.value)} className="w-full rounded-xl border border-[var(--gl-hairline)] bg-white px-3 py-2 text-sm"/></label>
          <div className="mt-2"><Btn onClick={()=>void changes()} disabled={!note.trim()||anyBusy} loading={busy==='changes'} tone="neutral">{L(es,'Request new version','Pedir nueva versión')}</Btn></div></div>}
      </div>

      <div hidden={pane!=='research'} className="space-y-4">
        <div className="rounded-xl bg-white p-4"><p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--gl-ink-muted)]">{L(es,'Why this company','Por qué esta empresa')}</p>
          <p className="mt-2 text-sm leading-6">{content.evidence.fact}</p>
          <a href={content.evidence.url} target="_blank" rel="noreferrer" className="mt-2 block break-all text-sm font-semibold text-[var(--gl-green-deep)] underline">{content.evidence.url}</a>
          <p className="mt-1 text-xs text-[var(--gl-ink-muted)]">{fmt(content.evidence.retrieved_at,es)}</p></div>
        <div className="rounded-xl bg-white p-4"><label className="text-sm">{L(es,'Version','Versión')} <select value={current.revision} onChange={e=>choose(Number(e.target.value))} className="ml-2 rounded-lg border border-[var(--gl-hairline)] px-2 py-1">
          {numbers.map(n=><option key={n} value={n}>v{n}{n===detail.revision?L(es,' · current',' · actual'):''}</option>)}</select></label>
          {ownerReviews.length>0&&<ol className="mt-3 space-y-2">{ownerReviews.map(e=><li key={e.id} className="text-sm"><span className="text-xs text-[var(--gl-ink-muted)]">v{e.revision} · {fmt(e.created_at,es)}</span><p className="whitespace-pre-wrap">{e.comments}</p></li>)}</ol>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 border-t border-[var(--gl-hairline)] pt-4 sm:flex sm:flex-wrap">
        {!row&&!sent&&!send.staleApproval&&<Btn onClick={()=>void send.approve()} disabled={anyBusy||queue==='deleted'} loading={send.busy==='approve'}>{L(es,'Approve for sending','Aprobar para enviar')}</Btn>}
        {(row||send.staleApproval)&&!sent&&<Btn onClick={()=>void send.cancel()} disabled={anyBusy} loading={send.busy==='cancel'} tone="neutral">{L(es,'Cancel approval','Cancelar aprobación')}</Btn>}
        {queue!=='saved_for_later'&&!sent&&<Btn onClick={()=>void move('saved_for_later')} disabled={anyBusy} loading={busy==='saved_for_later'} tone="neutral">{L(es,'Save for later','Guardar para después')}</Btn>}
        {queue!=='drafted'&&<Btn onClick={()=>void move('drafted')} disabled={anyBusy} loading={busy==='drafted'} tone="neutral">{L(es,'Back to drafts','Volver a borradores')}</Btn>}
        <Btn onClick={()=>void test()} disabled={anyBusy} loading={busy==='test'} tone="neutral">{L(es,'Send test','Enviar prueba')}</Btn>
        {!sent&&<Btn onClick={()=>void send.send(who,company)} disabled={anyBusy||row?.status!=='ready'} loading={send.busy==='send'}
          title={row?.status==='ready'?undefined:L(es,'Approve first','Aprueba primero')}>{L(es,'Send approved email','Enviar')}</Btn>}
        {sent&&<Btn onClick={()=>void send.optOut()} disabled={anyBusy} loading={send.busy==='optout'} tone="neutral">{L(es,'Record opt-out','Registrar baja')}</Btn>}
        {queue!=='disregarded'&&!sent&&<Btn onClick={()=>void move('disregarded')} disabled={anyBusy} loading={busy==='disregarded'} tone="danger">{L(es,'Disregard','Descartar')}</Btn>}
        {queue!=='deleted'&&!sent&&<Btn onClick={()=>void move('deleted')} disabled={anyBusy} loading={busy==='deleted'} tone="danger">{L(es,'Delete','Papelera')}</Btn>}
      </div>
      {(msg||send.msg)&&<p role="status" className="text-sm">{msg||send.msg}</p>}
    </div>
  </div>;
}
