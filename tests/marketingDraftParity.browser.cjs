/* eslint-disable @typescript-eslint/no-require-imports -- Local visual comparison using synthetic data. */
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const net=require('node:net');
const {once}=require('node:events');
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const sha=b=>createHash('sha256').update(b).digest('hex');
const dir=path.join(__dirname,'../docs/evidence/marketing-draft-parity');
const rows=['North Quay Studio','Aster Workshop','Harbor Works'].map((company,i)=>({
  draft_id:'10000000-0000-4000-8000-00000000000'+i,company,
  title:['Refill pilot proposal','Material reuse brief','Return station pilot'][i],
  created_at:'2026-12-0'+(3-i)+'T12:00:00Z',status:'drafted',
}));
const body='Hello,\n\nAttached is the proposal for our refill pilot. It covers the trial location, the return process and the measures for the first four weeks.\n\nBest regards,\nProject team';
const jwt='fixture.'+Buffer.from(JSON.stringify({userId:'fixture',role:'admin',exp:4102444800})).toString('base64url')+'.test';
async function metrics(locator){
  return locator.evaluate(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {x:r.x,width:r.width,height:r.height,font:s.fontSize,weight:s.fontWeight};});
}
async function main(){
  const probe=net.createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));
  const origin='http://127.0.0.1:'+port,proc=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(port)],{
    env:{PATH:process.env.PATH,HOME:process.env.HOME,MARKETING_DASHBOARD_ENABLED:'true',MARKETING_OWNER_DRAFTS_ENABLED:'true',NEXT_TELEMETRY_DISABLED:'1'},stdio:'ignore'});
  let browser;try{
    let up=false;for(let i=0;i<80&&!up;i++){try{up=(await fetch(origin+'/login')).ok;}catch{}if(!up)await new Promise(r=>setTimeout(r,200));}assert.ok(up);
    browser=await chromium.launch({channel:'chrome',headless:true});
    const sample=await browser.newPage();await sample.setContent('<style>body{font:16px sans-serif;color:#21392f;padding:32px}h1{border-top:6px solid #337958;padding-top:24px}th,td{text-align:left;padding:10px;border-bottom:1px solid #aaa}</style><small>NORTH QUAY STUDIO / PROJECT BRIEF</small><h1>Refill pilot proposal</h1><p>A four-week trial of a reusable refill station.</p><table><tr><th>Period</th><th>Activity</th></tr><tr><td>Week 1</td><td>Set up the trial station</td></tr><tr><td>Weeks 2–3</td><td>Record returns and refills</td></tr><tr><td>Week 4</td><td>Review the trial results</td></tr></table>');
    const pdf=await sample.pdf({width:'660px',height:'520px',printBackground:true});await sample.close();
    const emails=rows.map((r,i)=>({id:r.draft_id,organization_name:r.company,lead_name:'Example team',lead_email:'team'+i+'@example.invalid',subject:r.title,
      html_body:'<p>'+body.replaceAll('\n','<br>')+'</p>',status:'drafted',created_at:r.created_at,attachments:[{filename:'proposal.pdf',content:pdf.toString('base64')}]}));
    await fs.mkdir(dir,{recursive:true});
    for(const [size,width,height,lang] of [['desktop',1440,960,'en'],['mobile',390,844,'es']]){
      const observed={};
      for(const view of ['outreach','marketing']){
        const ctx=await browser.newContext({viewport:{width,height},locale:lang,timezoneId:'UTC',serviceWorkers:'block'}),page=await ctx.newPage();
        await page.addInitScript(([token,l])=>{localStorage.setItem('greenloop_jwt',token);localStorage.setItem('greenloop_dashboard_language',l);},[jwt,lang]);
        const bad=[];await ctx.route('**/*',route=>{
          const req=route.request(),u=new URL(req.url()),p=u.pathname;
          if(u.protocol==='blob:'||u.protocol==='data:')return route.continue();
          if(req.method()!=='GET'&&req.method()!=='OPTIONS'){bad.push(req.method());return route.abort();}
          if(p.startsWith('/admin/outreach/emails')){
            if(view!=='outreach')bad.push('cross-workspace read');
            const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'authorization,content-type'};
            return route.fulfill({headers,json:p.endsWith('/emails')?{ok:true,emails}:{ok:true,email:emails[0]}});
          }
          if(u.origin!==origin)return route.abort();
          if(p.startsWith('/api/marketing/')){
            if(view!=='marketing')bad.push('cross-workspace read');
            if(p.endsWith('/pdf'))return route.fulfill({body:pdf,contentType:'application/pdf'});
            const json=p.endsWith('/capabilities')?{enabled:true,role:'OWNER',send_authorized:false,capabilities:['marketing.read','marketing.owner.upload']}:
              p.endsWith('/owner-drafts')?{items:rows}:{...rows[0],send_authorized:false,email_text:body,email_sha256:sha(body),pdf_sha256:sha(pdf)};
            return route.fulfill({json});
          }
          return p.startsWith('/api/')?route.fulfill({status:403,json:{}}):route.continue();
        });
        await page.goto(origin+'/admin/'+view);const marketing=view==='marketing',es=lang==='es';
        const row=page.getByRole('button',{name:/North Quay Studio/}).first();await row.waitFor();await page.evaluate(()=>document.fonts.ready);
        const search=marketing?page.getByRole('searchbox'):page.locator('input[placeholder]:visible').first();
        observed[view]={header:await metrics(page.locator('h1:visible').last()),search:await metrics(search),row:await metrics(row)};
        const shot=async label=>{assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:path.join(dir,size+'-'+view+'-'+label+'.png'),animations:'disabled',
          mask:!marketing&&label==='record'?[page.frameLocator('iframe:visible').locator('table[role=presentation]')]:[],maskColor:'#edf2ef'});};
        await shot('queue');
        if(marketing){
          const company=page.getByLabel(es?'Empresa':'Company',{exact:true}),date=page.getByLabel(es?'Fecha de creación':'Creation date');
          await company.selectOption(rows[1].company);await page.getByText((es?'Borradores':'Drafts')+' · 1',{exact:true}).waitFor();assert.equal(await row.count(),0);await company.selectOption('');
          await date.selectOption('2026-12-01');assert.equal(await row.count(),0);await date.selectOption('');
        }
        await row.click();
        if(marketing){await page.getByText(es?'Páginas vistas: 1 / 1':'Pages previewed: 1 / 1').waitFor();
          await page.getByRole('button',{name:es?'Detalles del archivo':'File details'}).click();await page.getByText(sha(pdf),{exact:true}).waitFor();
          await page.getByRole('button',{name:es?'Vista previa':'Preview',exact:true}).click();
        }else await page.locator('iframe:visible').waitFor();
        await page.evaluate(()=>window.scrollTo(0,0));await shot('record');
        if(marketing){await page.locator('canvas:visible').scrollIntoViewIfNeeded();await shot('pdf');await page.getByRole('button',{name:es?'Volver a borradores':'Back to drafts'}).click();
          await page.waitForFunction(()=>document.activeElement?.id.startsWith('private-draft-'));}
        assert.deepEqual(bad,[]);await ctx.close();
      }
      const a=observed.outreach,b=observed.marketing;
      assert.equal(a.header.font,b.header.font);assert.equal(a.header.weight,b.header.weight);assert.equal(a.search.font,b.search.font);
      for(const k of ['search','row'])for(const dim of ['x','width'])assert.ok(Math.abs(a[k][dim]-b[k][dim])<=2,JSON.stringify(observed));
      console.log('PASS',size,lang,JSON.stringify(observed));
    }
  }finally{if(browser)await browser.close();if(proc.exitCode===null){const end=once(proc,'exit');proc.kill();await end;}}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
