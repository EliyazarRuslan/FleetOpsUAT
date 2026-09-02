import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { resolveLeadAccess, weekStartSg } from '@/server/recoveries/srtWeekLead';

/**
 * GET /api/mobile/srt-lead
 *
 * The week's "Nombor 1 SRT" nomination (set by the CCE from the Command
 * Center Breakdown Jobs panel). `isMe` / `canDispatch` are true only for
 * the nominated No. 1 — they unlock assign / proceed / pend / cancel.
 * Other SRTs may view a job; that open must not start it.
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
    const access = await resolveLeadAccess(caller);
    return NextResponse.json({
      success: true,
      data: {
        weekStart: weekStartSg(),
        lead: access.lead
          ? { name: access.lead.name, mobileUserId: access.lead.mobileUserId }
          : null,
        isMe: access.isMe,
        canDispatch: access.canDispatch,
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
