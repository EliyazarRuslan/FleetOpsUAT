import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { isAllowedPushEndpoint, pushConfig } from '@/server/notifications/push';
import { deleteSubscription, hasSubscription, isMissingTable, saveSubscription } from '@/server/notifications/store';

/**
 * Web Push subscription for the caller's phone.
 *
 *   POST   { endpoint, keys: { p256dh, auth } }  turn job alerts on
 *   DELETE { endpoint }                          turn them off
 *   PUT    { endpoint }                          is this phone still on? ({ on })
 *
 * The endpoint must be an https URL on a known browser push service (Google,
 * Apple, Mozilla, Microsoft) — the server POSTs to it, so nothing else is
 * accepted (SSRF guard, also re-checked at send time).
 */
const endpointSchema = z.string().max(1000).refine(isAllowedPushEndpoint, 'Not a browser push service address');
const subscribeSchema = z.object({
  endpoint: endpointSchema,
  keys: z.object({ p256dh: z.string().min(16).max(200), auth: z.string().min(8).max(100) }),
});
const endpointOnly = z.object({ endpoint: endpointSchema });
const SUBSCRIBE_LIMIT = { max: 20, windowMs: 60 * 60 * 1000 } as const;

const fail = (error: string, status: number, code?: string) =>
  NextResponse.json({ success: false, error, ...(code ? { code } : {}) }, { status });

const NOT_READY = 'Job alerts are not set up on this server yet. Ask the office.';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const mobileUser = await getMobileUserFromRequest(request);
  if (!mobileUser) return fail('Unauthorized', 401);
  if (!pushConfig()) return fail(NOT_READY, 503, 'PUSH_NOT_CONFIGURED');

  const parsed = subscribeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail('Invalid subscription', 400);

  const limit = await checkRateLimit(`push-subscribe:${mobileUser.id}`, SUBSCRIBE_LIMIT);
  if (!limit.allowed) return fail('Too many tries — wait a little and try again', 429);

  try {
    await saveSubscription(mobileUser.id, {
      endpoint: parsed.data.endpoint,
      p256dh: parsed.data.keys.p256dh,
      auth: parsed.data.keys.auth,
      userAgent: request.headers.get('user-agent'),
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (isMissingTable(error)) return fail(NOT_READY, 503, 'PUSH_NOT_READY');
    console.error('[mobile push] subscribe failed:', error);
    return fail('Could not turn on alerts', 500);
  }
}

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  const mobileUser = await getMobileUserFromRequest(request);
  if (!mobileUser) return fail('Unauthorized', 401);
  const parsed = endpointOnly.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail('Invalid subscription', 400);
  try {
    await deleteSubscription(parsed.data.endpoint, mobileUser.id);
    return NextResponse.json({ success: true });
  } catch (error) {
    if (isMissingTable(error)) return NextResponse.json({ success: true });
    console.error('[mobile push] unsubscribe failed:', error);
    return fail('Could not turn off alerts', 500);
  }
}

export async function PUT(request: NextRequest): Promise<NextResponse> {
  const mobileUser = await getMobileUserFromRequest(request);
  if (!mobileUser) return fail('Unauthorized', 401);
  const parsed = endpointOnly.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail('Invalid subscription', 400);
  try {
    return NextResponse.json({ success: true, data: { on: await hasSubscription(mobileUser.id, parsed.data.endpoint) } });
  } catch (error) {
    if (isMissingTable(error)) return NextResponse.json({ success: true, data: { on: false } });
    console.error('[mobile push] status failed:', error);
    return fail('Could not check alerts', 500);
  }
}
