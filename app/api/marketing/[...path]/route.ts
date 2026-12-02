import { proxyMarketing } from '@/lib/marketingProxy';
export const dynamic = 'force-dynamic';
async function handler(request:Request, context:{params:Promise<{path:string[]}>}) {
  return proxyMarketing(request,(await context.params).path,{enabled:process.env.MARKETING_DASHBOARD_ENABLED === 'true',agentDraftRead:process.env.MARKETING_AGENT_DRAFT_READ_ENABLED==='true',ownerFiles:process.env.MARKETING_OWNER_DRAFTS_ENABLED === 'true',origin:process.env.MARKETING_API_ORIGIN});
}
export {handler as GET, handler as POST};
