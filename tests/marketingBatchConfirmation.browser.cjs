/* eslint-disable @typescript-eslint/no-require-imports -- Disposable loopback browser fixture, no live API. */
const assert=require('node:assert/strict');
const http=require('node:http');
const path=require('node:path');
const {once}=require('node:events');
const {spawn}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');

async function listen(server){
  server.listen(0,'127.0.0.1');await once(server,'listening');return server.address().port;
}
async function run(){
  const pkg=process.env.TEST_DASHBOARD_PACKAGE;
  assert.ok(pkg&&path.isAbsolute(pkg),'Set TEST_DASHBOARD_PACKAGE to the isolated built dashboard');
  const turn='99999999-9999-4999-8999-999999999999',base='/marketing/v1/batch-requests';
  const row={turn_id:turn,campaign:'Viajes <interno>',domains:['uno.example','dos.example'],max_drafts:1,
    pool_sha256:'a'.repeat(64),scope_sha256:'b'.repeat(64),status:'pending'};
  const token=tag=>'fixture.'+Buffer.from(JSON.stringify({userId:'fixture-'+tag,role:'admin',exp:4102444800})).toString('base64url')+'.test';
  const reader=token('reader'),owner=token('owner'),writes=[],reads=[],unexpected=[];
  let mismatch=false,server,browser;
  const api=http.createServer(async(req,res)=>{
    const reply=(status,v)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(v));};
    const {pathname}=new URL(req.url,'http://fixture.invalid'),auth=req.headers.authorization;
    if(![owner,reader].some(t=>auth==='Bearer '+t))return reply(401,{});
    if(req.method==='GET'){
      if(pathname==='/marketing/v1/capabilities')return reply(200,{enabled:true,role:'OWNER',send_authorized:false,
        capabilities:auth==='Bearer '+owner?['marketing.batch.confirm','marketing.read']:['marketing.read','marketing.owner.review']});
      if(pathname==='/marketing/v1/proposals')return reply(200,{items:[],has_more:false});
      if(pathname===base&&auth==='Bearer '+owner){reads.push(auth);return reply(200,{items:[row]});}
    }
    if(req.method==='POST'&&pathname===base+'/'+turn+'/confirm'&&auth==='Bearer '+owner){
      let raw='';for await(const chunk of req)raw+=chunk;
      writes.push(JSON.parse(raw));row.status='confirmed';return reply(200,mismatch?{...row,campaign:'Changed campaign'}:row);
    }
    unexpected.push(req.method+' '+pathname);reply(403,{});
  });
  try{
    const upstream=await listen(api),reserved=http.createServer(),port=await listen(reserved);await new Promise(r=>reserved.close(r));
    const origin='http://127.0.0.1:'+port;
    server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{
      cwd:pkg,stdio:'ignore',env:{HOME:pkg,PATH:process.env.PATH,TMPDIR:process.env.TMPDIR||'/tmp',NEXT_TELEMETRY_DISABLED:'1',
        MARKETING_DASHBOARD_ENABLED:'true',MARKETING_BATCH_CONFIRM_STAGING:'true',MARKETING_API_ORIGIN:'http://127.0.0.1:'+upstream}});
    for(let i=0;;i++){
      if(await fetch(origin+'/favicon.ico').then(()=>true,()=>false))break;
      assert.ok(i<100&&server.exitCode===null,'Loopback dashboard failed to start');await delay(100);
    }
    browser=await chromium.launch({channel:'chrome',headless:true});
    for(const mode of ['en','es','mismatch','reader']){
      const es=mode==='es',isOwner=mode!=='reader',prior=writes.length,readCount=reads.length;
      mismatch=mode==='mismatch';row.status='pending';
      const ctx=await browser.newContext({serviceWorkers:'block',viewport:es?{width:390,height:844}:{width:1280,height:800}});
      try{
        const page=await ctx.newPage(),mutations=[];
        page.on('pageerror',e=>unexpected.push(e.message));
        await page.addInitScript(t=>{localStorage.setItem('greenloop_jwt',t);localStorage.setItem('greenloop_dashboard_language','en');},isOwner?owner:reader);
        await ctx.route('**/*',route=>{
          const req=route.request(),u=new URL(req.url());
          if(u.origin!==origin)return route.abort();
          if(req.method()!=='GET'){
            mutations.push(req.method()+' '+u.pathname);
            if(req.method()!=='POST'||u.pathname!=='/api/marketing/batch-requests/'+turn+'/confirm')return route.abort();
          }
          if(u.pathname.startsWith('/api/')&&!u.pathname.startsWith('/api/marketing/'))return route.fulfill({status:403,json:{}});
          return route.continue();
        });
        await page.goto(origin+'/admin/marketing');
        await page.getByText('No matching proposals.',{exact:true}).waitFor();
        const batch=page.locator('[data-batch-turn="'+turn+'"]');
        if(!isOwner){
          assert.equal(await batch.count(),0);assert.equal(reads.length,readCount);assert.equal(writes.length,prior);
          assert.deepEqual(mutations,[]);continue;
        }
        if(es)await page.getByRole('button',{name:'ES',exact:true}).click();
        const button=batch.getByRole('button',{name:es?'Confirmar lote':'Confirm batch',exact:true});
        await button.waitFor();assert.equal(await batch.locator('h3').textContent(),row.campaign);
        assert.ok((await batch.innerText()).includes(row.domains.join(', ')));
        assert.match(await batch.innerText(),es?/Máximo de borradores: 1/:/Maximum drafts: 1/);
        assert.equal(await batch.locator('[data-batch-status]').textContent(),es?'Pendiente':'Pending');
        assert.equal(writes.length,prior);assert.deepEqual(mutations,[]);
        await button.click();
        await batch.locator('[data-batch-status="'+(mismatch?'uncertain':'confirmed')+'"]').waitFor();
        assert.equal(await button.count(),0);assert.deepEqual(writes.slice(prior),[{scope_sha256:row.scope_sha256}]);
        assert.deepEqual(mutations,['POST /api/marketing/batch-requests/'+turn+'/confirm']);
        if(!mismatch){
          assert.equal(await batch.locator('[data-batch-status]').textContent(),es?'Confirmado':'Confirmed');
          await page.reload();await batch.locator('[data-batch-status="confirmed"]').waitFor();assert.equal(writes.length,prior+1);
        }
      }finally{await ctx.close();}
      console.log('PASS',mode,'exact click and receipt state');
    }
    assert.deepEqual(unexpected,[]);console.log('PASS no batch read for ordinary owner, no machine operations or other writes');
  }finally{
    if(browser)await browser.close();
    if(server&&server.exitCode===null&&server.signalCode===null){const exited=once(server,'exit');server.kill();await exited;}
    api.closeAllConnections();if(api.listening)await new Promise(r=>api.close(r));
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
