import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { parseRolesCsv, type Role } from '@/types/auth';

const ASSIGN_ROLES: Role[] = [
  'cce',
  'customer_service',
  'super_admin',
  'branch_manager',
];

const bodySchema = z.object({
  salesExecUserId: z.number().int().positive(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireModuleAction(request, 'open-rentals', 'assign-sales', { legacyRoles: ASSIGN_ROLES });
    const { id } = await params;

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const { salesExecUserId } = parsed.data;

    const pool = await getPool();

    const jobRes = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT id, status, job_type FROM jobs WHERE id = @id');
    if (jobRes.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }
    const job = jobRes.recordset[0];
    if (job.job_type !== 'OPEN_RENTAL_HANDOFF') {
      return NextResponse.json(
        { success: false, error: 'Only OPEN_RENTAL_HANDOFF jobs can assign a sales exec' },
        { status: 400 },
      );
    }

    const userRes = await pool.request()
      .input('uid', sql.Int, salesExecUserId)
      .query('SELECT id, role, roles, status FROM users WHERE id = @uid');
    if (userRes.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Assignee not found' }, { status: 404 });
    }
    const target = userRes.recordset[0];
    const targetRoles = parseRolesCsv(target.roles as string | null, target.role as Role);
    if (!targetRoles.includes('customer_service')) {
      return NextResponse.json(
        { success: false, error: 'Target user must have the Customer Service role' },
        { status: 400 },
      );
    }
    if (target.status !== 'active') {
      return NextResponse.json(
        { success: false, error: 'Target user is not active' },
        { status: 400 },
      );
    }

    const nextStatus = job.status === 'PENDING' ? 'IN_PROGRESS' : job.status;

    await pool.request()
      .input('id', sql.NVarChar(100), id)
      .input('sales_exec_id', sql.Int, salesExecUserId)
      .input('status', sql.NVarChar(32), nextStatus)
      .query(`
        UPDATE jobs
        SET assigned_sales_exec_id = @sales_exec_id,
            status = @status,
            updated_at = GETDATE()
        WHERE id = @id
      `);

    const updated = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        SELECT id, status, job_type, assigned_sales_exec_id, open_rental_accepted_at,
               scheduled_start_at, scheduled_end_at, title
        FROM jobs WHERE id = @id
      `);

    return NextResponse.json({ success: true, data: updated.recordset[0] });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[jobs open-rental assign-sales]', error);
    return NextResponse.json({ success: false, error: 'Failed to assign sales exec' }, { status: 500 });
  }
}
