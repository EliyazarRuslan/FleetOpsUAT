import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { approveClaim, getClaimById } from '@/server/customerClaims';
import type { Role } from '@/types/auth';

const CRUD_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'cce',
  'customer_service',
  'finance',
];

const approveSchema = z.object({
  customerCode: z.string().min(1).max(50),
  customerName: z.string().min(1).max(255),
  amount: z.number().positive().optional(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireRole(request, CRUD_ROLES);
    const { id } = await params;

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = approveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    try {
      await approveClaim(id, user.userId, parsed.data);
    } catch (serviceError) {
      console.error('[customer-claims approve]', serviceError);
      return NextResponse.json(
        { success: false, error: 'Claim cannot be approved' },
        { status: 409 },
      );
    }

    const claim = await getClaimById(id);
    if (!claim) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: claim });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-claims approve]', error);
    return NextResponse.json({ success: false, error: 'Failed to approve customer claim' }, { status: 500 });
  }
}
