/* eslint-disable @typescript-eslint/no-require-imports -- Browser-only, synthetic Marketing responses. */
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {createHash}=require('node:crypto'),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {reviewWorkflow}=require('./marketingProposalReview.browser.cjs');
const origin=process.env.TEST_DASHBOARD_ORIGIN;
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const token='fixture.'+Buffer.from(JSON.stringify({userId:'fixture',role:'admin',exp:4102444800})).toString('base64url')+'.test';
const id='11111111-1111-4111-8111-111111111111',legacy='22222222-2222-4222-8222-222222222222',company='Estudio Horizonte';
const sha=b=>createHash('sha256').update(b).digest('hex');
async function geometry(page,row){
  await page.evaluate(()=>document.fonts.ready);
  const h=page.locator('h1:visible').last(),bounds=await row.boundingBox();
  return {x:bounds.x,width:bounds.width,height:bounds.height,header:await h.evaluate(e=>[getComputedStyle(e).fontSize,getComputedStyle(e).fontWeight])};
}
async function run(){
  const browser=await chromium.launch({channel:'chrome',headless:true}),dir=await fs.mkdtemp(path.join(os.tmpdir(),'marketing-queue-parity-'));
  try{
    const sample=await browser.newPage(),pdfs=[],revs=[];
    for(const n of [1,2]){
      await sample.setContent('<h1>Propuesta de colaboración</h1><p>Alcance de la revisión '+n+'</p><p>Material sintético para revisión interna.</p>');
      const pdf=await sample.pdf({width:'600px',height:'500px'});pdfs.push(pdf);
      revs.push({subject:'Propuesta de colaboración '+n,body:'Buenos días,\n\n'+(n===1?'Proponemos una reunión.':'El alcance corregido incluye una reunión de diez minutos.')+'\n\nGracias,\nEquipo de propuestas',
        contentSha256:sha('fixture revision '+n),pdfSha256:sha(pdf)});
    }
    await sample.close();
    for(const [size,viewport] of [['desktop',{width:1440,height:960}],['mobile',{width:390,height:844}]]){
      let head=1,version=1,status='PENDING';const events=[];
      const state=()=>({proposal_id:id,revision:head,content_sha256:revs[head-1].contentSha256,state_version:version,status:'drafted',owner_review_status:status,send_authorized:false,mike_verdict:null});
      const recipient={display_name:'Elena Ejemplo',decision_role:'Dirección',verified_at:'2026-12-01T10:00:00Z'};
      const revision=n=>({proposal_id:id,revision:n,content_sha256:revs[n-1].contentSha256,task_id:null,created_at:'2026-12-01',
        content:{lead_id:'GLM-synthetic',company:{name:company,domain:'fixture.invalid'},sector:'education',proposal_type:'INITIAL',commercial_stage:'PROSPECTING',
          synthetic_fixture:true,contact:{...recipient,recipient_ref:'fixture-ref',email_sha256:sha('contact'),affiliation_verified:true,decision_role_verified:true,dedupe_clear:true,suppression_clear:true},
          email:{subject:revs[n-1].subject,body:revs[n-1].body,html:'<p>Texto sintético</p>'},pdf:{sha256:revs[n-1].pdfSha256,size_bytes:pdfs[n-1].length},
          evidence:[],templates:{assets:[]},stage_history:[]}
      });
      const rowData=()=>({...state(),company:{name:company,domain:'fixture.invalid'},lead_id:'GLM-synthetic',sector:'education',commercial_stage:'PROSPECTING',synthetic_fixture:true,
        recipient,proposal_type:'INITIAL',email_subject:revs[head-1].subject,updated_at:'2026-12-02T10:00:00Z'});
      const page=await browser.newPage({viewport,locale:'en-US',serviceWorkers:'block'});
      const email={id,organization_name:company,lead_name:recipient.display_name,lead_email:'fixture@example.invalid',subject:revs[0].subject,
        html_body:'<p>Texto sintético</p>',status:'drafted',created_at:'2026-12-01',attachments:[]};
      await page.addInitScript(t=>{localStorage.setItem('greenloop_jwt',t);localStorage.setItem('greenloop_dashboard_language','en');},token);
      await page.route('**/*',route=>{
        const u=new URL(route.request().url());
        if(u.pathname.startsWith('/admin/outreach/emails'))return route.fulfill({headers:{'access-control-allow-origin':origin,'access-control-allow-headers':'authorization,content-type'},json:u.pathname.endsWith('/emails')?{ok:true,emails:[email]}:{ok:true,email}});
        if(u.origin!==origin)return route.abort();
        return u.pathname.startsWith('/api/')?route.fulfill({status:403,json:{}}):route.continue();
      });
      await page.goto(origin+'/admin/outreach');const baseline=page.getByRole('button',{name:'Open proposal '+company});
      await baseline.waitFor();const ref=await geometry(page,baseline);await page.screenshot({path:path.join(dir,size+'-outreach.png')});await page.close();
      const result=await reviewWorkflow({origin,token,id,company,r1:revs[0],r2:revs[1],viewport,
        appendRevision(){assert.equal(status,'CHANGES_REQUESTED');head=2;version++;status='PENDING';},
        async setupFixture(route){
          const req=route.request(),u=new URL(req.url()),p=u.pathname.slice('/api/marketing/'.length);
          if(p==='capabilities')return route.fulfill({json:{enabled:true,role:'OWNER',send_authorized:false,sectors:['education','travel','off-page-sector'],
            capabilities:['marketing.read','marketing.contact.read','marketing.owner.review','marketing.owner.drafts.read']}});
          if(p==='owner-drafts')return route.fulfill({json:{items:[{draft_id:legacy,status:'drafted',company:'Private meeting fixture',title:'Meeting notes',created_at:'2026-12-01T10:00:00Z'}]}});
          if(p==='proposals'||p==='proposals/search'){
            const filters=p==='proposals'?Object.fromEntries(u.searchParams):req.postDataJSON();
            const old={...state(),proposal_id:legacy,company:{name:'Legacy school'},sector:'travel'};
            const records=[rowData(),old,...Array.from({length:49},(_,i)=>({...old,proposal_id:'30000000-0000-4000-8000-'+String(i).padStart(12,'0'),
              company:{name:i===48?'Second page company':'Synthetic studio '+(i+1)},sector:i===48?'off-page-sector':'education'}))];
            const items=records.filter(r=>
              (!filters.q||r.company.name.includes(filters.q))&&(!filters.sector||filters.sector===r.sector)&&(!filters.owner_review_status||r.owner_review_status===filters.owner_review_status));
            const start=Number(filters.offset||0);return route.fulfill({json:{items:items.slice(start,start+50),has_more:start+50<items.length}});
          }
          if(p==='proposals/'+id)return route.fulfill({json:{...state(),current:revision(head)}});
          if(p.endsWith('/history'))return route.fulfill({json:{revisions:Array.from({length:head},(_,i)=>({proposal_id:id,revision:i+1,content_sha256:revs[i].contentSha256})),
            events:[],owner_reviews:events,pagination:{offset:0,limit:10,next_offset:null,has_more:{revisions:false,events:false,owner_reviews:false}}}});
          if(p.includes('/revisions/')){const n=Number(p.split('/')[3]);return p.endsWith('/pdf')?route.fulfill({contentType:'application/pdf',body:pdfs[n-1]}):route.fulfill({json:revision(n)});}
          if(p.endsWith('/owner-reviews')){const b=req.postDataJSON();assert.equal(b.expected_state_version,version);assert.equal(b.revision,head);assert.equal(b.content_sha256,state().content_sha256);
            status=b.decision==='APPROVE'?'APPROVED_FOR_PREPARATION':'CHANGES_REQUESTED';version++;events.push({...b,proposal_id:id,id:'fixture-'+version,state_version:version,created_at:'2026-12-02'});
            return route.fulfill({json:state()});}
          throw Error('Unexpected Marketing fixture request: '+p);
        },
        async onQueue(p,row){
          await p.getByText('Recipient verification unavailable',{exact:true}).first().waitFor();await p.getByText(/Elena Ejemplo.*Verifica/).waitFor();
          const observed=await geometry(p,row);assert.deepEqual(observed.header,ref.header);assert.ok(Math.abs(observed.width-ref.width)<3&&Math.abs(observed.x-ref.x)<3);
          assert.ok(observed.height>=44);await p.screenshot({path:path.join(dir,size+'-marketing.png')});
          await p.getByRole('button',{name:'Private drafts',exact:true}).click();
          await p.getByRole('button',{name:/Private meeting fixture/}).waitFor();assert.equal(await row.count(),0);
          assert.equal(await p.getByLabel('Decision',{exact:true}).count(),0);assert.equal(await p.locator('input[type=file]').count(),0);
          await p.getByRole('button',{name:'Marketing proposals',exact:true}).click();await row.waitFor();
          assert.equal(await p.getByText('Private meeting fixture',{exact:true}).count(),0);
          await p.getByRole('button',{name:'Next page',exact:true}).click();await p.getByText('Second page company',{exact:true}).waitFor();
          await p.getByRole('button',{name:'Previous page',exact:true}).click();await row.waitFor();
          await p.getByLabel('Sector',{exact:true}).selectOption('off-page-sector');await p.getByText('Second page company',{exact:true}).waitFor();await row.waitFor({state:'hidden'});
          await p.getByLabel('Sector',{exact:true}).selectOption('travel');await p.getByText('Legacy school',{exact:true}).waitFor();await row.waitFor({state:'hidden'});
          await p.getByLabel('Sector',{exact:true}).selectOption('');await row.waitFor();
          await p.getByLabel('Owner status').selectOption('APPROVED_FOR_PREPARATION');await p.getByText('No matching proposals.').waitFor();
          await p.getByLabel('Owner status').selectOption('');await row.waitFor();
        },
        async onRecord(p){
          assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
          assert.ok(await p.locator('article canvas:visible').evaluate(c=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
            let ink=0;for(let i=0;i<d.length;i+=4)if(d[i]<145&&d[i+3]>200)ink++;return ink>100;}));
          await p.locator('article canvas:visible').scrollIntoViewIfNeeded();await p.screenshot({path:path.join(dir,size+'-marketing-pdf.png')});
        }});
      assert.equal(result.send_authorized,false);console.log('PASS',size,'Outreach geometry, filtered proposal queue, revision workflow and verified raster PDF');
    }
    console.log('Synthetic browser screenshots:',dir);
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
