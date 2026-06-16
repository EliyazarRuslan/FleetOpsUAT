import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { listIncentiveRules, upsertIncentiveRule } from '@/server/incentives';
import type { Role } from '@/types/auth';

const ADMIN_ROLES: Role[] = ['super_admin'];

/**
 * Incentive rule pool (Settings → Incentives), super_admin only.
 *
 * GET — list all rules.
 * PUT — upsert a rule keyed on (jobType, role); returns the refreshed list.
 */
export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ADMIN_ROLES);

    const data = await listIncentiveRules();
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to load incentive rules' }, { status: 500 });
  }
}

const upsertSchema = z.object({
  jobType: z.string().min(1),
  role: z.string().min(1),
  amount: z.number().nonnegative(),
  label: z.string().max(255).optional(),
  active: z.boolean().optional(),
});

export async function PUT(request: NextRequest) {
  try {
    const user = await requireRole(request, ADMIN_ROLES);

    const body = await request.json().catch(() => null);
    const parsed = upsertSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    await upsertIncentiveRule(parsed.data, user.userId);
    const data = await listIncentiveRules();
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to save incentive rule' }, { status: 500 });
  }
}
