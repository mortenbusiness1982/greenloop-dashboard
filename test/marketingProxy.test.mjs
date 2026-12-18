import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proxyMarketing} from '../lib/marketingProxy.ts';

const base='proposals/11111111-1111-4111-8111-111111111111';
const origin='http://127.0.0.1:1234';
function request(path,query='',method='GET',fetcher=()=>assert.fail('unexpected upstream call')) {
  return proxyMarketing(new Request(origin+'/'+path+query,{method,headers:{authorization:'Bearer fixture'}}),path.split('/'),{origin,enabled:true,fetcher});
}
test('only bounded history and individual revision reads reach their exact upstream routes',async()=>{
  for(const [path,query] of [[base+'/history',''],[base+'/history','?offset=0&limit=1'],[base+'/history','?limit=20&offset=2147483647'],[base+'/revisions/3','']]) {
    let reads=0;
    const response=await request(path,query,'GET',(url,init)=>{
      reads++;assert.equal(url.href,origin+'/marketing/v1/'+path+query);
      assert.equal(init.method,'GET');assert.equal(init.cache,'no-store');
      return Response.json({fixture:true});
    });
    assert.equal(response.status,200);assert.equal(reads,1);assert.match(response.headers.get('cache-control'),/no-store/);
  }
});
test('invalid pagination, extra queries and write routes do not forward',async()=>{
  for(const query of ['?limit=21','?limit=0','?limit=1&limit=2','?offset=-1','?offset=01','?offset=2147483648','?extra=1'])
    assert.equal((await request(base+'/history',query)).status,400);
  assert.equal((await request(base+'/revisions/3','?offset=1')).status,400);
  for(const suffix of ['/history','/revisions/3','/sending','/reviews'])
    assert.equal((await request(base+suffix,'','POST')).status,404);
});
test('send routes: same-origin only, exact bodies, forwarded unchanged',async()=>{
  const post=(path,body,fetcher=()=>assert.fail('unexpected upstream call'),o=origin)=>proxyMarketing(new Request(origin+'/'+path,{method:'POST',
    headers:{authorization:'Bearer fixture','content-type':'application/json',origin:o},body:JSON.stringify(body)}),path.split('/'),{origin,enabled:true,fetcher});
  assert.equal((await post(base+'/send',{revision:1,confirm_email:'a@b.es'},undefined,'https://evil.example')).status,403);
  assert.equal((await post(base+'/send',{revision:1,confirm_email:'a@b.es',to:'x@y.z'})).status,400);
  assert.equal((await post(base+'/approve-send',{revision:0})).status,400);
  assert.equal((await post(base+'/approve-send',{revision:2,expected_state_version:0})).status,400);
  assert.equal((await post(base+'/approve-send',{revision:2,expected_state_version:5},(url,init)=>{
    assert.deepEqual(JSON.parse(init.body),{revision:2,expected_state_version:5});return Response.json({send:{status:'ready'}});
  })).status,200);
  assert.equal((await post('opt-outs',{value:'b.es'})).status,400);
  assert.equal((await post('requests',{sector:'ecommerce',drafts:11,companies:[],note:''})).status,400);
  assert.equal((await post('requests',{sector:'ecommerce',drafts:2,companies:['a@b.es'],note:''})).status,400);
  let req;
  assert.equal((await post('requests',{sector:'ecommerce',drafts:2,companies:['Wonders'],note:'solo Andalucía'},(url,init)=>{req=init.body;return Response.json({request:{}},{status:201});})).status,201);
  assert.equal(req,JSON.stringify({sector:'ecommerce',drafts:2,companies:['Wonders'],note:'solo Andalucía'}));
  let sent;
  assert.equal((await post(base+'/send',{revision:2,confirm_email:'a@b.es'},(url,init)=>{sent=[url.href,init.body];return Response.json({send:{status:'sent'}});})).status,200);
  assert.deepEqual(sent,[origin+'/marketing/v1/'+base+'/send',JSON.stringify({revision:2,confirm_email:'a@b.es'})]);
});
test('only proposal list accepts bounded, single-value Marketing filters',async()=>{
  const query='?sector=education&owner_review_status=CHANGES_REQUESTED&offset=0&limit=50';
  assert.equal((await request('proposals',query,'GET',url=>{
    assert.equal(url.href,origin+'/marketing/v1/proposals'+query);return Response.json({items:[]});
  })).status,200);
  for(const q of ['?q=a&q=b','?sector=bad%2Fvalue','?owner_review_status=SENT','?q=%00','?q='+'a'.repeat(121),'?recipient_ref=private'])
    assert.equal((await request('proposals',q)).status,400);
  for(const path of [base,base+'/history','capabilities'])assert.equal((await request(path,'?sector=education')).status,400);
});
test('free text only in same-origin JSON search, never in the upstream URL',async()=>{
  async function search(body,from=origin,ok=false){
    return proxyMarketing(new Request(origin+'/api/marketing/proposals/search',{method:'POST',
      headers:{authorization:'Bearer fixture',origin:from,'content-type':'application/json'},body:JSON.stringify(body)}),['proposals','search'],
      {enabled:true,origin,fetcher:(url,init)=>{assert.ok(ok);assert.equal(url.href,origin+'/marketing/v1/proposals/search');
        assert.deepEqual(JSON.parse(init.body),body);return Response.json({items:[],has_more:false});}});
  }
  assert.equal((await request('proposals','?q=private')).status,400);
  assert.equal((await search({q:'private'},'https://else.invalid')).status,403);
  for(const body of [{q:''},{q:'a',recipient_ref:'x'},{q:'a',offset:-1},{q:'a',decision:'APPROVE'}])assert.equal((await search(body)).status,400);
  assert.equal((await search({q:'Empresa & Socios',limit:50,offset:0,sector:'education'},origin,true)).status,200);
  assert.equal((await search({campaign:'Piloto',queue_state:'saved_for_later'},origin,true)).status,200);
  assert.equal((await request('proposals','?campaign=Piloto')).status,400);
  assert.equal((await search({campaign:'\u200b'})).status,400);
  assert.equal((await search({campaign:'Piloto',queue_state:'approved'})).status,400);
});

