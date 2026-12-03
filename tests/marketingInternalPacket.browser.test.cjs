/* eslint-disable @typescript-eslint/no-require-imports -- Loopback dashboard with in-memory owner API responses. */
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {mkdtemp}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.TEST_DASHBOARD_ORIGIN;
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const token='fixture.'+Buffer.from(JSON.stringify({userId:'synthetic-owner',role:'admin',exp:4102444800})).toString('base64url')+'.test';
const id='11111111-1111-4111-8111-111111111111',base='proposals/'+id;
const sha=b=>createHash('sha256').update(b).digest('hex');
async function exercise(browser,pdf,dir,es){
  const lang=es?'es':'en',pick=(en,spanish)=>es?spanish:en;
  const ctx=await browser.newContext({viewport:es?{width:390,height:844}:{width:1400,height:900},serviceWorkers:'block'});
  try{
    const page=await ctx.newPage(),violations=[],writes=[],events=[];
    page.on('pageerror',e=>violations.push(e.message));
    const email={subject:'Revisión interna',body:'Texto sintético. <img src="https://pixel.invalid/">\r\nSin envío.'};
    const observed='2026-12-01T10:00:00Z',company={name:'Agencia Sintética',domain:'agencia.example'};
    const content={internal_only:true,company,lead_id:'MKI-'+sha(company.domain),sector:'internal-drafts',proposal_type:'INITIAL',synthetic_fixture:true,
      contact:{recipient_ref:'mki-'+sha(company.domain),display_name:null,decision_role:null,observed_at:observed,verified_at:null,email_status:'verified'},
      email,email_text:'Asunto: '+email.subject+'\r\n\r\n'+email.body,evidence:{url:'https://agencia.example/',fact:'Fuente sintética.',retrieved_at:observed},
      pdf:{sha256:sha(pdf),size_bytes:pdf.length,filename:'proposal.pdf',content_type:'application/pdf'},
      template_sha256:sha('template'),playbook_sha256:sha('playbook'),stage_receipts:Object.fromEntries(['research','enrichment','proposal','email'].map(k=>[k,sha(k)]))};
    content.email_sha256=sha(content.email_text);
    const state={internal_only:true,proposal_id:id,revision:1,content_sha256:sha(JSON.stringify(content)),state_version:1,status:'drafted',mike_verdict:null,
      owner_review_status:'PENDING',send_authorized:false,queue_state:'drafted',campaign:'Fixture'};
    const revision=()=>({proposal_id:id,revision:1,content_sha256:state.content_sha256,created_at:observed,task_id:'fixture',content});
    await page.addInitScript(token=>{localStorage.setItem('greenloop_jwt',token);localStorage.setItem('greenloop_dashboard_language','en');},token);
    await ctx.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==origin){if(u.hostname==='pixel.invalid')violations.push('email loaded remote content');return route.abort();}
      if(!u.pathname.startsWith('/api/'))return route.continue();
      if(!u.pathname.startsWith('/api/marketing/'))return route.fulfill({status:403,json:{}});
      const key=u.pathname.slice('/api/marketing/'.length);
      assert.equal(req.headers().authorization,'Bearer '+token);
      if(req.method()==='GET'){
        if(key==='capabilities')return route.fulfill({json:{enabled:true,user_id:'synthetic-owner',role:'OWNER',send_authorized:false,
          capabilities:['marketing.read','marketing.contact.read','marketing.owner.review','marketing.owner.queue']}});
        if(key==='proposals')return route.fulfill({json:{items:[{...state,company,recipient:null,email_subject:email.subject,sector:content.sector,synthetic_fixture:true}],has_more:false}});
        if(key===base)return route.fulfill({json:{...state,recipient:null,current:revision()}});
        if(key===base+'/history')return route.fulfill({json:{revisions:[{proposal_id:id,revision:1,content_sha256:state.content_sha256}],owner_reviews:events,events:[],
          pagination:{offset:0,limit:10,next_offset:null,has_more:{revisions:false,events:false,owner_reviews:false}}}});
        if(key===base+'/revisions/1/pdf')return route.fulfill({contentType:'application/pdf',body:pdf});
      }else if(req.method()==='POST'){
        const b=req.postDataJSON();writes.push(b.decision||b.queue_state);assert.equal(b.expected_state_version,state.state_version);
        if(key===base+'/owner-reviews'&&['REQUEST_CHANGES','REJECT'].includes(b.decision)){
          assert.equal(b.revision,1);assert.equal(b.content_sha256,state.content_sha256);assert.ok(b.idempotency_key);
          state.owner_review_status=b.decision==='REJECT'?'REJECTED':'CHANGES_REQUESTED';state.state_version++;
          events.push({...b,id:'fixture-'+state.state_version,proposal_id:id,state_version:state.state_version,created_at:observed});
          return route.fulfill({json:state});
        }
        if(key===base+'/queue'&&b.queue_state==='saved_for_later'){state.queue_state=b.queue_state;state.campaign=b.campaign;state.state_version++;return route.fulfill({json:state});}
      }
      violations.push(req.method()+' '+key);return route.fulfill({status:403,json:{}});
    });
    await page.goto(origin+'/admin/marketing');
    const row=page.locator('#marketing-row-'+id);await row.waitFor();
    const spanish=page.getByRole('button',{name:'ES',exact:true});
    if(es)await spanish.click();
    const badge=pick('Internal only','Solo uso interno'),ineligible=pick('Not eligible for approval or sending','No apto para aprobación ni envío');
    assert.ok((await row.innerText()).includes(badge+' · '+ineligible));
    await page.screenshot({path:path.join(dir,lang+'-queue.png')});
    await row.click();
    const article=page.locator('article'),button=name=>article.getByRole('button',{name,exact:true});
    await article.getByText(badge,{exact:true}).waitFor();await article.getByText(ineligible,{exact:false}).first().waitFor();
    await article.getByText(pick('Apollo email status: verified. Not cleared for outreach.','Estado del correo en Apollo: verificado. No autorizado para contacto comercial.'),{exact:true}).waitFor();
    assert.equal(await article.locator('[data-marketing-email]').textContent(),email.body);
    assert.equal(await article.locator('#marketing-email img,#marketing-email iframe').count(),0);
    // Locate the value in the same definition entry as its label.
    const entry=label=>article.locator('div').filter({has:page.locator('dt').filter({hasText:new RegExp('^'+label+'$')})}).locator(':scope > dd');
    assert.equal(await entry(pick('Observed at','Fecha de observación')).textContent(),observed);
    assert.equal(await entry(pick('Recorded verification date','Fecha de verificación registrada')).textContent(),pick('Not recorded','No consta'));
    const decisions=article.locator('#marketing-owner-review select'),queues=article.locator('form select').first();
    assert.deepEqual(await decisions.locator('option').evaluateAll(opts=>opts.map(o=>o.value)),['REQUEST_CHANGES','REJECT']);
    assert.deepEqual(await queues.locator('option').evaluateAll(opts=>opts.map(o=>o.value)),['drafted','saved_for_later','disregarded','deleted']);
    assert.equal(await button('Reveal authorized business email').count(),0);
    await page.screenshot({path:path.join(dir,lang+'-detail.png')});
    await button(pick('Load and verify stored PDF','Cargar y verificar el PDF guardado')).click();
    const canvas=article.locator('canvas:visible');await canvas.waitFor();
    assert.ok(await canvas.evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===0&&v<100)));
    const exact=await article.getByRole('link',{name:pick('Download exact PDF','Descargar PDF original')}).evaluate(async a=>{
      const bytes=await (await fetch(a.href)).arrayBuffer();return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    });assert.equal(exact,sha(pdf));
    await canvas.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(dir,lang+'-pdf.png')});
    for(const [decision,status] of [['REQUEST_CHANGES','CHANGES_REQUESTED'],['REJECT','REJECTED']]){
      await decisions.selectOption(decision);await article.locator('textarea').fill('Synthetic '+decision);
      await button(pick('Review decision','Revisar decisión')).click();assert.ok(!writes.includes(decision));
      await button(pick('Confirm owner decision','Confirmar decisión')).click();await article.getByText(status,{exact:true}).first().waitFor();
    }
    await queues.selectOption('saved_for_later');
    const saved=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith('/queue'));
    await button(pick('Save filing','Guardar clasificación')).click();assert.ok((await saved).ok());
    assert.deepEqual(writes,['REQUEST_CHANGES','REJECT','saved_for_later']);
    // A separate deep-link projection without an Apollo claim or an email must remain reviewable.
    content.contact.email_status=null;content.email=null;delete content.email_text;state.content_sha256=sha(JSON.stringify(content));
    await page.reload();await article.locator('#marketing-recipient').waitFor();if(es)await spanish.click();
    await article.getByText(pick('Not cleared for outreach.','No autorizado para contacto comercial.'),{exact:true}).waitFor();
    await article.getByText(pick('No email content recorded on this revision.','No consta el contenido del correo en esta revisión.'),{exact:true}).waitFor();
    assert.equal(await article.locator('option[value=APPROVE],option[value=ready_to_send]').count(),0);
    assert.deepEqual(violations,[]);console.log('PASS',lang,'internal owner queue, exact email/PDF, clearance and dates, confirmed corrections/reject and non-ready filing');
  }finally{await ctx.close();}
}
async function run(){
  const browser=await chromium.launch({channel:'chrome',headless:true}),dir=await mkdtemp(path.join(tmpdir(),'internal-owner-view-'));
  try{
    const sample=await browser.newPage();await sample.setContent('<h1>Propuesta de prueba interna</h1><p>Solo para revisión.</p>');
    const pdf=await sample.pdf({width:'600px',height:'400px'});await sample.close();
    for(const es of [false,true])await exercise(browser,pdf,dir,es);
    console.log('Synthetic screenshots:',dir);
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
