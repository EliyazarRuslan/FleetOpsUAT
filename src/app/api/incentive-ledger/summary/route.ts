import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getIncentiveSummary } from '@/server/incentives';
import type { Role } from '@/types/auth';

const READ_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce', 'finance'];

/**
 * GET /api/incentive-ledger/summary — aggregate ledger summary (Module F, Layer 2).
 * Query: periodMonth (optional, YYYY-MM).
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'incentives', { legacyRoles: READ_ROLES });

    const periodMonth = new URL(request.url).searchParams.get('periodMonth') ?? '';
    const data = await getIncentiveSummary(periodMonth || undefined);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to load incentive summary' }, { status: 500 });
  }
}
