import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proxyMarketing} from '../lib/marketingProxy.ts';
import {batchList,confirmedScope} from '../lib/marketingBatch.ts';
import {batchStagingEnabled} from '../lib/marketingBatchStaging.ts';

const origin='http://127.0.0.1:6789',base='batch-requests',turn='99999999-9999-4999-8999-999999999999';
const row={turn_id:turn,campaign:'Staging',domains:['uno.example','dos.example'],max_drafts:1,
  pool_sha256:'a'.repeat(64),scope_sha256:'b'.repeat(64),status:'pending'};
const confirm=base+'/'+turn+'/confirm',body={scope_sha256:row.scope_sha256},receipt={...row,status:'confirmed'};
const caps={enabled:true,capabilities:['marketing.batch.confirm'],send_authorized:false};
async function call({method='GET',path=base,data,reply,permissions=caps,from=origin,flag=true,query='',status=200}={}){
  const calls=[];
  const result=await proxyMarketing(new Request(origin+'/api/marketing/'+path+query,{method,headers:{
    authorization:'Bearer fixture',origin:from,'content-type':'application/json'},body:JSON.stringify(data)}),path.split('/'),{
    enabled:true,batchStaging:flag,origin,fetcher:async(url,init)=>{
      assert.equal(init.headers.Authorization,'Bearer fixture');calls.push([url.pathname,init.method,init.body]);
      return url.pathname==='/marketing/v1/capabilities'?Response.json(permissions):Response.json(reply??(method==='GET'?{items:[row]}:receipt),{status});
    }});
  return {calls,status:result.status,data:await result.json(),cache:result.headers.get('cache-control')};
}
test('only same-origin owner list and exact confirmation are forwarded with existing bearer',async()=>{
  for(const [req,response] of [[{}, {items:[row]}],[{method:'POST',path:confirm,data:body},receipt]]){
    const r=await call(req);assert.equal(r.status,200);assert.deepEqual(r.data,response);assert.match(r.cache,/no-store/);
    assert.deepEqual(r.calls,[['/marketing/v1/capabilities','GET',undefined],['/marketing/v1/'+(req.path??base),req.method??'GET',JSON.stringify(req.data)]]);
  }
  for(const permissions of [{...caps,capabilities:['marketing.owner.review','marketing.read']},{...caps,enabled:false},{...caps,send_authorized:true}]){
    for(const req of [{},{method:'POST',path:confirm,data:body}]){
      const r=await call({...req,permissions});assert.equal(r.status,403);assert.equal(r.calls.length,1);
    }
  }
});
test('disabled, machine routes, grant reads, extra fields, queries and cross-origin fail before forwarding',async()=>{
  for(const [req,status] of [[{flag:false},404],[{method:'POST',path:base,data:row},404],[{method:'POST',path:base+'/'+turn+'/claim',data:body},404],
    [{path:base+'/'+turn+'/grant'},404],[{path:confirm},404],[{method:'POST',path:base+'/%2E%2E/confirm',data:body},404],
    [{query:'?thread_id=other'},400],[{from:'https://else.invalid'},403],[{method:'POST',path:confirm,data:body,from:'https://else.invalid'},403],
    ...[{...body,thread_id:'other'},{...body,grant:'value'},{scope_sha256:'no'}].map(data=>[{method:'POST',path:confirm,data},400])]){
    const r=await call(req);assert.equal(r.status,status);assert.deepEqual(r.calls,[]);
  }
});
test('response allowlist excludes grants even on errors; confirmation binds URL, digest and status',async()=>{
  for(const reply of [{grant:'private'},{...receipt,grant:'private'},{...receipt,turn_id:'different'},{...receipt,scope_sha256:'c'.repeat(64)},row]){
    const r=await call({method:'POST',path:confirm,data:body,reply});assert.equal(r.status,502);assert.ok(!JSON.stringify(r.data).includes('private'));
  }
  for(const reply of [{items:[row],grant:'private'},{items:[{...row,grant:'private'}]},{items:[row,row]}]){
    assert.equal((await call({reply})).status,502);
  }
  const r=await call({reply:{error:'private grant'},status:409});assert.equal(r.status,409);assert.ok(!JSON.stringify(r.data).includes('private'));
});
test('client compares every immutable field, including domain order, before displaying confirmed',()=>{
  assert.ok(confirmedScope(row,receipt));
  for(const delta of [{turn_id:'88888888-8888-4888-8888-888888888888'},{campaign:'Other'},{domains:[...row.domains].reverse()},{domains:['uno.example']},{max_drafts:2},
    {pool_sha256:'c'.repeat(64)},{scope_sha256:'d'.repeat(64)},{status:'pending'},{grant:'x'}])assert.equal(confirmedScope(row,{...receipt,...delta}),false);
  assert.ok(!batchList({items:[{...row,domains:['a.example/path']}] }));
});
test('staging flag is opt-in, loopback-only and unavailable on hosted production',()=>{
  const keys=['MARKETING_BATCH_CONFIRM_STAGING','MARKETING_API_ORIGIN','VERCEL_ENV'],old=keys.map(k=>process.env[k]);
  try{
    delete process.env.VERCEL_ENV;process.env.MARKETING_API_ORIGIN=origin;delete process.env.MARKETING_BATCH_CONFIRM_STAGING;
    assert.equal(batchStagingEnabled(),false);process.env.MARKETING_BATCH_CONFIRM_STAGING='true';assert.equal(batchStagingEnabled(),true);
    process.env.VERCEL_ENV='production';assert.equal(batchStagingEnabled(),false);delete process.env.VERCEL_ENV;
    process.env.MARKETING_API_ORIGIN='https://remote.example';assert.equal(batchStagingEnabled(),false);
  }finally{keys.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i];});}
});
