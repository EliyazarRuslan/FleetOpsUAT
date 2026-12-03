// Reasoned job-action log (fc_detailing_job_actions) — the rows the Command
// Center History modal reads alongside fc_audit_log and fc_detailing_job_moves.
// Shared so /api/detailing/actions (scope cancelled, CCR reassigned, marked
// failed) and job creation write through the same self-creating table.
import { getPool, sql } from '@/lib/db';

/** Actions a CCE records with a reason, plus the creation stamp. */
export type JobActionKind =
  | 'SCOPE_REMOVED'
  | 'CCR_REASSIGNED'
  | 'MARKED_FAILED'
  /** Whole job cancelled by the CCE — the reason the Cancel dialog required. */
  | 'JOB_CANCELLED'
  | 'JOB_CREATED'
  | 'JOB_REOPENED'
  /** Open Rental ⇄ Close Rental, driven by the replacement vehicle. */
  | 'RENTAL_STATE_CHANGED'
  // Mobile recovery actions mirrored from the breakdown case onto its
  // source planner job (src/server/recoveries/recoveryJourney.ts).
  | 'RECOVERY_ACCEPTED'
  | 'RECOVERY_ASSIGNED'
  /** No. 2/3 SRT could not perform — handed back to the week lead with a reason. */
  | 'RECOVERY_RETURNED'
  | 'RECOVERY_PENDED'
  | 'RECOVERY_PEND_REPLACEMENT'
  | 'RECOVERY_CANCELLED'
  | 'RECOVERY_STATUS'
  /** Recovery Form "Where is the customer's vehicle now?" — see @/lib/recoveries/vehicleOutcome. */
  | 'RECOVERY_OUTCOME_FIXED'
  | 'RECOVERY_OUTCOME_WORKSHOP'
  | 'RECOVERY_OUTCOME_OUTSOURCED'
  /** Report submit lowered/removed a major-job claim tier the visit was not eligible for. */
  | 'CLAIM_TIER_ADJUSTED'
  /** A failed visit earned the automatic $12 major-job claim. */
  | 'CLAIM_AUTO_FAILED'
  /** Early Job $25 (spec 2026-10-14): tagged / untagged (office or Traffic),
   *  departed on time, held late, restored by Traffic. */
  | 'EARLY_JOB_TAGGED'
  | 'EARLY_JOB_UNTAGGED'
  | 'EARLY_JOB_DEPARTED'
  | 'EARLY_JOB_LATE'
  | 'EARLY_JOB_RESTORED'
  /** Back-To-Back (2026-12-02): R handed back, the customer's other car B collected instead. */
  | 'BACK_TO_BACK'
  /** Same Trip link (2026-12-03): jobs linked / unlinked as one physical trip. */
  | 'SAME_TRIP_LINKED'
  | 'SAME_TRIP_UNLINKED';

export interface JobActionEntry {
  jobId: string;
  action: JobActionKind;
  /** NOT NULL in the table — a short why/what for the history line. */
  reason: string;
  detail?: string | null;
  actorEmail?: string | null;
  /** Full name when known, else the login email — shown in the history line. */
  actorName?: string | null;
}

let tableEnsured = false;

export async function ensureJobActionsTable(): Promise<void> {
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

/** Insert one history row. Throws — callers decide whether it is fatal.
 *  Pass a transaction as `executor` to write it inside that transaction. */
export async function recordJobAction(
  entry: JobActionEntry,
  executor?: { request: () => sql.Request },
): Promise<void> {
  await ensureJobActionsTable();
  const target = executor ?? (await getPool());
  await target.request()
    .input('jobId', sql.VarChar(100), entry.jobId)
    .input('action', sql.VarChar(40), entry.action)
    .input('reason', sql.NVarChar(500), entry.reason)
    .input('detail', sql.NVarChar(400), entry.detail ?? null)
    .input('email', sql.NVarChar(255), entry.actorEmail ?? null)
    .input('name', sql.NVarChar(255), entry.actorName ?? null)
    .query(`
      INSERT INTO fc_detailing_job_actions (job_id, action, reason, detail, actor_email, actor_name)
      VALUES (@jobId, @action, @reason, @detail, @email, @name)
    `);
}

/** Display name for a history actor — full name when set, else the login email. */
export async function resolveActorName(userId: number, email: string): Promise<string> {
  try {
    const pool = await getPool();
    const me = await pool.request()
      .input('uid', sql.Int, userId)
      .query('SELECT full_name FROM users WHERE id = @uid');
    return me.recordset[0]?.full_name || email;
  } catch (err) {
    console.error('[jobActions] actor name lookup failed:', err);
    return email;
  }
}
