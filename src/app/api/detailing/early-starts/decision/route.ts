import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { pushJobUpdated } from '@/server/events';
import { AmendError } from '@/server/detailing/amendReport';
import { decideEarlyStart, EarlyStartError } from '@/server/claims/earlyStartDecide';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MIN_REASON = 3;

const bodySchema = z
  .object({
    jobId: z.string().trim().min(1).max(100),
    visitSeq: z.number().int().positive().nullable(),
    mobileUserId: z.string().trim().min(1).max(100),
    decision: z.enum(['AUTHORIZED', 'DECLINED']),
    note: z.string().trim().max(500).optional(),
  })
  .refine((b) => b.decision !== 'DECLINED' || (b.note ?? '').length >= MIN_REASON, {
    message: 'A reason is required to decline',
    path: ['note'],
  });

/**
 * POST /api/detailing/early-starts/decision
 * { jobId, visitSeq, mobileUserId, decision: 'AUTHORIZED' | 'DECLINED', note? }
 *
 * Traffic authorizes (or declines / withdraws) one CCR visit's early-start
 * $25. Authorizing amends the visit's report (+$25 tier) so the claim, the
 * timesheet and — on an approved claim — a Finance delta follow. One per CCR
 * per day; never your own visit. Repeating the current decision is a no-op.
 *
 * 200 { success, data: { item, changed } } · 400 bad body · 403 no grant /
 * own visit · 409 not an early start, cap reached, report changed.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const user = await requireModuleAction(request, 'detailing', 'authorize-early-start', {
      // Traffic only (user decision 2026-10-13); super_admin always passes.
      legacyRoles: ['traffic_controller'],
    });
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, data: null, error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 });
    }
    const body = parsed.data;
    const result = await decideEarlyStart({
      jobId: body.jobId,
      visitSeq: body.visitSeq,
      mobileUserId: body.mobileUserId,
      decision: body.decision,
      note: body.note || null,
      actor: { userId: user.userId, email: user.email, fullName: user.fullName || user.email },
    });
    if (result.changed) pushJobUpdated({ id: body.jobId });
    return NextResponse.json({ success: true, data: result, error: null });
  } catch (error) {
    if (error instanceof AuthError || error instanceof EarlyStartError || error instanceof AmendError) {
      return NextResponse.json({ success: false, data: null, error: error.message }, { status: error.status });
    }
    console.error('[detailing/early-starts/decision] failed:', error);
    return NextResponse.json({ success: false, data: null, error: 'Failed to save the early-start decision' }, { status: 500 });
  }
}
