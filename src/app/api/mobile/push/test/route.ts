import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { notifyMobileUser } from '@/server/notifications/notify';
import { isMissingTable } from '@/server/notifications/store';

/**
 * POST /api/mobile/push/test
 *
 * Send the caller a test alert — the "it works" moment right after they turn
 * alerts on. Answers how many phones it reached.
 */
const TEST_LIMIT = { max: 5, windowMs: 10 * 60 * 1000 } as const;

export async function POST(request: NextRequest): Promise<NextResponse> {
  const mobileUser = await getMobileUserFromRequest(request);
  if (!mobileUser) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

  const limit = await checkRateLimit(`push-test:${mobileUser.id}`, TEST_LIMIT);
  if (!limit.allowed) {
    return NextResponse.json({ success: false, error: 'Too many test alerts — try again in a few minutes' }, { status: 429 });
  }

  const first = (mobileUser.fullName ?? '').trim().split(/\s+/)[0] || 'there';
  try {
    const result = await notifyMobileUser(mobileUser.id, {
      kind: 'TEST',
      title: `You're all set, ${first} 🎉`,
      body: 'Job alerts are on. You will get one here the moment a job is assigned to you.',
      url: '/m/assignments',
    });
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (isMissingTable(error)) {
      return NextResponse.json({ success: false, error: 'Job alerts are not set up on this server yet.' }, { status: 503 });
    }
    console.error('[mobile push] test failed:', error);
    return NextResponse.json({ success: false, error: 'Could not send a test alert' }, { status: 500 });
  }
}
