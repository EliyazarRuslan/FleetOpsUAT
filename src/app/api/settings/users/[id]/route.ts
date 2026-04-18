import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { z } from 'zod';

const ROLES = [
  'super_admin', 'branch_manager', 'customer_service', 'rental_officer',
  'inspector', 'driver', 'finance', 'recovery_team', 'traffic_controller',
  'workshop_staff', 'wash_vendor', 'cce',
] as const;

const updateSchema = z.object({
  role: z.enum(ROLES).optional(),
  status: z.enum(['active', 'inactive', 'suspended']).optional(),
  fullName: z.string().min(1).max(100).optional(),
  phone: z.string().max(20).optional(),
});

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const authUser = await requireRole(request, ['super_admin']);

    const { id } = await params;
    const userId = parseInt(id);
    if (isNaN(userId)) return NextResponse.json({ success: false, error: 'Invalid user ID' }, { status: 400 });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    // Prevent self-deactivation / self-suspension — admins must not lock themselves out
    if (
      authUser.userId === userId &&
      parsed.data.status &&
      parsed.data.status !== 'active'
    ) {
      return NextResponse.json(
        { success: false, error: 'You cannot deactivate your own account' },
        { status: 400 },
      );
    }

    // Build parameterized query — no string interpolation of user input
    const pool = await getPool();
    const req = pool.request().input('id', sql.Int, userId);
    const sets: string[] = ['updated_at = GETDATE()'];

    if (parsed.data.role) {
      req.input('role', sql.VarChar(30), parsed.data.role);
      sets.push('role = @role');
    }
    if (parsed.data.status) {
      req.input('status', sql.VarChar(20), parsed.data.status);
      sets.push('status = @status');
    }
    if (parsed.data.fullName) {
      req.input('full_name', sql.NVarChar(100), parsed.data.fullName);
      sets.push('full_name = @full_name');
    }
    if (parsed.data.phone !== undefined) {
      req.input('phone', sql.VarChar(20), parsed.data.phone ?? null);
      sets.push('phone = @phone');
    }

    await req.query(`UPDATE users SET ${sets.join(', ')} WHERE id = @id`);

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[settings/users PATCH] Error:', error);
    return NextResponse.json({ success: false, error: 'Failed to update user' }, { status: 500 });
  }
}
