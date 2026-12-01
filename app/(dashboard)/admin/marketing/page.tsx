import {notFound} from 'next/navigation';
import MarketingWorkspace from '@/components/marketing/MarketingWorkspace';
export const dynamic='force-dynamic';
export default async function MarketingPage({searchParams}:{searchParams:Promise<{proposal?:string;revision?:string}>}) {
  if(process.env.MARKETING_DASHBOARD_ENABLED !== 'true') notFound();
  const query=await searchParams;
  const proposal=typeof query.proposal==='string'&&/^[0-9a-f-]{36}$/i.test(query.proposal)?query.proposal:'';
  const revision=typeof query.revision==='string'&&/^[1-9][0-9]{0,5}$/.test(query.revision)?Number(query.revision):0;
  return <MarketingWorkspace initialProposal={proposal} initialRevision={revision}/>;
}
