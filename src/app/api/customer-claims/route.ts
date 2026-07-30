import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { listClaims } from '@/server/customerClaims';
import type {
  ClaimCategory,
  ClaimStatus,
  ListClaimsFilters,
} from '@/server/customerClaims';
import type { Role } from '@/types/auth';

const READ_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'cce',
  'customer_service',
  'finance',
];

const CLAIM_STATUSES: ClaimStatus[] = ['SUBMITTED', 'APPROVED', 'REJECTED', 'BILLED'];
const CLAIM_CATEGORIES: ClaimCategory[] = ['ERP', 'PARKING', 'PETROL', 'DAMAGES'];

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'customer-charges', { legacyRoles: READ_ROLES });

    const url = new URL(request.url);
    const filters: ListClaimsFilters = {};

    const status = url.searchParams.get('status');
    if (status && (CLAIM_STATUSES as string[]).includes(status)) {
      filters.status = status as ClaimStatus;
    }

    const category = url.searchParams.get('category');
    if (category && (CLAIM_CATEGORIES as string[]).includes(category)) {
      filters.category = category as ClaimCategory;
    }

    const customerCode = url.searchParams.get('customerCode');
    if (customerCode) filters.customerCode = customerCode;

    const from = url.searchParams.get('from');
    if (from) filters.from = from;

    const to = url.searchParams.get('to');
    if (to) filters.to = to;

    const data = await listClaims(filters);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-claims GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load customer claims' }, { status: 500 });
  }
}
