import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { rolesOf, type Role } from '@/types/auth';

const ACCEPT_ROLES: Role[] = ['customer_service', 'sales_exec', 'super_admin', 'branch_manager'];
const OVERRIDE_ROLES: Role[] = ['super_admin', 'branch_manager'];

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'open-rentals', 'accept', { legacyRoles: ACCEPT_ROLES });
    const { id } = await params;

    const pool = await getPool();
    const jobRes = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        SELECT id, assigned_sales_exec_id, open_rental_accepted_at, job_type
        FROM jobs WHERE id = @id
      `);

    if (jobRes.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }
    const job = jobRes.recordset[0];

    if (job.open_rental_accepted_at != null) {
      return NextResponse.json({ success: false, error: 'Already accepted' }, { status: 400 });
    }

    // Union across held roles — a second role must grant the override too.
    const isOverride = rolesOf(user).some((r) => OVERRIDE_ROLES.includes(r));
    if (!isOverride && job.assigned_sales_exec_id !== user.userId) {
      return NextResponse.json(
        { success: false, error: 'Only the assigned sales exec can accept this job' },
        { status: 403 },
      );
    }

    await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        UPDATE jobs
        SET open_rental_accepted_at = GETDATE(),
            updated_at = GETDATE()
        WHERE id = @id
      `);

    const updated = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        SELECT id, status, job_type, assigned_sales_exec_id, open_rental_accepted_at
        FROM jobs WHERE id = @id
      `);

    return NextResponse.json({ success: true, data: updated.recordset[0] });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[jobs open-rental accept]', error);
    return NextResponse.json({ success: false, error: 'Failed to accept job' }, { status: 500 });
  }
}
