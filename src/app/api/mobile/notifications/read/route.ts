import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { isMissingTable, markRead } from '@/server/notifications/store';

/**
 * POST /api/mobile/notifications/read   { ids?: number[] }
 *
 * Mark the caller's alerts read — the listed ids, or every unread one when
 * `ids` is left out. Only ever touches the caller's own rows.
 */
const bodySchema = z.object({ ids: z.array(z.number().int().positive()).max(100).optional() });

export async function POST(request: NextRequest): Promise<NextResponse> {
  const mobileUser = await getMobileUserFromRequest(request);
  if (!mobileUser) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ success: false, error: 'Invalid ids' }, { status: 400 });

  try {
    await markRead(mobileUser.id, parsed.data.ids ?? 'all');
    return NextResponse.json({ success: true });
  } catch (error) {
    if (isMissingTable(error)) return NextResponse.json({ success: true });
    console.error('[mobile notifications] mark read failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to update notifications' }, { status: 500 });
  }
}
