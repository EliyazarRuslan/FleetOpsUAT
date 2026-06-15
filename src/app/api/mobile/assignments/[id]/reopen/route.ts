import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import * as engine from '@/server/workflow';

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

    // Resolve the requester's web users.id (for the workflow initiator) and
    // display name: web users.full_name → mobileUser.fullName → email (same
    // chain as ../start).
    const userResult = await readPool
      .request()
      .input('email', sql.VarChar(256), mobileUser.email.toLowerCase())
      .query<{ id: number; full_name: string | null }>(
        `SELECT TOP 1 id, full_name FROM users WHERE LOWER(email) = @email`,
      );
    const webUserId = userResult.recordset[0]?.id ?? null;
    const requestedBy =
      userResult.recordset[0]?.full_name || mobileUser.fullName || mobileUser.email;

    // Start the DETAILING_REOPEN workflow — its onStart projector sets
    // reopen_status='PENDING' + requester fields inside the engine transaction.
    // Requires a resolved web user id as the initiator; if that is missing or the
    // engine fails (e.g. not seeded), fall back to the inline UPDATE so reopen
    // still works.
    if (webUserId != null) {
      try {
        const started = await engine.startInstance({
          objectType: 'DETAILING_REOPEN',
          objectId: id,
          initiatedBy: webUserId,
        });
        if (started.success) {
          return NextResponse.json({
            success: true,
            data: { reopenStatus: 'PENDING' },
          });
        }
        console.error('Failed to start DETAILING_REOPEN workflow:', started.error);
      } catch (engineError) {
        console.error('Failed to start DETAILING_REOPEN workflow:', engineError);
      }
    }

    // Fallback: inline reopen request (legacy / engine unavailable).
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
