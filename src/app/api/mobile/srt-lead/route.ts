import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getWeekLead, weekStartSg } from '@/server/recoveries/srtWeekLead';

/**
 * GET /api/mobile/srt-lead
 *
 * The week's "Nombor 1 SRT" nomination (set by the CCE from the Command
 * Center Breakdown Jobs panel). `isMe` tells the app to unlock the assign
 * controls on the Recovery surface — the server-side gate lives in
 * /api/mobile/recoveries/[id]/assign either way.
 */
export async function GET(request: NextRequest) {
  try {
    const caller = await getMobileUserFromRequest(request);
    if (!caller) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }
    const lead = await getWeekLead();
    return NextResponse.json({
      success: true,
      data: {
        weekStart: weekStartSg(),
        lead: lead
          ? { name: lead.name, mobileUserId: lead.mobileUserId }
          : null,
        isMe: lead != null && lead.mobileUserId === caller.id,
      },
    });
  } catch (error) {
    console.error('[mobile/srt-lead]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load the SRT lead' },
      { status: 500 },
    );
  }
}
