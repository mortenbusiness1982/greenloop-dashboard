import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {proxyMarketing} from '../lib/marketingProxy.ts';
const id='11111111-1111-4111-8111-111111111111', site='https://dashboard.example.invalid';
const hash=s=>createHash('sha256').update(s).digest('hex');
const pdf=Buffer.from('%PDF-1.4\n'+'x'.repeat(120)+'\n%%EOF');
const packet={draft_id:id,company:'Fixture',title:'Private',email_text:'exact\r\n',email_sha256:hash('exact\r\n'),pdf_base64:pdf.toString('base64'),pdf_sha256:hash(pdf)};
const receipt={draft_id:id,status:'drafted',send_authorized:false,email_sha256:packet.email_sha256,pdf_sha256:packet.pdf_sha256};
async function run({method='POST',route='owner-drafts',query='',headers={},value=packet,raw,cap=true,flag=true,read=false,permissions,reply=receipt}={}) {
  const calls=[];
  const req=new Request(site+'/api/marketing/'+route+query,{method,headers:{authorization:'Bearer fixture',origin:site,'content-type':'application/json',...headers},body:method==='POST'?raw??JSON.stringify(value):undefined});
  const response=await proxyMarketing(req,route.split('/'),{origin:'https://api.example.invalid',enabled:true,ownerFiles:flag,agentDraftRead:read,fetcher:async(url,init)=>{
    assert.equal(url.origin,'https://api.example.invalid');assert.equal(init.headers.Authorization,'Bearer fixture');
    assert.equal(init.cache,'no-store');calls.push(url.pathname);
    if(url.pathname.endsWith('/capabilities'))return Response.json({enabled:true,send_authorized:false,capabilities:permissions??(cap?['marketing.owner.upload']:[])});
    return Response.json(reply);
  }});
  assert.match(response.headers.get('cache-control'),/no-store/);
  return {status:response.status,calls};
}
test('flag, capability, explicit same-origin JSON, route and size checks fail closed',async()=>{
  for(const [args,status] of [[{flag:false},404],[{headers:{authorization:''}},401],[{headers:{origin:'null'}},403],
    [{headers:{origin:'https://other.invalid'}},403],[{headers:{'sec-fetch-site':'cross-site'}},403],
    [{headers:{'content-type':'text/plain'}},415],[{query:'?packet=redacted'},400],[{route:'owner-drafts/'+id+'/send'},404],
    [{route:'owner-drafts/'+id},404],[{method:'DELETE'},404],[{method:'GET',route:'owner-drafts/not-a-uuid'},404],
    [{raw:' '.repeat(3*1024*1024+1)},413],[{value:{...packet,send_authorized:true}},400],[{value:{...packet,email_sha256:'a'.repeat(64)}},400],
    [{value:{...packet,pdf_sha256:'b'.repeat(64)}},400]]) {
    const r=await run(args);assert.equal(r.status,status);assert.equal(r.calls.length,0);
  }
  for(const method of ['GET','POST']) {const r=await run({method,cap:false});assert.equal(r.status,403);assert.equal(r.calls.length,1);}
});
test('only exact draft responses cross the private BFF',async()=>{
  assert.deepEqual((await run()).calls,['/marketing/v1/capabilities','/marketing/v1/owner-drafts']);
  assert.equal((await run()).status,200);
  assert.equal((await run({reply:{...receipt,send_authorized:true}})).status,502);
  const detail={...receipt,company:packet.company,title:packet.title,email_text:packet.email_text,created_at:'2026-12-02T00:00:00Z'};
  assert.equal((await run({method:'GET',route:'owner-drafts/'+id,reply:detail})).status,200);
  assert.equal((await run({method:'GET',route:'owner-drafts/'+id,reply:{...detail,pdf_base64:packet.pdf_base64}})).status,502);
});
test('agent submissions have an owner read view without a browser write grant',async()=>{
  const o={read:true,flag:false,permissions:['marketing.owner.drafts.read']};
  assert.equal((await run({...o,method:'GET',reply:{items:[]}})).status,200);
  assert.deepEqual(await run(o),{status:404,calls:[]});
  assert.equal((await run({...o,method:'GET',permissions:[]})).status,403);
  assert.equal((await run({...o,method:'GET',read:false})).status,404);
  assert.deepEqual(await run({...o,route:'agent-drafts'}),{status:404,calls:[]});
});
