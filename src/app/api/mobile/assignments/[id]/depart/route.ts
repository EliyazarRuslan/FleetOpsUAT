import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { departVisit } from '@/server/claims/earlyJobDepart';
import { EarlyJobError } from '@/server/claims/earlyJobCap';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({ tappedAt: z.string().max(40).optional() });

/**
 * POST /api/mobile/assignments/[id]/depart  { tappedAt? }
 *
 * The CCR taps Depart when leaving for the job (from 07:00 on the job day,
 * before Start). The SERVER stamps the time and settles ON_TIME / LATE from it;
 * `tappedAt` (a queued offline tap) is kept only as the phone's reported time
 * for Traffic. On a SCHEDULED Early Job's first CCR visit, before 08:30 ->
 * ON_TIME, otherwise LATE. A replay of an earlier Depart returns the first
 * stamp unchanged.
 *
 * 200 { success, data: { departedAt, state, outcome, capReached } } · 400 bad
 * body · 401 · 404 · 409 already started / window not open / not your visit.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    const { id } = await params;
    const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ success: false, error: 'Invalid Depart request' }, { status: 400 });
    const data = await departVisit({
      jobId: id,
      caller: { id: String(mobileUser.id), email: mobileUser.email, fullName: mobileUser.fullName ?? null },
      tappedAt: parsed.data.tappedAt ?? null,
      now: new Date(),
    });
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof EarlyJobError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[mobile depart] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to record Depart' }, { status: 500 });
  }
}
