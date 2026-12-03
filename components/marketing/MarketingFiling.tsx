'use client';
import {useEffect,useRef,useState} from 'react';
import {Save} from 'lucide-react';
import {assertDraftOnly,marketingRequest,type MarketingState} from '@/lib/marketingApi';
import {filingQueues,isFilingQueue,queueLabels,validCampaign,type FilingQueue} from '@/lib/marketingQueue';
import {control,primary} from './draftPresentation';

export default function MarketingFiling({record,token,es,refresh}:{record:MarketingState;token:string;es:boolean;refresh:()=>void}) {
  const [queue,setQueue]=useState<FilingQueue>(record.queue_state || 'drafted');
  const [campaign,setCampaign]=useState(record.campaign ?? '');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  if(!isFilingQueue(record.queue_state) || !validCampaign(record.campaign))return null;
  const changed=queue!==record.queue_state || campaign.trim()!==record.campaign;
  return <form className="flex flex-wrap items-end gap-3" onSubmit={async e=>{
    e.preventDefault();
    if(active.current || !changed || !validCampaign(campaign))return;
    const tx=new AbortController();active.current=tx;setBusy(true);setError('');
    try {
      const saved=await marketingRequest<MarketingState>(token,`proposals/${record.proposal_id}/queue`,{signal:tx.signal,
        body:{expected_state_version:record.state_version,queue_state:queue,campaign:campaign.trim()}});
      assertDraftOnly(saved);
      if(saved.proposal_id!==record.proposal_id || saved.revision!==record.revision || saved.state_version!==record.state_version+1 ||
        saved.queue_state!==queue || saved.campaign!==campaign.trim())throw Error('Unexpected filing receipt');
      refresh();
    }catch{if(!tx.signal.aborted)setError(es?'No se ha podido confirmar. Actualiza el registro antes de volver a intentarlo.':'Save not confirmed. Refresh the record before trying again.');}
    finally{if(!tx.signal.aborted){active.current=null;setBusy(false);}}
  }}>
    <label>{es?'Campaña':'Campaign'}<input value={campaign} className={control} maxLength={100} disabled={busy} onChange={e=>setCampaign(e.target.value)}/></label>
    <label>{es?'Bandeja':'Queue'}<select className={control} value={queue} disabled={busy} onChange={e=>{if(isFilingQueue(e.target.value))setQueue(e.target.value);}}>
      {filingQueues.map(q=><option key={q} value={q} disabled={q==='ready_to_send' && record.owner_review_status!=='APPROVED_FOR_PREPARATION'}>{queueLabels[q][es?1:0]}</option>)}
    </select></label>
    <button className={primary} type="submit" disabled={busy || !changed || !validCampaign(campaign) || !!error}><Save size={16}/>{es?'Guardar clasificación':'Save filing'}</button>
    {error&&<p role="alert">{error} <button type="button" onClick={refresh}>{es?'Actualizar':'Refresh record'}</button></p>}
  </form>;
}
