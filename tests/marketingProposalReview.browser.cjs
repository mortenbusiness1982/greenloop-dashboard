/* eslint-disable @typescript-eslint/no-require-imports -- Disposable browser acceptance only. */
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');

// Coordinator supplies a loopback dashboard targeting an isolated Marketing API,
// a synthetic OWNER and its ingestor-only append callback. No ingest from Chrome.
async function reviewWorkflow({origin,token,id,company,r1,r2,appendRevision,viewport,setupFixture,onQueue,onRecord}){
  assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);assert.match(id,/^[a-f0-9-]{36}$/);
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const ctx=await browser.newContext({viewport:viewport||{width:1280,height:850},locale:'en-US',serviceWorkers:'block'});
    const page=await ctx.newPage(),violations=[],writes=[];
    await page.addInitScript(t=>{localStorage.setItem('greenloop_jwt',t);localStorage.setItem('greenloop_dashboard_language','en');},token);
    await page.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url());
      if(['blob:','data:'].includes(u.protocol))return route.continue();
      if(u.origin!==origin)return route.abort();
      if(!u.pathname.startsWith('/api/'))return route.continue();
      if(!u.pathname.startsWith('/api/marketing/'))return route.fulfill({status:403,json:{}});
      if(u.searchParams.has('q')||decodeURIComponent(u.search).includes(company)){violations.push('query leakage');return route.abort();}
      if(req.method()!=='GET'){
        if(req.method()==='POST'&&u.pathname==='/api/marketing/proposals/search')assert.equal(req.postDataJSON().q,company);
        else if(req.method()==='POST'&&u.pathname==='/api/marketing/proposals/'+id+'/owner-reviews')writes.push(req.postDataJSON());
        else {violations.push('unexpected mutation');return route.abort();}
      }
      return setupFixture?setupFixture(route):route.continue();
    });
    const button=name=>page.getByRole('button',{name,exact:true});
    const row=page.locator('#marketing-row-'+id);
    await page.goto(origin+'/admin/marketing');
    await row.waitFor();if(onQueue)await onQueue(page,row);
    await page.getByRole('searchbox',{name:'Search proposals'}).fill(company);
    const search=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/marketing/proposals/search' && r.request().method()==='POST');
    await button('Apply search').click();assert.ok((await search).ok());await row.click();
    async function content(rev,data){
      await page.getByText(data.subject,{exact:true}).first().waitFor();
      assert.equal(await page.locator('[data-marketing-email]').textContent(),data.body);
      assert.equal(await page.getByLabel('Immutable revision').inputValue(),String(rev));
      await page.getByText(data.contentSha256,{exact:true}).first().waitFor();
      await button('Load and verify stored PDF').click();
      const canvas=page.locator('article canvas:visible');await canvas.waitFor();
      assert.ok(await canvas.evaluate(c=>c.width>100&&c.height>100&&c.getBoundingClientRect().width>200));
      const actual=await page.getByRole('link',{name:'Download exact PDF'}).evaluate(async link=>{
        const bytes=await (await fetch(link.href)).arrayBuffer();
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
      });assert.equal(actual,data.pdfSha256);
    }
    async function decide(decision,comments,expected,rev,data){
      await page.getByLabel('Decision',{exact:true}).selectOption(decision);
      await page.getByLabel('Owner comments').fill(comments);
      await button('Review decision').click();assert.equal(writes.length,rev-1);
      const result=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith('/owner-reviews'));
      await button('Confirm owner decision').click();const response=await result;
      assert.ok(response.ok());const state=await response.json();assert.equal(state.owner_review_status,expected);assert.equal(state.send_authorized,false);
      assert.equal(writes.at(-1).revision,rev);assert.equal(writes.at(-1).content_sha256,data.contentSha256);
      assert.equal(writes.at(-1).expected_state_version,state.state_version-1);
      await page.getByText(expected,{exact:true}).first().waitFor();
      await page.getByText(comments,{exact:true}).first().waitFor();
    }
    await content(1,r1);if(onRecord)await onRecord(page);
    await decide('REQUEST_CHANGES','Aclarar el alcance de la propuesta.','CHANGES_REQUESTED',1,r1);
    const appended=await appendRevision();const revised=r2||appended;
    await button('Refresh records').click();await content(2,revised);
    await page.getByLabel('Immutable revision').selectOption('1');await content(1,r1);
    assert.equal(await button('Review decision').count(),0);
    await page.getByLabel('Immutable revision').selectOption('2');await content(2,revised);
    await decide('APPROVE','Revisión corregida; solo preparación.','APPROVED_FOR_PREPARATION',2,revised);
    await page.reload();await page.getByText('APPROVED_FOR_PREPARATION',{exact:true}).first().waitFor();
    assert.equal(await page.getByLabel('Decision',{exact:true}).locator('option[value=APPROVE]').isDisabled(),true);
    assert.deepEqual(writes.map(b=>b.decision),['REQUEST_CHANGES','APPROVE']);assert.deepEqual(violations,[]);
    assert.ok(!page.url().includes(company));
    return {decisions:writes.map(b=>({revision:b.revision,decision:b.decision})),send_authorized:false};
  }finally{await browser.close();}
}
module.exports={reviewWorkflow};
