// Fixed upstream + allowlisted operations. All Marketing authorization stays in
// the dedicated API; this proxy forwards only the user's existing bearer token.
import {draftId, exactKeys, MAX_PACKET, receiptValid,rowValid,verifyEmail,verifyPacket} from './marketingOwnerDraft.ts';
import {isFilingQueue,validCampaign} from './marketingQueue.ts';
import {batchHash,batchList,batchRow,batchTurn} from './marketingBatch.ts';
const uuid = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const readRoute = new RegExp(`^(capabilities|progress|sends|playbooks|requests|proposals|proposals/${uuid}(?:/history|/send|/revisions/[1-9][0-9]*(?:/(?:pdf|contact|email-preview))?)?)$`);
const ownerRoute = new RegExp(`^proposals/${uuid}/owner-reviews$`);
const manualEmailRoute = new RegExp(`^proposals/${uuid}/manual-email$`);
const filingRoute = new RegExp(`^proposals/${uuid}/queue$`);
const testSendRoute = new RegExp(`^proposals/${uuid}/test-send$`);
const sendRoute = new RegExp(`^(proposals/${uuid}/(approve-send|cancel-send|send)|opt-outs|requests)$`);
const privateHeaders = { 'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer' };
function error(status:number, message:string) { return Response.json({error:message},{status,headers:privateHeaders}); }
export async function proxyMarketing(request:Request, path:string[], options:{enabled:boolean;ownerFiles?:boolean;agentDraftRead?:boolean;batchStaging?:boolean;origin?:string;fetcher?:typeof fetch}) {
  if (!options.enabled) return error(404,'Not found');
  const method = request.method;
  const route = path.join('/');
  const search=route==='proposals/search' && method==='POST';
  const files=path[0]==='owner-drafts';
  const batch=path[0]==='batch-requests';
  if(path.some(segment=>!segment || segment.includes('/'))) return error(404,'Not found');
  if(batch){
    if(!options.batchStaging||!(method==='GET'&&path.length===1||method==='POST'&&path.length===3&&batchTurn(path[1])&&path[2]==='confirm'))return error(404,'Not found');
  }else if(files) {
    const collection=path.length===1;
    const record=(path.length===2 || (path.length===3 && path[2]==='pdf')) && draftId.test(path[1]);
    if(!(method==='GET' && (options.agentDraftRead || options.ownerFiles) && (collection || record) || method==='POST' && options.ownerFiles && collection))return error(404,'Not found');
  } else if (method === 'GET' ? !readRoute.test(route) : method === 'POST' ? !search && !ownerRoute.test(route) && !manualEmailRoute.test(route) && !filingRoute.test(route) && !testSendRoute.test(route) && !sendRoute.test(route) : true) return error(404,'Not found');
  const authorization = request.headers.get('authorization');
  if (!authorization || !/^Bearer [A-Za-z0-9._~-]+$/.test(authorization)) return error(401,'Bearer authentication required');
  let origin:URL;
  try {
    origin = new URL(options.origin || '');
    if (!['http:','https:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw Error();
    if (origin.protocol === 'http:' && !['127.0.0.1','localhost','[::1]'].includes(origin.hostname)) throw Error();
  } catch { return error(503,'Marketing API origin is not configured'); }
  const incoming = new URL(request.url), target = new URL(`/marketing/v1/${route}`,origin);
  // Next can normalize the internal loopback URL to localhost; Host is the
  // browser-facing authority. Never derive it from X-Forwarded-Host or Origin.
  const sameOrigin=`${incoming.protocol}//${request.headers.get('host') || incoming.host}`;
  if((files||batch) && ((request.headers.has('origin') && request.headers.get('origin')!==sameOrigin) ||
    (request.headers.has('sec-fetch-site') && request.headers.get('sec-fetch-site')!=='same-origin')))return error(403,'Same-origin access required');
  for (const [key,value] of incoming.searchParams) {
    const history=route.endsWith('/history');
    if(route==='proposals' && ['sector','owner_review_status','queue_state'].includes(key)){
      const valid=validFilter(key,value);
      if(!valid || target.searchParams.has(key))return error(400,'Invalid proposal filter');
      target.searchParams.set(key,value);continue;
    }
    if ((route !== 'proposals' && !history) || !['limit','offset'].includes(key) || !/^(0|[1-9]\d{0,9})$/.test(value) || target.searchParams.has(key)) return error(400,'Invalid query');
    const max=key==='limit'?(history?20:100):(history?2147483647:100000);
    if(Number(value)>max || (key==='limit' && Number(value)<1))return error(400,'Invalid query');
    target.searchParams.set(key,value);
  }
  let body:string | undefined;
  if(method === 'POST') {
    if(request.headers.get('origin') !== sameOrigin) return error(403,'Same-origin owner action required');
    if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json' || request.headers.has('content-encoding')) return error(415,'JSON required');
    const limit=files?MAX_PACKET:manualEmailRoute.test(route)?43000:16000;
    if(Number(request.headers.get('content-length') || 0) > limit) return error(413,'Request is too large');
    const bytes = await boundedBytes(request,limit).catch(()=>null);
    if(!bytes) return error(413,'Request is too large');
    try {
      body = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
      const value = JSON.parse(body);
      if(batch){
        if(!exactKeys(value,['scope_sha256'])||!batchHash(value.scope_sha256))return error(400,'Invalid batch confirmation');
        body=JSON.stringify({scope_sha256:value.scope_sha256});
      }else if(files) { await verifyPacket(value); body=JSON.stringify(value); }
      else if(search){
        if(!value || !(value.q || value.campaign || value.queue_state) ||
          !Object.entries(value).every(([k,v])=>k==='q' ? typeof v==='string' && v.length<=160 && !!v.trim() && !/[\p{Cc}\p{Cf}]/u.test(v) : k==='campaign' ? validCampaign(v) && !!v.trim() : (k==='limit'||k==='offset'?
            typeof v==='number' && Number.isInteger(v) && v>=(k==='limit'?1:0) && v<=(k==='limit'?100:100000):validFilter(k,v))))
          return error(400,'Invalid proposal search');
      }
      else if(testSendRoute.test(route)){
        if(!value || !exactKeys(value,['revision']) || !Number.isSafeInteger(value.revision) || value.revision<1 || value.revision>1000) return error(400,'Invalid test send');
        body=JSON.stringify({revision:value.revision});
      }
      else if(sendRoute.test(route)){
        const rev=(v:unknown)=>Number.isSafeInteger(v) && (v as number)>=1 && (v as number)<=1000;
        const kind=route.endsWith('/approve-send')?'approve':route.endsWith('/cancel-send')?'cancel':route==='opt-outs'?'optout':route==='requests'?'request':'send';
        const text=(v:unknown,max:number)=>typeof v==='string'&&v.length<=max&&!/[\p{Cc}\p{Cf}@]/u.test(v);
        const ok=kind==='approve'?(exactKeys(value,['revision'])||exactKeys(value,['revision','expected_state_version'])&&Number.isSafeInteger(value.expected_state_version)&&value.expected_state_version>=1)&&rev(value.revision):kind==='cancel'?exactKeys(value,[]):
          kind==='request'?exactKeys(value,['sector','drafts','companies','note'])&&typeof value.sector==='string'&&/^[a-z][a-z0-9-]{1,40}$/.test(value.sector)&&
            Number.isInteger(value.drafts)&&value.drafts>=1&&value.drafts<=10&&Array.isArray(value.companies)&&value.companies.length<=10&&value.companies.every((c:unknown)=>text(c,100))&&text(value.note,300):
          kind==='send'?exactKeys(value,['revision','confirm_email'])&&rev(value.revision)&&typeof value.confirm_email==='string'&&value.confirm_email.length<=254:
          exactKeys(value,['value','reason'])&&typeof value.value==='string'&&value.value.length<=254&&typeof value.reason==='string'&&value.reason.length<=200;
        if(!value||!ok)return error(400,'Invalid send request');
        body=JSON.stringify(value);
      }
      else if(manualEmailRoute.test(route)){
        if(!value || !exactKeys(value,['idempotency_key','expected_state_version','revision','content_sha256','subject','body']) ||
          !new RegExp(`^${uuid}$`).test(value.idempotency_key) || !Number.isSafeInteger(value.expected_state_version) || value.expected_state_version<1 ||
          !Number.isSafeInteger(value.revision) || value.revision<1 || !/^[a-f0-9]{64}$/.test(value.content_sha256) ||
          typeof value.subject!=='string' || !value.subject.trim() || value.subject.length>200 || /[\r\n\t]/.test(value.subject) ||
          typeof value.body!=='string' || !value.body.trim() || value.body.length>10000) return error(400,'Invalid email edit');
      }
      else if(filingRoute.test(route)){
        if(!value || !exactKeys(value,['expected_state_version','queue_state','campaign']) || !Number.isSafeInteger(value.expected_state_version) || value.expected_state_version<1 ||
          !isFilingQueue(value.queue_state) || !validCampaign(value.campaign)) return error(400,'Invalid Marketing filing');
      }
      else if (!value || Object.keys(value).sort().join('|') !== ['idempotency_key','expected_state_version','revision','content_sha256','decision','comments'].sort().join('|') || !['APPROVE','REJECT','REQUEST_CHANGES'].includes(value.decision)) return error(400,'Invalid owner decision');
    } catch { return error(400,'Invalid owner request'); }
  }
  try {
    if(files||batch) {
      const caps=await (options.fetcher||fetch)(new URL('/marketing/v1/capabilities',origin),{method:'GET',headers:{Authorization:authorization},cache:'no-store',redirect:'error',signal:AbortSignal.any([request.signal,AbortSignal.timeout(10000)])});
      if(!caps.ok)return error(caps.status===401?401:403,'Owner access required');
      const v=JSON.parse(new TextDecoder().decode(await boundedBytes(caps,16000)));
      if(v?.enabled!==true || v.send_authorized!==false || !Array.isArray(v.capabilities) || !(batch?v.capabilities.includes('marketing.batch.confirm'):
        options.ownerFiles && v.capabilities.includes('marketing.owner.upload') || method==='GET' && options.agentDraftRead && v.capabilities.includes('marketing.owner.drafts.read')))return error(403,'Owner access required');
    }
    const response = await (options.fetcher || fetch)(target,{method,headers:{Authorization:authorization,...(body ? {'Content-Type':'application/json'} : {})},body,cache:'no-store',redirect:'manual',signal:AbortSignal.any([request.signal,AbortSignal.timeout(15000)])});
    if(response.status >= 300 && response.status < 400) return error(502,'Unexpected API redirect');
    if(files && !response.ok)return error(response.status,'Private draft request failed');
    if(batch&&!response.ok)return error(response.status,'Batch request not confirmed');
    const isPdf = route.endsWith('/pdf') && response.ok;
    const type = response.headers.get('content-type') || '';
    if(isPdf ? !type.startsWith('application/pdf') : !type.includes('application/json')) return error(502,'Unexpected API response');
    const bytes = await boundedBytes(response,isPdf ? 2*1024*1024 : 3*1024*1024);
    if(batch){
      const v:unknown=JSON.parse(new TextDecoder().decode(bytes));
      const valid=method==='GET'?batchList(v):batchRow(v)&&v.turn_id===path[1]&&v.status==='confirmed'&&v.scope_sha256===JSON.parse(body!).scope_sha256;
      if(!valid)return error(502,'Invalid batch response');
      return Response.json(v,{status:response.status,headers:privateHeaders});
    }
    if(files && !isPdf){
      const v=JSON.parse(new TextDecoder().decode(bytes));
      const row=['draft_id','status','company','title','created_at'], receipt=['draft_id','status','send_authorized','email_sha256','pdf_sha256'];
      if(method==='POST'){
        const p=JSON.parse(body!);
        if(!exactKeys(v,receipt)||!receiptValid(v,p.draft_id)||v.pdf_sha256!==p.pdf_sha256||v.email_sha256!==p.email_sha256)return error(502,'Invalid write receipt');
      }else if(path.length===1){
        if(!exactKeys(v,['items'])||!Array.isArray(v.items)||!v.items.every((r:Parameters<typeof rowValid>[0])=>exactKeys(r,row)&&rowValid(r)))return error(502,'Invalid private draft list');
      }else{
        if(!exactKeys(v,[...receipt,'company','title','email_text','created_at'])||!receiptValid(v,path[1])||!rowValid(v))return error(502,'Invalid private draft detail');
        await verifyEmail(v.email_text,v.email_sha256);
      }
    }
    return new Response(bytes,{status:response.status,headers:{...privateHeaders,'Content-Type':isPdf ? 'application/pdf' : 'application/json',...(isPdf ? {'Content-Disposition':(files?'attachment':'inline')+'; filename="proposal.pdf"','Content-Security-Policy':"sandbox; default-src 'none'"} : {})}});
  } catch { return error(502,'Marketing API unavailable; reconcile current state before retrying an owner action'); }
}
function validFilter(k:string,v:unknown){
  if(k==='queue_state')return isFilingQueue(v);
  return typeof v==='string' && (k==='sector'?/^[a-z][a-z0-9-]{1,63}$/.test(v):k==='owner_review_status' &&
    ['PENDING','CHANGES_REQUESTED','REJECTED','APPROVED_FOR_PREPARATION'].includes(v));
}
async function boundedBytes(source:Request | Response, limit:number):Promise<Uint8Array<ArrayBuffer>> {
  const reader = source.body?.getReader(); if(!reader) return new Uint8Array();
  const chunks:Uint8Array[]=[]; let size=0;
  try { for(;;) {const {done,value}=await reader.read(); if(done) break; size+=value.length; if(size>limit) {await reader.cancel();throw Error('Too large');} chunks.push(value);} }
  finally {reader.releaseLock();}
  const output = new Uint8Array(size); let offset=0; for(const chunk of chunks) {output.set(chunk,offset);offset+=chunk.length;} return output;
}
