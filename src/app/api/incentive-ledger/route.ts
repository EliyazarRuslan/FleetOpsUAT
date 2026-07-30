import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { listLedger, type LedgerFilters } from '@/server/incentives';
import type { Role } from '@/types/auth';

const READ_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce', 'finance'];

/**
 * GET /api/incentive-ledger — incentive ledger rows (Module F, Layer 2).
 * Query: status, periodMonth, userId, jobType (all optional).
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'incentives', { legacyRoles: READ_ROLES });

    const url = new URL(request.url);
    const status = url.searchParams.get('status') ?? '';
    const periodMonth = url.searchParams.get('periodMonth') ?? '';
    const userIdRaw = url.searchParams.get('userId') ?? '';
    const jobType = url.searchParams.get('jobType') ?? '';

    const filters: LedgerFilters = {};
    if (status) filters.status = status;
    if (periodMonth) filters.periodMonth = periodMonth;
    if (jobType) filters.jobType = jobType;
    if (userIdRaw) {
      const userId = parseInt(userIdRaw, 10);
      if (Number.isFinite(userId)) filters.userId = userId;
    }

    const data = await listLedger(filters);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to load incentive ledger' }, { status: 500 });
  }
}
