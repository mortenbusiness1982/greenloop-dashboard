import {NextResponse} from 'next/server';
// Return an actual 404 before the shared dashboard starts streaming.
// Matcher is Marketing-only; other routes are outside this guard.
export function proxy() {
  if(process.env.MARKETING_DASHBOARD_ENABLED !== 'true') return new NextResponse('Not found',{status:404,headers:{'Cache-Control':'private, no-store'}});
  return NextResponse.next();
}
export const config={matcher:['/admin/marketing/:path*','/api/marketing/:path*']};
