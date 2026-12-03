// Local staging rehearsal only. Never enable this surface on a production deployment.
export function batchStagingEnabled(){
  if(process.env.MARKETING_BATCH_CONFIRM_STAGING!=='true'||process.env.VERCEL_ENV==='production')return false;
  try{
    const url=new URL(process.env.MARKETING_API_ORIGIN||'');
    return ['localhost','127.0.0.1','[::1]'].includes(url.hostname)&&['http:','https:'].includes(url.protocol)&&
      !url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash;
  }catch{return false;}
}
