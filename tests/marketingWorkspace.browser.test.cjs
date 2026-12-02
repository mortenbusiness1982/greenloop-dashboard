/* eslint-disable @typescript-eslint/no-require-imports -- Loopback-only browser regression. */
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.TEST_DASHBOARD_ORIGIN;
assert.equal(new URL(origin).hostname,'127.0.0.1');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const jwt='fixture.'+Buffer.from(JSON.stringify({userId:'same-user',role:'admin',exp:4102444800})).toString('base64url');
const owner=jwt+'.one',reader=jwt+'.two';
const pdf=Buffer.from('%PDF-'+'.'.repeat(160));
const digest=createHash('sha256').update(pdf).digest('hex');
const contactDigest=createHash('sha256').update('private@example.invalid').digest('hex');
const html='<html><body><p>HTML-only wording</p><img src="https://mail.example.invalid/pixel"></body></html>';
function revision(id,n){
  return {proposal_id:id,revision:n,content_sha256:id+'-'+n,task_id:null,packet_sha256:'packet',review_manifest_sha256:'manifest',created_at:'2026-12-01',
    content:{company:{name:id===A?'Company A':'Company B',domain:'fixture.invalid'},lead_id:'test',sector:'test',proposal_type:'INITIAL',
      synthetic_fixture:true,commercial_stage:'draft',contact:{display_name:'Fixture',email_sha256:contactDigest},evidence:[],stage_history:[],
      email:{subject:'Subject '+n,body:'Plain wording '+n,html},pdf:{sha256:digest,size_bytes:pdf.length},templates:{assets:[]}}};
}
function state(id){
  return {proposal_id:id,revision:2,state_version:12,content_sha256:id+'-2',status:'drafted',send_authorized:false,
    owner_review_status:'PENDING',mike_verdict:null};
}
function event(id,index){
  return {id:'event-'+index,proposal_id:id,revision:2,content_sha256:id+'-2',state_version:index+2,verdict:'OBSERVED',comments:'Synthetic observation '+index};
}
function history(id,offset){
  return {revisions:offset?[]:[1,2].map(n=>{const meta=revision(id,n);delete meta.content;return meta;}),
    events:offset?[event(id,10)]:Array.from({length:10},(_,i)=>event(id,i)),owner_reviews:[],
    pagination:{offset,limit:10,next_offset:offset?null:10,has_more:{revisions:false,events:!offset,owner_reviews:false}}};
}
async function run(){
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const context=await browser.newContext();
    const page=await context.newPage();
    const calls=[],unexpected=[];
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==origin){
        if(url.hostname==='mail.example.invalid')unexpected.push(url.href);
        return route.abort();
      }
      if(!url.pathname.startsWith('/api/'))return route.continue();
      if(!url.pathname.startsWith('/api/marketing/'))return route.fulfill({status:403,json:{}});
      const path=url.pathname.slice('/api/marketing/'.length),auth=req.headers().authorization;
      calls.push({path,auth,method:req.method()});
      const privateRole=auth==='Bearer '+owner;
      const [,id,kind,n,artifact]=path.split('/');
      let data;
      if(path==='capabilities')data={enabled:true,user_id:'same-user',role:privateRole?'owner':'reader',send_authorized:false,capabilities:['marketing.read',...(privateRole?['marketing.contact.read','marketing.owner.review']:[])]};
      else if(path==='proposals')data={items:(privateRole?[A,B]:[B]).map(id=>({...state(id),...revision(id,2).content}))};
      else if([A,B].includes(id)){
        if(!kind)data={...state(id),current:revision(id,2)};
        else if(kind==='history'&&url.searchParams.get('limit')==='10')data=history(id,Number(url.searchParams.get('offset')));
        else if(kind==='revisions'&&!artifact)data=revision(id,Number(n));
        else if(artifact==='pdf'&&privateRole)return route.fulfill({contentType:'application/pdf',body:pdf});
        else if(artifact==='contact'&&privateRole)data={professional_email:'private@example.invalid',email_sha256:contactDigest};
        else if(kind==='owner-reviews'&&privateRole&&req.method()==='POST'){
          assert.equal(req.postDataJSON().content_sha256,A+'-2');data=state(id);
        }
      }
      if(!data)unexpected.push(path);
      return route.fulfill({status:data?200:403,json:data||{}});
    });
    await page.addInitScript(token=>{
      localStorage.setItem('greenloop_jwt',token);localStorage.setItem('greenloop_dashboard_language','en');
      const fetch=window.fetch.bind(window);
      window.revoked=[];const revoke=URL.revokeObjectURL.bind(URL);
      URL.revokeObjectURL=url=>{window.revoked.push(url);revoke(url);};
      window.fetch=async(input,init)=>{
        const path=String(input),response=await fetch(input,init);
        if(window.hold && path.includes('/api/marketing/') && path.endsWith(window.hold)){
          window.heldSignal=init.signal;
          // Model a transport that has the bytes and resolves even after cancellation.
          const bytes=await response.arrayBuffer();
          await new Promise(resolve=>{window.release=resolve;});
          return new Response(bytes,{headers:response.headers,status:response.status});
        }
        return response;
      };
    },owner);
    await page.goto(origin+'/admin/marketing?proposal='+A+'&revision=1');
    const button=name=>page.getByRole('button',{name});
    const shown=async text=>page.getByText(text,{exact:true}).first().waitFor();
    const hold=async suffix=>page.evaluate(s=>{window.hold=s;window.release=null;},suffix);
    const pending=async()=>page.waitForFunction(()=>!!window.release);
    const release=async()=>{
      await page.waitForFunction(()=>window.heldSignal?.aborted);
      await page.evaluate(async()=>{window.hold=null;window.release();await new Promise(r=>setTimeout(r,0));});
    };
    await shown('Plain wording 1');
    assert.equal(await page.locator('article pre').textContent(),html);
    assert.equal(await page.locator('article img, article iframe').count(),0);
    assert.equal(await button('Review decision').count(),0);
    await button('Next history page').click();
    await shown('Synthetic observation 10');
    assert.equal(await button('Next history page').isDisabled(),true);
    await button('Previous history page').click();
    await shown('Synthetic observation 0');
    await page.getByLabel('Immutable revision').selectOption('2');
    await shown('Plain wording 2');
    console.log('PASS bounded history, deep-linked historical content, inert full HTML and plain email');

    await hold('/owner-reviews');
    await page.getByLabel('Owner comments').fill('Synthetic change request');
    await button('Review decision').click();await button('Confirm owner decision').click();await pending();
    await button('Back to proposals').click();await button(/Company B/).click();await page.getByRole('heading',{name:'Company B',exact:true}).waitFor();
    const headCount=calls.filter(c=>c.path==='proposals/'+A).length;
    await release();
    assert.equal(calls.filter(c=>c.path==='proposals/'+A).length,headCount);
    assert.equal(await page.getByRole('heading',{name:'Company B',exact:true}).count(),1);
    console.log('PASS late owner save A cannot reload A over B');

    await button('Reveal authorized business email').click();await shown('private@example.invalid');
    await button('Load and verify stored PDF').click();
    const link=page.getByRole('link',{name:'Download exact PDF'});await link.waitFor();
    const blob=await link.getAttribute('href');
    await page.getByLabel('Owner comments').fill('Unsubmitted private comment');await button('Review decision').click();
    // Same user ID and dashboard role, different bearer. A real second tab triggers storage.
    const second=await page.context().newPage();
    await second.goto(origin+'/favicon.ico');await second.evaluate(t=>localStorage.setItem('greenloop_jwt',t),reader);await second.close();
    await shown('Marketing role: reader');
    await page.waitForFunction(u=>window.revoked.includes(u),blob);
    assert.equal(await page.getByText('private@example.invalid').count(),0);
    assert.equal(await link.count(),0);assert.equal(await button('Confirm owner decision').count(),0);
    assert.equal(new URL(page.url()).searchParams.has('proposal'),false);
    await button(/Company B/).click();await shown('Plain wording 2');
    for(const name of ['Reveal authorized business email','Load and verify stored PDF','Review decision'])assert.equal(await button(name).count(),0);
    console.log('PASS credential rotation revokes blob URL and clears revealed data, selection and owner confirmation');

    const rotate=async token=>page.evaluate(t=>{localStorage.setItem('greenloop_jwt',t);window.dispatchEvent(new Event('greenloop-auth-change'));},token);
    for(const [suffix,action] of [['/contact','Reveal authorized business email'],['/pdf','Load and verify stored PDF']]){
      await rotate(owner);await shown('Marketing role: owner');await button(/Company A/).click();
      await hold(suffix);await button(action).click();await pending();await rotate(reader);
      await shown('Marketing role: reader');await release();
      assert.equal(await page.getByText('private@example.invalid').count(),0);assert.equal(await link.count(),0);
    }
    await rotate(owner);await shown('Marketing role: owner');await hold('/'+A);
    await button(/Company A/).click();await pending();await rotate(reader);
    await shown('Marketing role: reader');await button(/Company B/).click();
    await shown('Plain wording 2');await release();
    assert.equal(await page.getByRole('heading',{name:'Company B',exact:true}).count(),1);
    assert.equal(await page.getByText('Company A',{exact:true}).count(),0);
    assert.deepEqual(unexpected,[]);
    assert.equal(calls.filter(c=>c.auth==='Bearer '+reader&&(/\/(contact|pdf)$/.test(c.path)||c.method!=='GET')).length,0);
    assert.deepEqual(calls.filter(c=>c.method!=='GET').map(c=>c.path),['proposals/'+A+'/owner-reviews']);
    console.log('PASS pending private reads cancelled, no reader writes, remote email loads or sends');
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
