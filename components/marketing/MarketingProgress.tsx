'use client';
// Live progress of the owner's Marketing agent requests: one row per company, updated automatically.
import {useEffect,useState} from 'react';
import {Loader2,CheckCircle2,MinusCircle,XCircle} from 'lucide-react';
import {marketingRequest} from '@/lib/marketingApi';

type Item={company:string;domain:string;step:string;note?:string;proposal_id?:string;revision?:number};
type ProgressRequest={request_id:string;kind:'new'|'changes';status:'running'|'complete'|'partial'|'blocked';summary:string;started_at:string;updated_at:string;items:Item[]};
const STEP:Record<string,[string,string]>={queued:['Queued','En cola'],contact:['Finding contact','Buscando contacto'],writing:['Writing','Redactando'],
  review:['Quality review','Revisión de calidad'],pdf:['Building PDF','Creando PDF'],saving:['Saving','Guardando'],done:['Ready','Lista'],
  skipped:['Skipped','Saltada'],failed:['Failed','Fallida']};
const STATUS:Record<string,[string,string]>={running:['In progress','En curso'],complete:['Finished','Terminada'],partial:['Finished with skips','Terminada con saltos'],blocked:['Stopped','Detenida']};
const time=(s:string)=>{try{return new Date(s).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});}catch{return '';}};

export default function MarketingProgress({token,es,onOpen,hideIds=[]}:{token:string;es:boolean;onOpen:(id:string)=>void;hideIds?:string[]}){
  const [requests,setRequests]=useState<ProgressRequest[]|null>(null);
  const running=!!requests?.some(r=>r.status==='running');
  useEffect(()=>{
    let stop=false,timer:ReturnType<typeof setTimeout>|undefined;const controller=new AbortController();
    const load=async()=>{
      try{const r=await marketingRequest<{requests:ProgressRequest[]}>(token,'progress',{signal:controller.signal});if(!stop&&Array.isArray(r?.requests))setRequests(r.requests);}
      catch{if(!stop)setRequests(prev=>prev??[]);}
      if(!stop)timer=setTimeout(load,document.hidden?60000:(running?6000:30000));
    };
    load();
    return ()=>{stop=true;controller.abort();if(timer)clearTimeout(timer);};
  },[token,running]);
  // Dashboard requests are followed in «Nuevas propuestas».
  const shown=requests?.filter(r=>!hideIds.includes(r.request_id));
  if(!shown?.length)return null;
  const tr=(p:[string,string])=>p[es?1:0];
  // Newest first: running runs and the latest one stay open; older runs fold away. A failure for a company that a
  // later run finished is shown as replaced, not as an open problem.
  const sorted=[...shown].sort((a,b)=>b.started_at.localeCompare(a.started_at));
  const doneAfter=(r:ProgressRequest,domain:string)=>sorted.some(o=>o.started_at>r.started_at&&o.items.some(i=>i.domain===domain&&i.step==='done'));
  const open=(r:ProgressRequest)=>r.status==='running';
  const latest=sorted.find(r=>r.status!=='running');
  const card=(r:ProgressRequest)=><details key={r.request_id} open={open(r)} className="group rounded-lg border border-[var(--gl-hairline)] bg-[var(--gl-paper)]">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3 group-open:border-b group-open:border-[var(--gl-hairline)]">
        <div className="flex items-center gap-2 text-sm font-semibold"><span aria-hidden="true" className="inline-block text-[var(--gl-ink-muted)] transition-transform group-open:rotate-90">▸</span>
          {r.status==='running'?<Loader2 size={16} className="animate-spin text-[var(--gl-green)]" aria-hidden="true"/>:<CheckCircle2 size={16} className="text-[var(--gl-green)]" aria-hidden="true"/>}
          {r.kind==='changes'?(es?'Nuevas versiones':'New versions'):(es?'Nuevas propuestas':'New proposals')} · {tr(STATUS[r.status]||STATUS.partial)}
        </div>
        <div className="text-xs text-[var(--gl-ink-muted)]">{r.summary} · {es?'iniciada':'started'} {time(r.started_at)} · {es?'actualizada':'updated'} {time(r.updated_at)}</div>
      </summary>
      <ul className="divide-y divide-[var(--gl-hairline)]">
        {r.items.map(it=>{const replaced=it.step==='failed'&&doneAfter(r,it.domain);return <li key={it.domain} className={'flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm'+(replaced?' opacity-50':'')}>
          <span className="min-w-0 break-words font-medium">{it.company}</span>
          <span className="flex items-center gap-2 text-xs">
            {it.step==='done'?<CheckCircle2 size={14} className="text-[var(--gl-green)]" aria-hidden="true"/>:it.step==='skipped'?<MinusCircle size={14} className="text-[var(--gl-ink-muted)]" aria-hidden="true"/>:
              it.step==='failed'?<XCircle size={14} className={replaced?'text-[var(--gl-ink-muted)]':'text-red-700'} aria-hidden="true"/>:<Loader2 size={14} className={it.step==='queued'?'text-[var(--gl-ink-muted)]':'animate-spin text-[var(--gl-green)]'} aria-hidden="true"/>}
            <span>{replaced?(es?'Sustituida por una versión posterior':'Replaced by a later version'):<>{tr(STEP[it.step]||STEP.queued)}{it.revision&&it.step==='done'?` · v${it.revision}`:''}{it.note?' · '+it.note:''}</>}</span>
            {it.proposal_id&&it.step==='done'&&<button type="button" className="font-semibold text-[var(--gl-green-deep)] underline" onClick={()=>onOpen(it.proposal_id as string)}>{es?'Ver':'Open'}</button>}
          </span>
        </li>;})}
      </ul>
    </details>;
  const older=sorted.filter(r=>r.status!=='running'&&r!==latest);
  return <section aria-label={es?'Solicitudes en curso':'Requests in progress'} className="space-y-3">
    {sorted.map(r=>open(r)||r===latest?card(r):null)}
    {older.length>0&&<details className="rounded-lg border border-[var(--gl-hairline)] bg-[var(--gl-paper)]">
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[var(--gl-ink-muted)]">{es?`Ejecuciones anteriores (${older.length})`:`Earlier runs (${older.length})`}</summary>
      <div className="space-y-2 p-3">{older.map(r=>card(r))}</div></details>}
  </section>;
}
