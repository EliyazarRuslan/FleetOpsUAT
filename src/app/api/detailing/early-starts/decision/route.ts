import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { pushJobUpdated } from '@/server/events';
import { AmendError } from '@/server/detailing/amendReport';
import { decideEarlyJob } from '@/server/claims/earlyJobDecide';
import { EarlyJobError } from '@/server/claims/earlyJobCap';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  jobId: z.string().trim().min(1).max(100),
  decision: z.enum(['UNTAG', 'RESTORE', 'RETAG']),
  note: z.string().trim().max(500).optional(),
});

/**
 * POST /api/detailing/early-starts/decision { jobId, decision, note? }
 *
 * Traffic's Early Job $25 controls: UNTAG (any tagged state), RESTORE (a held
 * LATE job), RETAG (an untagged job with Job Time ≤ 09:15). Restore, and untag
 * after a Depart outcome, need a reason (checked server-side against the
 * current state). One paying Early Job per CCR per day; never your own visit.
 * A filed report is amended ±$25.
 *
 * 200 { success, data: { item, changed } } · 400 body / reason · 403 grant /
 * own visit · 404 · 409 wrong state, cap, report changed.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const user = await requireModuleAction(request, 'detailing', 'authorize-early-start', {
      legacyRoles: ['traffic_controller'],
    });
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, data: null, error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 });
    }
    const body = parsed.data;
    const result = await decideEarlyJob({
      jobId: body.jobId,
      action: body.decision,
      note: body.note || null,
      actor: { userId: user.userId, email: user.email, fullName: user.fullName || user.email },
    });
    if (result.changed) pushJobUpdated({ id: body.jobId });
    return NextResponse.json({ success: true, data: result, error: null });
  } catch (error) {
    if (error instanceof AuthError || error instanceof EarlyJobError || error instanceof AmendError) {
      return NextResponse.json({ success: false, data: null, error: error.message }, { status: error.status });
    }
    console.error('[detailing/early-starts/decision] failed:', error);
    return NextResponse.json({ success: false, data: null, error: 'Failed to save the Early Job change' }, { status: 500 });
  }
}
