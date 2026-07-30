import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rolesOf } from '@/types/auth';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getReadPool, getPool, sql } from '@/lib/db';
import { canViewModule, canEditField } from '@/server/fieldPermissions';

/** Reasoned job actions (scope cancelled, CCR reassigned, marked failed…) —
 *  the CCE must give a reason; each entry lands in the job's History log. */

const ACTIONS = ['SCOPE_REMOVED', 'CCR_REASSIGNED', 'MARKED_FAILED'] as const;

let tableEnsured = false;
async function ensureTable(): Promise<void> {
  if (tableEnsured) return;
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name = 'fc_detailing_job_actions' AND xtype = 'U')
    BEGIN
      CREATE TABLE fc_detailing_job_actions (
        id INT IDENTITY(1,1) PRIMARY KEY,
        job_id VARCHAR(100) NOT NULL,
        action VARCHAR(40) NOT NULL,
        reason NVARCHAR(500) NOT NULL,
        detail NVARCHAR(400) NULL,
        actor_email NVARCHAR(255) NULL,
        actor_name NVARCHAR(255) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE()
      );
      CREATE INDEX IX_fc_detailing_job_actions_job ON fc_detailing_job_actions(job_id);
    END
  `);
  tableEnsured = true;
}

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

    // All three reasoned actions mutate the job's workshop/scope pairs — the
    // same right the PATCH enforces. Without this, any authenticated role
    // could fabricate history entries.
    if (!(await canEditField(rolesOf(user), 'detailing', 'workshopScopes'))) {
      return NextResponse.json({ success: false, error: 'No permission to record job actions' }, { status: 403 });
    }

    await ensureTable();
    const pool = await getPool();

    // Only real jobs get history rows.
    const job = await pool.request()
      .input('jid', sql.VarChar(100), jobId)
      .query('SELECT 1 FROM fc_detailing_jobs WHERE id = @jid');
    if (job.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }

    // Actor name for the history log — full name when available, else email.
    const me = await pool.request()
      .input('uid', sql.Int, user.userId)
      .query('SELECT full_name FROM users WHERE id = @uid');
    const actorName = me.recordset[0]?.full_name || user.email;

    await pool.request()
      .input('jobId', sql.VarChar(100), jobId)
      .input('action', sql.VarChar(40), action)
      .input('reason', sql.NVarChar(500), reason)
      .input('detail', sql.NVarChar(400), detail ?? null)
      .input('email', sql.NVarChar(255), user.email)
      .input('name', sql.NVarChar(255), actorName)
      .query(`
        INSERT INTO fc_detailing_job_actions (job_id, action, reason, detail, actor_email, actor_name)
        VALUES (@jobId, @action, @reason, @detail, @email, @name)
      `);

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

    await ensureTable();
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
