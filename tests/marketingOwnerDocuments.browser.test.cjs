/* eslint-disable @typescript-eslint/no-require-imports -- Disposable loopback browser integration. */
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createHash}=require('node:crypto');
const fs=require('node:fs/promises');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const hash=s=>createHash('sha256').update(s).digest('hex');
function fixturePdf(count=1){
  const kids=Array.from({length:count},(_,i)=>(i+3)+' 0 R').join(' ');
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count '+count+' /Kids ['+kids+'] >>',
    ...Array(count).fill('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents '+(3+count)+' 0 R >>')];
  const stream='0 0.6 0 rg 10 10 100 100 re f\n';
  objects.push('<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream');
  let out='%PDF-1.4\n';const offsets=[0];
  for(const [i,obj] of objects.entries()){offsets.push(out.length);out+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';}
  const xref=out.length;
  out+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';
  return Buffer.from(out);
}
const listen=async s=>{s.listen(0,'127.0.0.1');await once(s,'listening');return s.address().port;};
async function main(){
  const pdf=fixturePdf(),email='Exact private fixture\r\n<script>plain text</script>\n';
  const packet={draft_id:'11111111-1111-4111-8111-111111111111',company:'Fixture company',title:'Private document label',email_text:email,
    email_sha256:hash(email),pdf_base64:pdf.toString('base64'),pdf_sha256:hash(pdf)};
  const owner='fixture.'+Buffer.from(JSON.stringify({userId:'owner',role:'admin',exp:4102444800})).toString('base64url')+'.test';
  const reader=owner+'reader';
  const calls=[],rows=new Map();let corrupt=false;
  const api=http.createServer(async(req,res)=>{
    const url=new URL(req.url,'http://127.0.0.1'),path=url.pathname,authorized=req.headers.authorization==='Bearer '+owner;
    calls.push([req.method,path]);
    const json=(status,v)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(v));};
    if(path==='/marketing/v1/capabilities')return json(200,{enabled:true,send_authorized:false,user_id:'fixture',role:authorized?'OWNER':'READER',capabilities:authorized?['marketing.read','marketing.owner.upload']:['marketing.read']});
    if(path==='/marketing/v1/proposals')return json(200,{items:[]});
    if(!authorized)return json(403,{});
    const base='/marketing/v1/owner-drafts';
    if(path===base && req.method==='POST'){
      const chunks=[];for await(const chunk of req)chunks.push(chunk);
      const v=JSON.parse(Buffer.concat(chunks));assert.deepEqual(v,packet);
      const {draft_id,email_sha256,pdf_sha256}=v;
      const receipt={draft_id,email_sha256,pdf_sha256,status:'drafted',send_authorized:false};
      rows.set(draft_id,{...receipt,company:v.company,title:v.title,email_text:v.email_text,created_at:'2026-12-02T00:00:00Z'});return json(201,receipt);
    }
    if(path===base)return json(200,{items:[...rows.values()].map(({draft_id,company,title,status,created_at})=>({draft_id,company,title,status,created_at}))});
    if(path===base+'/'+packet.draft_id && rows.size)return json(200,rows.get(packet.draft_id));
    if(path===base+'/'+packet.draft_id+'/pdf' && rows.size){res.writeHead(200,{'content-type':'application/pdf'});return res.end(corrupt?Buffer.from('bad'):pdf);}
    return json(404,{});
  });
  let proc,browser;try{
    const upstream=await listen(api),probe=http.createServer(),port=await listen(probe);await new Promise(r=>probe.close(r));
    const origin='http://127.0.0.1:'+port;
    proc=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--hostname','127.0.0.1','--port',String(port)],{stdio:['ignore','pipe','pipe'],env:{
      PATH:process.env.PATH,HOME:process.env.HOME,NEXT_TELEMETRY_DISABLED:'1',MARKETING_DASHBOARD_ENABLED:'true',MARKETING_OWNER_DRAFTS_ENABLED:'true',
      MARKETING_API_ORIGIN:'http://127.0.0.1:'+upstream}});
    let logs='';for(const s of [proc.stdout,proc.stderr])s.on('data',d=>{logs=(logs+d).slice(-6000);});
    let ready=false;for(let i=0;i<120&&!ready;i++){try{ready=(await fetch(origin+'/admin/marketing')).ok;}catch{}if(!ready)await new Promise(r=>setTimeout(r,250));}
    assert.ok(ready,logs);browser=await chromium.launch({channel:'chrome',headless:true});const page=await browser.newPage();
    page.on('response',r=>{if(r.url().includes('/api/marketing/')&&r.status()>=400)console.log('Fixture BFF',r.request().method(),new URL(r.url()).pathname,r.status());});
    await page.route('**/*',route=>{
      const u=new URL(route.request().url());
      if(u.protocol==='blob:')return route.continue();
      if(u.origin!==origin)return route.abort();
      if(u.pathname.startsWith('/api/')&&!u.pathname.startsWith('/api/marketing/'))return route.fulfill({status:403,json:{}});
      return route.continue();
    });
    await page.addInitScript(t=>{localStorage.setItem('greenloop_jwt',t);},owner);
    const response=await page.goto(origin+'/admin/marketing');
    assert.equal(response.headers()['x-frame-options'],'DENY');assert.match(response.headers()['content-security-policy'],/frame-ancestors 'none'/);
    const other=await fetch(origin+'/admin/outreach');assert.notEqual(other.headers.get('x-frame-options'),'DENY');assert.doesNotMatch(other.headers.get('content-security-policy')||'',/frame-ancestors 'none'/);
    const denied=page.waitForEvent('console',m=>/frame-ancestors|refused to display.*frame/i.test(m.text()));
    await page.evaluate(()=>{const frame=document.createElement('iframe');frame.id='frame-probe';frame.src='/admin/marketing';document.body.appendChild(frame);});
    await denied;await page.locator('#frame-probe').evaluate(f=>f.remove());
    const file=page.getByLabel('Choose draft packet'),confirm=page.getByRole('button',{name:'Confirm private draft upload'});
    const choose=v=>file.setInputFiles({name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(v))});
    const posts=()=>calls.filter(([m])=>m==='POST').length;
    const upper={...packet,draft_id:'AAAAAAAA-1111-4111-8111-111111111111'};
    await choose(upper);await page.getByText('Invalid packet values.').waitFor();
    assert.equal(await confirm.count(),0);await page.getByRole('button',{name:'Back to drafts'}).click();
    const upperReply=await fetch(origin+'/api/marketing/owner-drafts',{method:'POST',headers:{origin,authorization:'Bearer '+owner,'content-type':'application/json'},body:JSON.stringify(upper)});
    assert.equal(upperReply.status,400);
    const withPdf=b=>({...packet,pdf_sha256:hash(b),pdf_base64:b.toString('base64')});
    for(const [b,msg] of [[Buffer.from('%PDF-1.4\n'+'incomplete '.repeat(16)+'\n%%EOF'),'This PDF could not be fully previewed.'],[fixturePdf(9),'PDF preview limited to eight pages.']]){
      await choose(withPdf(b));await page.getByRole('alert').filter({hasText:msg}).waitFor();assert.equal(await confirm.isDisabled(),true);
      await page.getByRole('button',{name:'Cancel',exact:true}).click();
    }
    const nextPage=page.getByRole('button',{name:'Next PDF page'}),previousPage=page.getByRole('button',{name:'Previous PDF page'});
    await choose(withPdf(fixturePdf(2)));await page.getByText('Pages previewed: 1 / 2').waitFor();assert.equal(await confirm.isDisabled(),true);
    await nextPage.click();await page.getByText('Pages previewed: 2 / 2').waitFor();assert.equal(await confirm.isEnabled(),true);
    await page.evaluate(()=>{window.repaintGuard=[];new MutationObserver(()=>{
      if([...document.querySelectorAll('[role=status]')].some(s=>s.textContent==='Rendering page…')){
        const b=[...document.querySelectorAll('button')].find(x=>x.textContent==='Confirm private draft upload');if(b)window.repaintGuard.push(b.disabled);}
    }).observe(document.querySelector('article'),{subtree:true,attributes:true,childList:true,characterData:true});});
    await previousPage.click();await page.getByLabel('Proposal PDF page 1').waitFor();
    const guard=await page.evaluate(()=>window.repaintGuard);assert.ok(guard.length&&guard.every(Boolean));
    // Fail page two's real PDF.js canvas render after a formerly complete preview.
    await page.evaluate(()=>{const target=document.querySelector('canvas'),original=target.getContext.bind(target);
      target.getContext=(...args)=>{if(args[0]==='2d')throw Error('fixture: drawing context lost');return original(...args);};});
    await nextPage.click();await page.getByRole('alert').filter({hasText:'This PDF could not be fully previewed.'}).waitFor();
    assert.equal(await confirm.isDisabled(),true);assert.equal(await nextPage.isDisabled(),true);assert.equal(posts(),0);
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    await choose({...packet,email_sha256:'0'.repeat(64)});await page.getByText('Email SHA-256 mismatch.').waitFor();await page.getByRole('button',{name:'Back to drafts'}).click();
    await choose({...packet,pdf_sha256:'0'.repeat(64)});await page.getByText('PDF SHA-256 mismatch.').waitFor();await page.getByRole('button',{name:'Back to drafts'}).click();
    await choose(packet);await page.waitForFunction(()=>document.querySelector('canvas')?.getContext('2d').getImageData(60,300,1,1).data[1]>0);
    await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='Confirm private draft upload'&&!b.disabled));
    assert.equal(await page.locator('article pre').textContent(),email);
    const download=page.waitForEvent('download');await page.getByRole('link',{name:'Download exact PDF'}).click();assert.equal(hash(await fs.readFile(await (await download).path())),packet.pdf_sha256);
    await confirm.evaluate(b=>b.click());assert.equal(posts(),0);
    await page.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(posts(),0);assert.equal(await confirm.count(),0);
    await choose(packet);await confirm.dblclick();await page.getByText('Stored draft verified.').waitFor();assert.equal(posts(),1);
    assert.equal(new URL(page.url()).search,'?ownerDraft='+packet.draft_id);
    assert.ok(calls.some(([m,p])=>m==='GET'&&p.endsWith('/'+packet.draft_id)));assert.ok(calls.some(([m,p])=>m==='GET'&&p.endsWith('/pdf')));
    const detail=page.getByRole('article',{name:'Private document preview'});assert.equal(await detail.getByRole('button',{name:/approve|send|confirm/i}).count(),0);
    await page.setViewportSize({width:390,height:844});await page.reload();await page.getByText('Stored draft verified.').waitFor();
    assert.ok(await page.locator('article').evaluate(el=>el.getBoundingClientRect().right<=window.innerWidth));
    const storage=await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]));for(const s of [packet.title,packet.company,packet.pdf_base64,packet.email_sha256])assert.equal(storage.includes(s),false);
    await page.getByRole('button',{name:'Back to drafts'}).click();await page.getByRole('searchbox').fill('no match');await page.getByText('No matching drafts.').waitFor();
    await page.getByRole('searchbox').fill('private');corrupt=true;await page.getByRole('button',{name:/Fixture company/}).click();await page.getByText('Stored draft could not be verified.').waitFor();
    assert.equal(await page.locator('article pre, article canvas').count(),0);
    const csrf=await fetch(origin+'/api/marketing/owner-drafts',{method:'POST',headers:{authorization:'Bearer '+owner,origin:'https://other.invalid','content-type':'application/json'},body:JSON.stringify(packet)});assert.equal(csrf.status,403);
    await page.evaluate(t=>{localStorage.setItem('greenloop_jwt',t);window.dispatchEvent(new Event('greenloop-auth-change'));},reader);
    await page.getByText('Marketing role: READER').waitFor();assert.equal(await file.count(),0);
    assert.equal((await fetch(origin+'/api/marketing/owner-drafts',{headers:{authorization:'Bearer '+reader}})).status,403);
    assert.equal(posts(),1);assert.equal(calls.some(([,p])=>/send|approv|outreach/.test(p)),false);
    console.log('PASS authenticated loopback browser + BFF: verify, cancel, download, confirm once, independent reads, deep link, search, tamper, session rotation and CSRF');
  }finally{if(browser)await browser.close();if(proc&&proc.exitCode===null){const exited=once(proc,'exit');proc.kill('SIGTERM');await exited;}api.closeAllConnections();api.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
