import {notFound} from 'next/navigation';
import MarketingWorkspace from '@/components/marketing/MarketingWorkspace';
import {draftId} from '@/lib/marketingOwnerDraft';
import {batchStagingEnabled} from '@/lib/marketingBatchStaging';
export const dynamic='force-dynamic';
export default async function MarketingPage({searchParams}:{searchParams:Promise<{proposal?:string;revision?:string;ownerDraft?:string}>}) {
  if(process.env.MARKETING_DASHBOARD_ENABLED !== 'true') notFound();
  const query=await searchParams;
  const proposal=typeof query.proposal==='string'&&/^[0-9a-f-]{36}$/i.test(query.proposal)?query.proposal:'';
  const revision=typeof query.revision==='string'&&/^[1-9][0-9]{0,5}$/.test(query.revision)?Number(query.revision):0;
  const ownerFiles=process.env.MARKETING_OWNER_DRAFTS_ENABLED==='true';
  const id=typeof query.ownerDraft==='string' && draftId.test(query.ownerDraft)?query.ownerDraft:'';
  return <MarketingWorkspace batchStaging={batchStagingEnabled()} agentDraftRead={process.env.MARKETING_AGENT_DRAFT_READ_ENABLED==='true'} initialProposal={proposal} initialRevision={revision} ownerFiles={ownerFiles} initialOwnerDraft={id}/>;
}
