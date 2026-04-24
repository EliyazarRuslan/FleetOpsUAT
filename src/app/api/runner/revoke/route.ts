import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { pushRunnerUpdate } from '@/server/events';
import type { Role } from '@/types/auth';

const ALLOWED_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'customer_service',
  'rental_officer',
  'traffic_controller',
  'cce',
];

const schema = z.object({
  jobId: z.string().min(1).max(100),
  mode: z.enum(['REASSIGN', 'CANCEL']),
});

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!ALLOWED_ROLES.includes(user.role)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid request' },
        { status: 400 },
      );
    }
    const { jobId, mode } = parsed.data;

    const pool = await getPool();

    // Revoke all active tokens for this job.
    const revokeRes = await pool
      .request()
      .input('job_id', sql.NVarChar(100), jobId)
      .query(`
        UPDATE fc_runner_tokens
        SET revoked_at = SYSUTCDATETIME()
        WHERE job_id = @job_id AND revoked_at IS NULL
      `);

    const revokedCount = revokeRes.rowsAffected[0] ?? 0;

    if (mode === 'CANCEL') {
      // Full cancel — clear runner state on job row.
      await pool
        .request()
        .input('id', sql.NVarChar(100), jobId)
        .query(`
          UPDATE fc_detailing_jobs
          SET pick_up_by = NULL,
              runner_status = NULL,
              runner_remarks = NULL,
              runner_arrival_at = NULL,
              updated_at = GETDATE()
          WHERE id = @id
        `);
    } else {
      // Reassign — keep job intact, just clear runner-progress snapshot
      // so the fresh handoff starts clean.
      await pool
        .request()
        .input('id', sql.NVarChar(100), jobId)
        .query(`
          UPDATE fc_detailing_jobs
          SET runner_status = NULL,
              runner_remarks = NULL,
              runner_arrival_at = NULL,
              updated_at = GETDATE()
          WHERE id = @id
        `);
    }

    try {
      pushRunnerUpdate({
        jobId,
        token: '',
        status: mode === 'CANCEL' ? 'CANCELLED' : 'REASSIGN',
        createdAt: new Date().toISOString(),
      });
    } catch (emitErr) {
      console.error('[runner revoke] socket emit failed:', emitErr);
    }

    return NextResponse.json({
      success: true,
      data: { revokedCount, mode },
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Revoke failed' },
      { status: 500 },
    );
  }
}