test('filing forwards only the exact owner operation; it has no send or approval field',async()=>{
  const path=base+'/queue',body={expected_state_version:2,campaign:'Piloto',queue_state:'ready_to_send'};
  async function post(data,from=origin,ok=false){
    return proxyMarketing(new Request(origin+'/'+path,{method:'POST',headers:{authorization:'Bearer fixture',
      origin:from,'content-type':'application/json'},body:JSON.stringify(data)}),path.split('/'),{origin,enabled:true,
      fetcher:(url,init)=>{assert.ok(ok);assert.equal(url.href,origin+'/marketing/v1/'+path);assert.deepEqual(JSON.parse(init.body),body);return Response.json({});}});
  }
  assert.equal((await post(body,origin,true)).status,200);
  assert.equal((await post(body,'https://else.invalid')).status,403);
  for(const bad of [{...body,send_authorized:true},{...body,decision:'APPROVE'},{...body,expected_state_version:0},
    {...body,queue_state:'sent'},{...body,campaign:'x'.repeat(101)}])assert.equal((await post(bad)).status,400);
});

test('manual email edits are same-origin, bounded, and cannot include approval fields',async()=>{
  const path=base+'/manual-email',body={idempotency_key:'11111111-1111-4111-8111-111111111111',revision:2,
    expected_state_version:3,content_sha256:'a'.repeat(64),subject:'Asunto',body:'Hola.'};
  const post=(data,from=origin,ok=false)=>proxyMarketing(new Request(origin+'/'+path,{method:'POST',
    headers:{authorization:'Bearer fixture','content-type':'application/json',origin:from},body:JSON.stringify(data)}),
    path.split('/'),{origin,enabled:true,fetcher:(url,init)=>{assert.ok(ok);assert.equal(url.href,origin+'/marketing/v1/'+path);
      assert.deepEqual(JSON.parse(init.body),body);return Response.json({revision:3},{status:201});}});
  assert.equal((await post(body,origin,true)).status,201);
  assert.equal((await post(body,'https://other.invalid')).status,403);
  for(const bad of [{...body,send_authorized:true},{...body,subject:'a\nb'},{...body,body:''},{...body,revision:0}])
    assert.equal((await post(bad)).status,400);
});
