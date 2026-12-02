'use strict';
// Called by the paired API's disposable PostgreSQL test after a signed Studio submission.
const assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path');
const {once}=require('node:events'),{spawn}=require('node:child_process');
exports.inspectStored=async function({apiPort,token,id,email}){
  assert.ok(process.env.NODE_TEST_CONTEXT&&Number.isInteger(apiPort)&&apiPort>0&&apiPort<65536);
  const probe=http.createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
  const port=probe.address().port;await new Promise(r=>probe.close(r));
  const origin='http://127.0.0.1:'+port,proc=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{
    cwd:path.join(__dirname,'..'),env:{PATH:process.env.PATH,HOME:process.env.HOME,NEXT_TELEMETRY_DISABLED:'1',
      MARKETING_DASHBOARD_ENABLED:'true',MARKETING_AGENT_DRAFT_READ_ENABLED:'true',MARKETING_OWNER_DRAFTS_ENABLED:'false',MARKETING_API_ORIGIN:'http://127.0.0.1:'+apiPort},stdio:'ignore'});
  const closed=once(proc,'exit');let browser;
  try{
    let up=false;for(let i=0;i<60&&!up&&proc.exitCode===null;i++){try{up=(await fetch(origin+'/admin/marketing')).ok;}catch{}
      if(!up)await new Promise(r=>setTimeout(r,200));}assert.ok(up,'local dashboard build must be ready');
    browser=await require(process.env.PLAYWRIGHT_MODULE||'playwright').chromium.launch({channel:'chrome',headless:true});
    const page=await browser.newPage({locale:'en-US',serviceWorkers:'block'}),writes=[];
    await page.route('**/*',r=>{const u=new URL(r.request().url());if(u.protocol==='blob:'||u.protocol==='data:')return r.continue();
      if(u.origin!==origin)return r.abort();if(r.request().method()!=='GET'){writes.push(u.pathname);return r.abort();}
      if(u.pathname.startsWith('/api/')&&!u.pathname.startsWith('/api/marketing/'))return r.fulfill({status:403,json:{}});
      return r.continue();});
    await page.addInitScript(v=>localStorage.setItem('greenloop_jwt',v),token);
    await page.goto(origin+'/admin/marketing?ownerDraft='+id);
    for(let i=0;i<2;i++){if(i)await page.reload();await page.getByText('Stored draft verified.').waitFor();
      assert.equal(await page.locator('article pre:visible').textContent(),email);
      assert.equal(await page.getByRole('button',{name:'Upload draft',includeHidden:true}).count(),0);
      assert.equal(await page.locator('input[type=file]').count(),0);
      await page.getByText(/Pages previewed.*1 \/ 1/).waitFor();}
    assert.deepEqual(writes,[]);
  }finally{if(browser)await browser.close();if(proc.exitCode===null)proc.kill('SIGTERM');await closed;}
};
