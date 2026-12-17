import { NextRequest, NextResponse } from 'next/server';
import { rolesOf } from '@/types/auth';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';
import { canViewModule } from '@/server/fieldPermissions';
import { actorDisplayName as actorNameOf, getDisplayNamesByEmail } from '@/server/detailing/displayNames';

interface HistoryEvent {
  at: string;
  kind: string;
  label: string;
  detail: string | null;
  actor: string | null;
  /** The actor's current display name (users / mobile_users by email); falls
   *  back to the stored actor. Additive — `actor` keeps the stored value. */
  actorName: string | null;
}

/** ISO instant for the client formatter; `String(date)` gives locale text it cannot parse. */
const isoAt = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));

const ACTION_LABEL: Record<string, string> = {
  SCOPE_REMOVED: 'Job scope cancelled',
  CCR_REASSIGNED: 'CCR reassigned',
  MARKED_FAILED: 'Marked FAILED',
  JOB_CANCELLED: 'Job cancelled',
  JOB_REOPENED: 'Reopened from Cancelled — back to Wait List',
  RENTAL_STATE_CHANGED: 'Rental state changed',
  CLAIM_TIER_ADJUSTED: 'Major job claim adjusted',
  CLAIM_AUTO_FAILED: 'Failed-visit $12 claim added',
  CLAIM_EARLY_START_AUTHORIZED: 'Early-start $25 authorized',
  CLAIM_EARLY_START_DECLINED: 'Early-start $25 declined',
  EARLY_JOB_TAGGED: 'Tagged Early Job ($25)',
  EARLY_JOB_UNTAGGED: 'Early Job untagged',
  EARLY_JOB_DEPARTED: 'Departed before 08:30 — Early Job $25 kept',
  EARLY_JOB_LATE: 'Early Job $25 held — late',
  EARLY_JOB_RESTORED: 'Early Job $25 restored',
  SAME_TRIP_LINKED: 'Linked as same trip',
  SAME_TRIP_UNLINKED: 'Unlinked from same trip',
  RECOVERY_OUTCOME_FIXED: 'Vehicle outcome: Fixed on site',
  RECOVERY_OUTCOME_WORKSHOP: 'Vehicle outcome: Sent to workshop',
  RECOVERY_OUTCOME_OUTSOURCED: 'Vehicle outcome: Outsourced',
};

const CREATED = 'JOB_CREATED';

/**
 * GET /api/detailing/history?id=<jobId>
 * Full per-job history for the History modal: the job's creation, reasoned
 * actions (fc_detailing_job_actions), field/status updates (fc_audit_log) and
 * schedule moves (fc_detailing_job_moves), merged newest-first so the modal
 * opens on the latest activity and pages back through the job's life.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!(await canViewModule(rolesOf(user), 'detailing'))) {
      return NextResponse.json({ success: false, error: 'No permission to view job history' }, { status: 403 });
    }

    const id = (request.nextUrl.searchParams.get('id') ?? '').trim().slice(0, 100);
    if (!id) return NextResponse.json({ success: false, error: 'id required' }, { status: 400 });

    const pool = await getReadPool();
    const [actions, audit, moves, job, names] = await Promise.all([
      pool.request().input('jobId', sql.VarChar(100), id).query(`
        IF OBJECT_ID('fc_detailing_job_actions', 'U') IS NOT NULL
          SELECT action, reason, detail, actor_name, actor_email, created_at
          FROM fc_detailing_job_actions WHERE job_id = @jobId
      `),
      pool.request().input('jobId', sql.NVarChar(100), id).query(`
        SELECT TOP 200 field_name, new_value, summary, user_name, user_email, created_at
        FROM fc_audit_log
        WHERE record_table = 'fc_detailing_jobs' AND record_id = @jobId
        ORDER BY created_at DESC
      `),
      pool.request().input('jobId', sql.VarChar(100), id).query(`
        SELECT reason, CONVERT(varchar(10), from_date, 23) AS from_date, from_slot,
               CONVERT(varchar(10), to_date, 23) AS to_date, to_slot, moved_by, created_at
        FROM fc_detailing_job_moves WHERE job_id = @jobId
      `),
      pool.request().input('jobId', sql.VarChar(100), id).query(`
        SELECT created_at, job_date, time_slot FROM fc_detailing_jobs WHERE id = @jobId
      `),
      getDisplayNamesByEmail(),
    ]);

    const events: HistoryEvent[] = [];

    for (const r of actions.recordset ?? []) {
      const action = String(r.action);
      const actor = r.actor_name ? String(r.actor_name) : null;
      const actorName = actorNameOf(names, r.actor_email, r.actor_name);
      events.push({
        at: isoAt(r.created_at),
        kind: action,
        label: action === CREATED
          ? (actorName ? `Job created by ${actorName}` : 'Job created')
          : ACTION_LABEL[action] ?? action,
        // A creation row's reason is the channel stamp, not a CCE-typed reason;
        // an outcome row's reason repeats its label — both show detail only.
        detail: action === CREATED || action.startsWith('RECOVERY_OUTCOME_')
          ? (r.detail ? String(r.detail) : null)
          : [r.detail, r.reason ? `Reason: ${r.reason}` : null].filter(Boolean).join(' — ') || null,
        actor,
        actorName,
      });
    }

    // Jobs created before the JOB_CREATED stamp existed still deserve a first
    // entry — derived from the job row, without a name we cannot know.
    if (!events.some((e) => e.kind === CREATED) && job.recordset[0]) {
      const row = job.recordset[0];
      events.push({
        at: isoAt(row.created_at),
        kind: CREATED,
        label: 'Job created',
        detail: null,
        actor: null,
        actorName: null,
      });
    }

    for (const r of audit.recordset ?? []) {
      events.push({
        at: isoAt(r.created_at),
        kind: r.field_name === 'status' ? 'STATUS' : 'UPDATE',
        label: r.field_name === 'status'
          ? `Status → ${String(r.new_value ?? '')}`
          : String(r.summary ?? `Updated ${r.field_name}`),
        detail: null,
        actor: r.user_name ? String(r.user_name) : null,
        actorName: actorNameOf(names, r.user_email, r.user_name),
      });
    }

    for (const r of moves.recordset ?? []) {
      events.push({
        at: isoAt(r.created_at),
        kind: 'MOVE',
        label: r.reason === 'CARRY_FORWARD' ? 'Carried forward' : 'Rescheduled',
        detail: `${r.from_date}${r.from_slot ? ` ${r.from_slot}` : ''} → ${r.to_date}${r.to_slot ? ` ${r.to_slot}` : ''}`,
        actor: r.moved_by ? String(r.moved_by) : null,
        actorName: actorNameOf(names, null, r.moved_by),
      });
    }

    // Newest first — the modal opens on the latest activity. The creation
    // entry loses any tie so it stays at the very end of the list.
    events.sort((a, b) => {
      const delta = new Date(b.at).getTime() - new Date(a.at).getTime();
      if (delta !== 0) return delta;
      if (a.kind === CREATED) return 1;
      if (b.kind === CREATED) return -1;
      return 0;
    });

    // Cap the payload, keeping the newest activity and the creation entry —
    // the two ends users actually read.
    const data = events.length > 300
      ? [...events.slice(0, 299), events[events.length - 1]]
      : events;

    return NextResponse.json({ success: true, data });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
