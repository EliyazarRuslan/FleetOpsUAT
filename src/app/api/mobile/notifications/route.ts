import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { pushConfig } from '@/server/notifications/push';
import { isMissingTable, listNotifications } from '@/server/notifications/store';

/**
 * GET /api/mobile/notifications
 *
 * The caller's bell: newest alerts first, unread count, and whether this
 * server can push (VAPID configured) with the public key the phone needs to
 * subscribe. Before the migration has run, the list is empty (`ready: false`).
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const mobileUser = await getMobileUserFromRequest(request);
  if (!mobileUser) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

  const config = pushConfig();
  const push = { configured: config !== null, publicKey: config?.publicKey ?? null };
  try {
    const { items, unread } = await listNotifications(mobileUser.id);
    return NextResponse.json(
      { success: true, data: { items, unread, push, ready: true } },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    if (isMissingTable(error)) {
      return NextResponse.json(
        { success: true, data: { items: [], unread: 0, push, ready: false } },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    }
    console.error('[mobile notifications] list failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load notifications' }, { status: 500 });
  }
}
