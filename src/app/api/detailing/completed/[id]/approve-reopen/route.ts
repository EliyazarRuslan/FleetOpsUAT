import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';

/**
 * POST /api/detailing/completed/[id]/approve-reopen
 *
 * Web-side approval of a mobile reopen request. Flips the job back to
 * IN_PROGRESS and clears reopen_status; reopen_requested_by/at are kept
 * for audit. Only valid while reopen_status='PENDING'.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    await requireRole(request, [
      'super_admin',
      'branch_manager',
      'cce',
      'customer_service',
    ]);

    const { id } = await params;

    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        UPDATE fc_detailing_jobs
        SET status = 'IN_PROGRESS',
            reopen_status = NULL,
            updated_at = GETDATE()
        WHERE id = @id AND reopen_status = 'PENDING'
      `);

    if (result.rowsAffected[0] === 0) {
      return NextResponse.json(
        { success: false, error: 'No pending reopen request for this job' },
        { status: 400 },
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.status },
      );
    }
    console.error('[approve-reopen] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to approve reopen' },
      { status: 500 },
    );
  }
}
