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
    await requireRole(request, ['super_admin']);

    const { id } = await params;
    const userId = parseInt(id);
    if (isNaN(userId)) return NextResponse.json({ success: false, error: 'Invalid user ID' }, { status: 400 });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const pool = await getPool();
    const sets: string[] = ['updated_at = GETDATE()'];

    if (parsed.data.role) sets.push(`role = '${parsed.data.role}'`);
    if (parsed.data.status) sets.push(`status = '${parsed.data.status}'`);
    if (parsed.data.fullName) sets.push(`full_name = N'${parsed.data.fullName.replace(/'/g, "''")}'`);
    if (parsed.data.phone !== undefined) sets.push(`phone = '${(parsed.data.phone ?? '').replace(/'/g, "''")}'`);

    await pool.request()
      .input('id', sql.Int, userId)
      .query(`UPDATE users SET ${sets.join(', ')} WHERE id = @id`);

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to update user' }, { status: 500 });
  }
}
