import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getReadPool } from '@/lib/db';
import { resolveVisitEligibility } from '@/server/claims/visitEligibility';

/**
 * GET /api/mobile/assignments/[id]/claim-eligibility
 *
 * Which Additional Major Job Claim tier ($12/$25/$40) the caller may pick for
 * their current visit on this job — the mobile Claim section enables only
 * that tier and shows `reason` otherwise. Evaluated for a full completion
 * (the form's Submit); failed visits are auto-claimed server-side. The report
 * submit re-checks, so this is guidance, not the gate.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    const { id } = await params;
    const pool = await getReadPool();
    const e = await resolveVisitEligibility(pool, id, { email: mobileUser.email, name: mobileUser.fullName ?? null });
    return NextResponse.json({
      success: true,
      data: {
        allowedTier: e.allowed,
        ordinal: e.facts.ordinal,
        startedAt: e.facts.startedAt,
        reason: e.reason,
      },
    });
  } catch (error) {
    console.error('[claim-eligibility] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to check claim eligibility' }, { status: 500 });
  }
}
