import { NextRequest, NextResponse } from 'next/server';
import { verifyMaximoWebhook } from '@/server/integrations/maximo/auth';
import { getIntegrationStats } from '@/server/integrations/maximo/messages';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Integration health surface — per-interface message counts and last-seen
 * timestamps. Exists because the Pitstop inbound leg died silently for years;
 * monitoring polls this and alerts on staleness or ERROR growth.
 * Same shared-secret auth as the webhooks (machine-to-machine surface).
 */
export async function GET(request: NextRequest) {
  const auth = verifyMaximoWebhook(request);
  if (!auth.ok) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  try {
    const stats = await getIntegrationStats();
    return NextResponse.json({ success: true, data: { stats } }, { status: 200 });
  } catch (error: unknown) {
    console.error('[maximo:status] stats query failed', error);
    return NextResponse.json({ success: false, error: 'Failed to load stats' }, { status: 500 });
  }
}
