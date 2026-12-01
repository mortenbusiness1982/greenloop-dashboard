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
  for(const suffix of ['/history','/revisions/3','/send','/reviews'])
    assert.equal((await request(base+suffix,'','POST')).status,404);
});
