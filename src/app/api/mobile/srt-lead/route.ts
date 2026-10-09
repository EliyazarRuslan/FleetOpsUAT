import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { resolveLeadAccess, weekStartSg } from '@/server/recoveries/srtWeekLead';

/**
 * GET /api/mobile/srt-lead
 *
 * Today's "Nombor 1 SRT". The lead is the Breakdown Roster's Main slot for
 * today; the CCE's manual nomination applies only when the roster has no Main.
 * `isMe` is true only for the No. 1. `canDispatch` is also true for No. 2 and
 * No. 3 on today's roster — they unlock assign / proceed / pend / cancel.
 * An SRT who is not rostered today may view a job; that open must not start it.
 *
 * `slots` carries today's No. 1 / 2 / 3 for the header chips and `mySlot` is
 * the caller's own slot (1 | 2 | 3 | null). `source` says where the lead came
 * from ('roster' | 'manual' | null).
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
        dutyWeekStart: access.dutyWeekStart,
        lead: access.lead
          ? { name: access.lead.name, mobileUserId: access.lead.mobileUserId }
          : null,
        isMe: access.isMe,
        canDispatch: access.canDispatch,
        slots: access.slots,
        mySlot: access.mySlot,
        source: access.source,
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
