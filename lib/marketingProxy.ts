// Fixed upstream + allowlisted operations. All Marketing authorization stays in
// the dedicated API; this proxy forwards only the user's existing bearer token.
const uuid = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const readRoute = new RegExp(`^(capabilities|proposals|proposals/${uuid}(?:/history|/revisions/[1-9][0-9]*(?:/(?:pdf|contact))?)?)$`);
const ownerRoute = new RegExp(`^proposals/${uuid}/owner-reviews$`);
const privateHeaders = { 'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff' };
function error(status:number, message:string) { return Response.json({error:message},{status,headers:privateHeaders}); }
export async function proxyMarketing(request:Request, path:string[], options:{enabled:boolean;origin?:string;fetcher?:typeof fetch}) {
  if (!options.enabled) return error(404,'Not found');
  const method = request.method;
  const route = path.join('/');
  if (method === 'GET' ? !readRoute.test(route) : method === 'POST' ? !ownerRoute.test(route) : true) return error(404,'Not found');
  const authorization = request.headers.get('authorization');
  if (!authorization || !/^Bearer [A-Za-z0-9._~-]+$/.test(authorization)) return error(401,'Bearer authentication required');
  let origin:URL;
  try {
    origin = new URL(options.origin || '');
    if (!['http:','https:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw Error();
    if (origin.protocol === 'http:' && !['127.0.0.1','localhost','[::1]'].includes(origin.hostname)) throw Error();
  } catch { return error(503,'Marketing API origin is not configured'); }
  const incoming = new URL(request.url), target = new URL(`/marketing/v1/${route}`,origin);
  for (const [key,value] of incoming.searchParams) {
    const history=route.endsWith('/history');
    if ((route !== 'proposals' && !history) || !['limit','offset'].includes(key) || !/^(0|[1-9]\d{0,9})$/.test(value) || target.searchParams.has(key)) return error(400,'Invalid query');
    const max=key==='limit'?(history?20:100):(history?2147483647:100000);
    if(Number(value)>max || (key==='limit' && Number(value)<1))return error(400,'Invalid query');
    target.searchParams.set(key,value);
  }
  let body:string | undefined;
  if(method === 'POST') {
    if(request.headers.get('origin') !== `${incoming.protocol}//${request.headers.get('host') || incoming.host}`) return error(403,'Same-origin owner action required');
    if(!request.headers.get('content-type')?.startsWith('application/json')) return error(415,'JSON required');
    if(Number(request.headers.get('content-length') || 0) > 16000) return error(413,'Owner decision is too large');
    const bytes = await boundedBytes(request,16000).catch(()=>null);
    if(!bytes) return error(413,'Owner decision is too large');
    body = new TextDecoder().decode(bytes);
    try {
      const value = JSON.parse(body);
      if (!value || Object.keys(value).sort().join('|') !== ['idempotency_key','expected_state_version','revision','content_sha256','decision','comments'].sort().join('|') || !['APPROVE','REJECT','REQUEST_CHANGES'].includes(value.decision)) return error(400,'Invalid owner decision');
    } catch { return error(400,'Invalid JSON'); }
  }
  try {
    const response = await (options.fetcher || fetch)(target,{method,headers:{Authorization:authorization,...(body ? {'Content-Type':'application/json'} : {})},body,cache:'no-store',redirect:'manual',signal:AbortSignal.any([request.signal,AbortSignal.timeout(15000)])});
    if(response.status >= 300 && response.status < 400) return error(502,'Unexpected API redirect');
    const isPdf = route.endsWith('/pdf') && response.ok;
    const type = response.headers.get('content-type') || '';
    if(isPdf ? !type.startsWith('application/pdf') : !type.includes('application/json')) return error(502,'Unexpected API response');
    const bytes = await boundedBytes(response,isPdf ? 2*1024*1024 : 3*1024*1024);
    return new Response(bytes,{status:response.status,headers:{...privateHeaders,'Content-Type':isPdf ? 'application/pdf' : 'application/json',...(isPdf ? {'Content-Disposition':'inline; filename="proposal.pdf"','Content-Security-Policy':"sandbox"} : {})}});
  } catch { return error(502,'Marketing API unavailable; reconcile current state before retrying an owner action'); }
}
async function boundedBytes(source:Request | Response, limit:number):Promise<Uint8Array<ArrayBuffer>> {
  const reader = source.body?.getReader(); if(!reader) return new Uint8Array();
  const chunks:Uint8Array[]=[]; let size=0;
  try { for(;;) {const {done,value}=await reader.read(); if(done) break; size+=value.length; if(size>limit) {await reader.cancel();throw Error('Too large');} chunks.push(value);} }
  finally {reader.releaseLock();}
  const output = new Uint8Array(size); let offset=0; for(const chunk of chunks) {output.set(chunk,offset);offset+=chunk.length;} return output;
}
