/**
 * POST /api/back-to-back/[id]/collected-separately
 *
 * Office action (Back-To-Back, context 2026-12-02): replacement A was
 * collected some other way, not on B's return. In ONE write transaction the
 * OPEN fc_back_to_back row closes as CLOSED/SEPARATE, "A covers <current
 * root>" is released and A goes to Pending QC (pool + availability, as
 * replacement-rejected does), and B's job drops its replacement
 * (replacement_decision NONE) so its return has no replacement stages.
 * History on both jobs; audit after commit. Row not OPEN → 409.
 *
 * Gate: detailing module, sensitive action `back-to-back-close`.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { BACK_TO_BACK_LIMITS as L } from '@/lib/backToBack/types';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { closeOpenBackToBack } from '@/server/backToBack/close';
import { backToBackNotSetUpResponse } from '@/server/backToBack/http';
import { lockBackToBack } from '@/server/backToBack/ledger';
import { hasBackToBackTable } from '@/server/backToBack/schema';
import type { BackToBackWrite } from '@/server/backToBack/writes';
import { ensureJobActionsTable, resolveActorName } from '@/server/detailing/jobActions';

const TAG = '[back-to-back collected-separately]';

const bodySchema = z.object({
  note: z.string().trim().max(L.remark).optional(),
});

const idSchema = z.coerce.number().int().positive();

type Outcome =
  | { ok: true; bJobId: string | null; writes: BackToBackWrite[]; plannedVehicle: string; actualVehicle: string }
  | { ok: false; status: 404 | 409; code: 'NOT_FOUND' | 'NOT_OPEN'; error: string };

/**
 * Lock order = the Submit's (detailing-reports locks the job row, then the
 * completion hook locks the ledger row): read the row's B job without a lock
 * (b_job_id never changes), lock B's job row, then the ledger row.
 */
async function lockBJobFirst(tx: sql.Transaction, id: number): Promise<void> {
  const peek = await tx.request()
    .input('id', sql.Int, id)
    .query<{ b_job_id: string | null }>('SELECT b_job_id FROM fc_back_to_back WHERE id = @id');
  const bJobId = peek.recordset[0]?.b_job_id;
  if (!bJobId) return;
  await tx.request()
    .input('id', sql.NVarChar(100), bJobId)
    .query('SELECT id FROM fc_detailing_jobs WITH (UPDLOCK, HOLDLOCK) WHERE id = @id');
}

async function closeInTx(
  tx: sql.Transaction,
  id: number,
  actor: { name: string; email: string },
  note: string | null,
): Promise<Outcome> {
  await lockBJobFirst(tx, id);
  const row = await lockBackToBack(tx, id);
  if (!row) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Back-To-Back not found' };
  const notOpen: Outcome = { ok: false, status: 409, code: 'NOT_OPEN', error: 'This Back-To-Back is no longer open. Refresh and try again.' };
  if (row.status !== 'OPEN') return notOpen;
  const writes = await closeOpenBackToBack(tx, row, { how: 'SEPARATE', actor, note });
  if (!writes) return notOpen;
  return { ok: true, bJobId: row.bJobId, writes, plannedVehicle: row.plannedVehicle, actualVehicle: row.actualVehicle };
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const user = await requireModuleAction(request, 'detailing', 'back-to-back-close', {
      legacyRoles: ['super_admin', 'branch_manager', 'cce', 'customer_service', 'traffic_controller'],
    });

    const idParsed = idSchema.safeParse((await params).id);
    if (!idParsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid Back-To-Back id' }, { status: 400 });
    }
    const id = idParsed.data;

    const parsed = bodySchema.safeParse((await request.json().catch(() => null)) ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' },
        { status: 400 },
      );
    }
    const note = parsed.data.note || null;

    const pool = await getPool();
    if (!(await hasBackToBackTable(pool))) return backToBackNotSetUpResponse();
    // Self-creating History table: DDL stays out of the transaction.
    await ensureJobActionsTable();
    const actor = { name: await resolveActorName(user.userId, user.email), email: user.email };

    const tx = new sql.Transaction(pool);
    await tx.begin();
    let outcome: Outcome;
    try {
      outcome = await closeInTx(tx, id, actor, note);
      if (outcome.ok) await tx.commit();
      else await tx.rollback();
    } catch (err) {
      await tx.rollback().catch((rollbackErr) => console.error(`${TAG} rollback failed:`, rollbackErr));
      throw err;
    }

    if (!outcome.ok) {
      return NextResponse.json({ success: false, code: outcome.code, error: outcome.error }, { status: outcome.status });
    }

    logActionAudit(
      { userId: user.userId, email: user.email, fullName: actor.name },
      {
        action: 'UPDATE',
        module: 'back-to-back',
        recordTable: 'fc_back_to_back',
        recordId: String(id),
        fieldName: 'status',
        oldValue: 'OPEN',
        newValue: JSON.stringify(outcome.writes),
        summary: `Back-To-Back closed: replacement ${outcome.plannedVehicle} collected separately` +
          ` (${outcome.actualVehicle}'s job continues with no replacement)${note ? ` · ${note}` : ''}`,
      },
    ).catch((e) => console.error(`${TAG} audit failed:`, e));

    return NextResponse.json({
      success: true,
      data: { id, status: 'CLOSED', closedHow: 'SEPARATE', bJobId: outcome.bJobId },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error(`${TAG} failed:`, error);
    return NextResponse.json({ success: false, error: 'Failed to close the Back-To-Back' }, { status: 500 });
  }
}
