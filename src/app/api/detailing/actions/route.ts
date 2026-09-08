import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rolesOf } from '@/types/auth';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getReadPool, getPool, sql } from '@/lib/db';
import { canViewModule, canEditField } from '@/server/fieldPermissions';
import { ensureJobActionsTable, recordJobAction, resolveActorName } from '@/server/detailing/jobActions';

/** Reasoned job actions (scope cancelled, CCR reassigned, marked failed, job
 *  cancelled) — the CCE must give a reason; each entry lands in the job's
 *  History log. */

const ACTIONS = ['SCOPE_REMOVED', 'CCR_REASSIGNED', 'MARKED_FAILED', 'JOB_CANCELLED'] as const;

const createSchema = z.object({
  jobId: z.string().trim().min(1).max(100),
  action: z.enum(ACTIONS),
  reason: z.string().trim().min(3, 'Reason required (min 3 chars)').max(500),
  detail: z.string().trim().max(400).optional(),
});

/** POST — record a reasoned action against a job. */
export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'detailing', 'row-actions');

    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    }
    const { jobId, action, reason, detail } = parsed.data;

    // Each action is gated on the same field right its follow-up PATCH needs:
    // the scope actions mutate the workshop/scope pairs; JOB_CANCELLED is a
    // status change. Without this, any authenticated role could fabricate
    // history entries.
    const gateField = action === 'JOB_CANCELLED' ? 'status' : 'workshopScopes';
    if (!(await canEditField(rolesOf(user), 'detailing', gateField))) {
      return NextResponse.json({ success: false, error: 'No permission to record job actions' }, { status: 403 });
    }

    await ensureJobActionsTable();
    const pool = await getPool();

    // Only real jobs get history rows.
    const job = await pool.request()
      .input('jid', sql.VarChar(100), jobId)
      .query('SELECT 1 FROM fc_detailing_jobs WHERE id = @jid');
    if (job.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }

    await recordJobAction({
      jobId,
      action,
      reason,
      detail: detail ?? null,
      actorEmail: user.email,
      actorName: await resolveActorName(user.userId, user.email),
    });

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

/** GET ?id=<jobId> — the job's reasoned actions, newest first. */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!(await canViewModule(rolesOf(user), 'detailing'))) {
      return NextResponse.json({ success: false, error: 'No permission to view job actions' }, { status: 403 });
    }

    const id = (request.nextUrl.searchParams.get('id') ?? '').trim().slice(0, 100);
    if (!id) return NextResponse.json({ success: false, error: 'id required' }, { status: 400 });

    await ensureJobActionsTable();
    const pool = await getReadPool();
    const result = await pool.request()
      .input('jobId', sql.VarChar(100), id)
      .query(`
        SELECT action, reason, detail, actor_name, created_at
        FROM fc_detailing_job_actions
        WHERE job_id = @jobId
        ORDER BY created_at DESC
      `);

    return NextResponse.json({ success: true, data: result.recordset });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
