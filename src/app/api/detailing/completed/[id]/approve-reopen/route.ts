import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { rolesOf } from '@/types/auth';
import * as engine from '@/server/workflow';

/** Map a workflow-engine error message to the HTTP status the clients expect. */
function engineErrorStatus(error: string | undefined): number {
  const message = error ?? '';
  if (message.includes('assigned to another approver')) return 403;
  if (message.includes('already') || message.includes('not pending')) return 409;
  return 400;
}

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
    const user = await requireModuleAction(request, 'detailing', 'approve-reopen', {
      legacyRoles: ['super_admin', 'branch_manager', 'cce', 'customer_service'],
    });

    const { id } = await params;

    // Route through the workflow engine when an instance exists. The
    // DETAILING_REOPEN projector flips fc_detailing_jobs to IN_PROGRESS and
    // clears reopen_status inside the engine transaction, so we must NOT also
    // run the inline UPDATE here on success.
    const instance = await engine.getInstanceForObject('DETAILING_REOPEN', id);
    if (instance) {
      const decided = await engine.approve({
        instanceId: instance.id,
        userId: user.userId,
        roles: rolesOf(user),
      });
      if (!decided.success) {
        return NextResponse.json(
          { success: false, error: decided.error ?? 'Failed to approve reopen' },
          { status: engineErrorStatus(decided.error) },
        );
      }
      return NextResponse.json({ success: true });
    }

    // Legacy fallback (no engine instance — pending request created before the
    // engine): keep the original inline UPDATE unchanged.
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
