'use client';
import {useEffect,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight,Download} from 'lucide-react';
import type {PDFDocumentLoadingTask,RenderTask} from 'pdfjs-dist';
import styles from './MarketingWorkspace.module.css';

// Canvas only: no document scripting, hyperlinks, forms or embedded browser PDF plugin.
export default function OwnerDraftPdf({bytes,onReady}:{bytes:ArrayBuffer;onReady:()=>void}) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const [page,setPage]=useState(1),[pages,setPages]=useState(0),[error,setError]=useState(false),[url,setUrl]=useState('');
  useEffect(()=>{
    const blob=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));setUrl(blob);
    return ()=>URL.revokeObjectURL(blob);
  },[bytes]);
  useEffect(()=>{
    let active=true, task:PDFDocumentLoadingTask|undefined, render:RenderTask|undefined;
    const target=canvas.current!;
    void (async()=>{
      const pdfjs=await import('pdfjs-dist');
      if(!active)return;
      pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url).toString();
      task=pdfjs.getDocument({data:bytes.slice(0),isEvalSupported:false,useWorkerFetch:false,useWasm:false,
        disableFontFace:true,useSystemFonts:false,maxImageSize:16_000_000,enableXfa:false});
      const doc=await task.promise;
      if(!active)return;
      setPages(doc.numPages);
      const sheet=await doc.getPage(page);
      if(!active)return;
      const natural=sheet.getViewport({scale:1});
      const viewport=sheet.getViewport({scale:Math.min(2,1400/Math.max(natural.width,natural.height))});
      target.width=Math.ceil(viewport.width);target.height=Math.ceil(viewport.height);
      render=sheet.render({canvas:target,viewport});await render.promise;
      if(active){setError(false);onReady();}
    })().catch(()=>{if(active)setError(true);});
    return ()=>{active=false;render?.cancel();void task?.destroy().catch(()=>{});};
  },[bytes,page,onReady]);
  return <section><h3>Proposal PDF</h3>
    <div className={styles.toolbar}>
      <button type="button" aria-label="Previous PDF page" title="Previous PDF page" disabled={page<=1} onClick={()=>setPage(n=>n-1)}><ChevronLeft size={16}/></button>
      <span>Page {page} of {pages||'...'}</span>
      <button type="button" aria-label="Next PDF page" title="Next PDF page" disabled={page>=pages} onClick={()=>setPage(n=>n+1)}><ChevronRight size={16}/></button>
      {url&&<a href={url} download="proposal.pdf"><Download size={16} aria-hidden="true"/> Download exact PDF</a>}
    </div>
    {error&&<p role="alert">This PDF page could not be previewed.</p>}
    <canvas ref={canvas} aria-label={'Proposal PDF page '+page} className={styles.pdfCanvas}/>
  </section>;
}
