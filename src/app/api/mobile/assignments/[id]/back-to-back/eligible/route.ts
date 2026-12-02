import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getReadPool } from '@/lib/db';
import { BACK_TO_BACK_EMPTY_LIST } from '@/lib/backToBack/copy';
import { BACK_TO_BACK_LIMITS } from '@/lib/backToBack/types';
import { callerJobAccess } from '@/server/mobile/jobAssignment';
import { hasBackToBackTable } from '@/server/backToBack/schema';
import { backToBackScopeForJob } from '@/server/backToBack/jobScope';
import { eligibleBackToBackVehicles } from '@/server/backToBack/eligibility';
import { backToBackNotSetUpResponse, backToBackRefusalResponse } from '@/server/backToBack/http';
import { resolveBackToBackCompany } from '@/server/backToBack/confirmCopy';

/**
 * GET /api/mobile/assignments/[id]/back-to-back/eligible
 *
 * The customer's other leased vehicles the CCR may collect instead of the
 * replacement on this Returning of Vehicle visit (Back-To-Back, 2026-12-02).
 * Only a CCR on the job (jobAccessRule) may ask; anyone else gets 404. The
 * scope rule is enforced here, not only on the phone: a refusal answers
 * 403/409 with the scope code and message. 503 BACK_TO_BACK_NOT_SET_UP until
 * scripts/add-back-to-back-table.ts has run. Reads only (read pool). `company`
 * is who A stays with, as the confirm will store it (the phone's sentence).
 */
const idSchema = z.string().trim().min(1).max(BACK_TO_BACK_LIMITS.jobId);

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

    const parsed = idSchema.safeParse((await params).id);
    if (!parsed.success) return NextResponse.json({ success: false, error: 'Invalid job id' }, { status: 400 });
    const id = parsed.data;

    const pool = await getReadPool();
    if (!(await hasBackToBackTable(pool))) return backToBackNotSetUpResponse();

    const access = await callerJobAccess(pool, id, mobileUser);
    if (access !== 'OK') return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });

    const job = await backToBackScopeForJob(id, { email: mobileUser.email, fullName: mobileUser.fullName });
    if (!job.found) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    // Fail closed: a refusal always carries a reason; the fallback is unreachable.
    if (!job.scope.allowed) return backToBackRefusalResponse(job.scope.reason ?? 'NOT_READY_RETURN');

    const eligibility = await eligibleBackToBackVehicles(id);
    const { vehicles } = eligibility;
    return NextResponse.json({
      success: true,
      data: {
        vehicles,
        emptyMessage: vehicles.length > 0 ? null : BACK_TO_BACK_EMPTY_LIST,
        // Who A stays with, exactly as the confirm will store it (its sentence names it).
        company: resolveBackToBackCompany(job.card.company, eligibility.company, eligibility.customerCode),
      },
    });
  } catch (error) {
    console.error('[mobile back-to-back eligible] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load Back-To-Back vehicles' }, { status: 500 });
  }
}
