import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, getReadPool, sql } from '@/lib/db';

/**
 * POST /api/mobile/assignments/[id]/reopen
 *
 * A CCR/SRT requests that a COMPLETED detailing job be reopened. Marks the
 * job's reopen_status='PENDING' with the requester's name + time; the web
 * Job Completed page approves (which flips the job back to IN_PROGRESS).
 * Idempotent — re-requesting while already PENDING returns success.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 },
      );
    }

    const { id } = await params;

    const readPool = await getReadPool();
    const jobResult = await readPool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query<{ status: string | null; reopen_status: string | null }>(
        `SELECT TOP 1 status, reopen_status FROM fc_detailing_jobs WHERE id = @id`,
      );
    const job = jobResult.recordset[0];
    if (!job) {
      return NextResponse.json(
        { success: false, error: 'Job not found' },
        { status: 404 },
      );
    }
    if (job.status !== 'COMPLETED') {
      return NextResponse.json(
        { success: false, error: 'Only completed jobs can be reopened' },
        { status: 400 },
      );
    }
    // Idempotent — a pending request already exists.
    if (job.reopen_status === 'PENDING') {
      return NextResponse.json({
        success: true,
        data: { reopenStatus: 'PENDING' },
      });
    }

    // Resolve the requester's display name: web users.full_name →
    // mobileUser.fullName → email (same chain as ../start).
    const userResult = await readPool
      .request()
      .input('email', sql.VarChar(256), mobileUser.email.toLowerCase())
      .query<{ full_name: string | null }>(
        `SELECT TOP 1 full_name FROM users WHERE LOWER(email) = @email`,
      );
    const requestedBy =
      userResult.recordset[0]?.full_name || mobileUser.fullName || mobileUser.email;

    const pool = await getPool();
    await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .input('requestedBy', sql.NVarChar(255), requestedBy)
      .query(`
        UPDATE fc_detailing_jobs
        SET reopen_status = 'PENDING',
            reopen_requested_by = @requestedBy,
            reopen_requested_at = GETDATE()
        WHERE id = @id AND status = 'COMPLETED'
      `);

    return NextResponse.json({
      success: true,
      data: { reopenStatus: 'PENDING' },
    });
  } catch (error) {
    console.error('[mobile reopen] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to request reopen' },
      { status: 500 },
    );
  }
}
