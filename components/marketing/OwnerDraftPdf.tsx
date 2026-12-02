'use client';
import {useEffect,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight,Download} from 'lucide-react';
import type {PDFDocumentLoadingTask,PDFDocumentProxy,RenderTask} from 'pdfjs-dist';
import {useDashboardLanguage} from '@/components/crm/DashboardLanguage';
import {iconButton} from './draftPresentation';
const maxPages=8;

// Canvas only: no document scripting, hyperlinks, forms or embedded browser PDF plugin.
export default function OwnerDraftPdf({bytes,onReady,disabled}:{bytes:ArrayBuffer;onReady:(complete:boolean)=>void;disabled:boolean}) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const {language}=useDashboardLanguage(),tr=(en:string,es:string)=>language==='es'?es:en;
  const visited=useRef(new Set<number>());
  const [doc,setDoc]=useState<PDFDocumentProxy|null>(null),[page,setPage]=useState(1),[painted,setPainted]=useState(0);
  const [error,setError]=useState<''|'limit'|'invalid'>(''),[url,setUrl]=useState('');
  useEffect(()=>{
    const blob=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));setUrl(blob);
    return ()=>URL.revokeObjectURL(blob);
  },[bytes]);
  useEffect(()=>{
    let active=true, task:PDFDocumentLoadingTask|undefined;
    visited.current.clear();onReady(false);
    void (async()=>{
      const pdfjs=await import('pdfjs-dist');
      if(!active)return;
      pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url).toString();
      task=pdfjs.getDocument({data:bytes.slice(0),stopAtErrors:true,isEvalSupported:false,useWorkerFetch:false,useWasm:false,
        disableFontFace:true,useSystemFonts:false,maxImageSize:16_000_000,enableXfa:false});
      const doc=await task.promise;
      if(!active)return;
      if(doc.numPages<1||doc.numPages>maxPages){setError('limit');return;}
      setDoc(doc);
    })().catch(()=>{if(active)setError('invalid');});
    return ()=>{active=false;void task?.destroy().catch(()=>{});};
  },[bytes,onReady]);
  useEffect(()=>{
    if(!doc)return;
    let active=true,render:RenderTask|undefined;
    const target=canvas.current!;
    void (async()=>{
      const sheet=await doc.getPage(page);
      if(!active)return;
      const natural=sheet.getViewport({scale:1});
      const viewport=sheet.getViewport({scale:Math.min(2,1400/Math.max(natural.width,natural.height))});
      if(!Number.isFinite(viewport.width+viewport.height)||viewport.width<=0||viewport.height<=0)throw Error('Invalid page size');
      target.width=Math.ceil(viewport.width);target.height=Math.ceil(viewport.height);
      render=sheet.render({canvas:target,viewport});await render.promise;
      if(active){visited.current.add(page);setPainted(page);onReady(visited.current.size===doc.numPages);}
    })().catch(()=>{if(active){onReady(false);setError('invalid');}});
    return ()=>{active=false;render?.cancel();};
  },[doc,page,onReady]);
  function move(next:number){onReady(false);setPainted(0);setPage(next);}
  const loading=!doc||painted!==page,blocked=disabled||loading||!!error;
  return <section><h3 className="mb-2 text-sm font-semibold">{tr('Proposal PDF','PDF de la propuesta')}</h3>
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--gl-green)]/25 bg-[var(--gl-green-soft)] px-4 py-3 text-sm text-[var(--gl-green-deep)]">
      <button className={iconButton} type="button" aria-label={tr('Previous PDF page','Página anterior del PDF')} title={tr('Previous PDF page','Página anterior del PDF')} disabled={blocked||page<=1} onClick={()=>move(page-1)}><ChevronLeft size={16}/></button>
      <span>{tr('Page','Página')} {page} {tr('of','de')} {doc?.numPages||'…'}</span>
      <button className={iconButton} type="button" aria-label={tr('Next PDF page','Página siguiente del PDF')} title={tr('Next PDF page','Página siguiente del PDF')} disabled={blocked||page>=(doc?.numPages??0)} onClick={()=>move(page+1)}><ChevronRight size={16}/></button>
      {url&&<a className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--gl-hairline)] bg-white px-3 text-xs font-semibold" href={url} download="proposal.pdf"><Download size={16} aria-hidden="true"/> {tr('Download exact PDF','Descargar PDF original')}</a>}
    </div>
    {error?<p role="alert">{error==='limit'?tr('PDF preview limited to eight pages.','El límite de la vista previa es de ocho páginas.'):tr('This PDF could not be fully previewed.','No se pudo completar la vista previa del PDF.')}</p>:
      <p className="mb-2 text-xs text-[var(--gl-ink-muted)]" role="status">{loading?tr('Rendering page…','Mostrando página…'):tr('Pages previewed','Páginas vistas')+': '+visited.current.size+' / '+doc?.numPages}</p>}
    <canvas hidden={!!error||loading} ref={canvas} aria-label={tr('Proposal PDF page ','Página del PDF ')+page} className="mx-auto max-w-full border border-[var(--gl-hairline)]"/>
  </section>;
}
