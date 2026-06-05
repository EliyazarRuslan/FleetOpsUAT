import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import type { Role } from '@/types/auth';

const WAIVE_ROLES: Role[] = ['finance', 'super_admin', 'branch_manager'];

const bodySchema = z.object({
  reason: z.string().min(1).max(500),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireRole(request, WAIVE_ROLES);
    const { id } = await params;

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const { reason } = parsed.data;

    const pool = await getPool();
    const existing = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT status, description FROM fc_customer_charges WHERE id = @id');

    if (existing.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }
    const row = existing.recordset[0];
    if (!['DRAFT', 'SENT', 'DISPUTED'].includes(row.status)) {
      return NextResponse.json(
        { success: false, error: `Cannot waive a charge in status ${row.status}` },
        { status: 400 },
      );
    }

    const waiveNote = `Waive: ${reason}`;
    const newDescription = row.description
      ? `${row.description}\n${waiveNote}`
      : waiveNote;
    const truncated = newDescription.length > 1000 ? newDescription.slice(0, 1000) : newDescription;

    await pool.request()
      .input('id', sql.NVarChar(100), id)
      .input('description', sql.NVarChar(1000), truncated)
      .input('approved_by', sql.Int, user.userId)
      .query(`
        UPDATE fc_customer_charges
        SET status = 'WAIVED',
            description = @description,
            approved_by_user_id = @approved_by,
            updated_at = GETDATE()
        WHERE id = @id
      `);

    return NextResponse.json({ success: true, data: { id, status: 'WAIVED' } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-charges waive]', error);
    return NextResponse.json({ success: false, error: 'Failed to waive customer charge' }, { status: 500 });
  }
}
