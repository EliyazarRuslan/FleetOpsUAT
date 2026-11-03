// Early Job $25 storage. The tag is fc_detailing_jobs.early_job (+ _source);
// the state is the latest fc_early_start_decisions row whose decision is one
// of EARLY_JOB_LOGS (old AUTHORIZED / DECLINED rows are history only — Q3).
// Spec: docs/superpowers/specs/2026-10-14-early-job-depart-design.md (Data)
import type { ClaimExecutor } from './projectRunnerClaim';
import { sql } from '@/lib/db';
import {
  EARLY_JOB_LOGS,
  isEarlyJobLog,
  type EarlyJobLog,
  type EarlyJobSource,
} from '@/lib/claims/earlyStart';
import type { WorkshopScopePair } from '@/app/(dashboard)/command-center/_lib/workshopScopes';

/**
 * Idempotent DDL, one statement per entry (run in order by
 * scripts/add-early-start-decisions.ts). The v1 index covers mobile_user_id,
 * so it is dropped before that column becomes nullable (TAGGED rows have no CCR).
 */
export const EARLY_JOB_DDL: readonly string[] = [
  `IF OBJECT_ID('fc_early_start_decisions', 'U') IS NULL
     CREATE TABLE fc_early_start_decisions (
       id INT IDENTITY(1,1) PRIMARY KEY,
       job_id NVARCHAR(100) NOT NULL,
       visit_seq INT NULL,
       mobile_user_id NVARCHAR(100) NULL,
       report_id NVARCHAR(100) NULL,
       decision VARCHAR(12) NOT NULL,
       note NVARCHAR(500) NULL,
       event_at DATETIME2 NULL,
       decided_by_email NVARCHAR(255) NOT NULL,
       decided_by_name NVARCHAR(255) NULL,
       created_at DATETIME2 NOT NULL DEFAULT GETDATE()
     )`,
  `IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_fc_early_start_decisions_visit'
               AND object_id = OBJECT_ID('fc_early_start_decisions'))
     DROP INDEX IX_fc_early_start_decisions_visit ON fc_early_start_decisions`,
  `IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('fc_early_start_decisions')
               AND name = 'mobile_user_id' AND is_nullable = 0)
     ALTER TABLE fc_early_start_decisions ALTER COLUMN mobile_user_id NVARCHAR(100) NULL`,
  `IF COL_LENGTH('fc_early_start_decisions', 'event_at') IS NULL
     ALTER TABLE fc_early_start_decisions ADD event_at DATETIME2 NULL`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_fc_early_start_decisions_job'
                   AND object_id = OBJECT_ID('fc_early_start_decisions'))
     CREATE INDEX IX_fc_early_start_decisions_job ON fc_early_start_decisions (job_id, id)`,
  `IF COL_LENGTH('fc_detailing_jobs', 'early_job') IS NULL
     ALTER TABLE fc_detailing_jobs ADD early_job BIT NULL`,
  `IF COL_LENGTH('fc_detailing_jobs', 'early_job_source') IS NULL
     ALTER TABLE fc_detailing_jobs ADD early_job_source VARCHAR(10) NULL`,
];

let schemaReady = false;
let warned = false;

/** Test hook. */
export function resetEarlyJobSchemaCache(): void {
  schemaReady = false;
  warned = false;
}

/**
 * True once the migration has run. The app never runs this DDL itself (the
 * web login may not hold ALTER on fc_detailing_jobs); every Early Job path is
 * a no-op until it is true.
 */
export async function hasEarlyJobSchema(executor: ClaimExecutor): Promise<boolean> {
  if (schemaReady) return true;
  const r = await executor.request().query<{ ready: number }>(`
    SELECT CASE
      WHEN COL_LENGTH('fc_detailing_jobs', 'early_job') IS NOT NULL
       AND COL_LENGTH('fc_detailing_jobs', 'early_job_source') IS NOT NULL
       AND COL_LENGTH('fc_early_start_decisions', 'event_at') IS NOT NULL
      THEN 1 ELSE 0 END AS ready`);
  schemaReady = Number(r.recordset[0]?.ready ?? 0) === 1;
  if (!schemaReady && !warned) {
    warned = true;
    console.error('[early-job] columns missing — run npx tsx scripts/add-early-start-decisions.ts');
  }
  return schemaReady;
}

export interface EarlyJobLogRow {
  decision: EarlyJobLog;
  /** CCR the row is about (Depart, cap); null on office tag rows. */
  mobileUserId: string | null;
  note: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  /** Depart / Start instant the row judged (ISO). */
  eventAt: string | null;
}

export interface EarlyJobRow {
  jobId: string;
  jobRef: string | null;
  vehicleNumber: string | null;
  company: string | null;
  jobTime: string | null;
  /** yyyy-MM-dd ('' when the job has no date). */
  jobDate: string;
  timeSlot: string | null;
  status: string | null;
  pairsRaw: string | null;
  earlyJob: boolean | null;
  source: EarlyJobSource | null;
  latest: EarlyJobLogRow | null;
}

/** Constants only — never user input. */
const LOG_LIST = EARLY_JOB_LOGS.map((d) => `'${d}'`).join(', ');

const EARLY_JOB_SELECT = `
  SELECT j.id AS job_id, j.detail_id, j.vehicle_number, j.company, j.job_time,
    CONVERT(varchar(10), j.job_date, 23) AS job_date, j.time_slot, j.status, j.workshop_scopes,
    j.early_job, j.early_job_source,
    lg.decision, lg.mobile_user_id, lg.note, lg.decided_by_name, lg.created_at AS decided_at, lg.event_at`;

/** Latest Early Job row of `j` (alias lg). */
export const EARLY_JOB_LATEST_APPLY = `
  OUTER APPLY (
    SELECT TOP 1 d.decision, d.mobile_user_id, d.note, d.decided_by_name, d.created_at, d.event_at
    FROM fc_early_start_decisions d
    WHERE d.job_id = j.id AND d.decision IN (${LOG_LIST})
    ORDER BY d.id DESC
  ) lg`;

/** SELECT … FROM fc_detailing_jobs j [hint] OUTER APPLY lg — callers append WHERE. */
export type EarlyJobTableHint = '' | ' WITH (UPDLOCK, HOLDLOCK)';

export const earlyJobFrom = (hint: EarlyJobTableHint = ''): string =>
  `${EARLY_JOB_SELECT} FROM fc_detailing_jobs j${hint} ${EARLY_JOB_LATEST_APPLY}`;

const str = (v: unknown): string | null => (v == null || v === '' ? null : String(v));
const iso = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : str(v));
const bit = (v: unknown): boolean | null => (v == null ? null : v === true || Number(v) === 1);

function toLogRow(r: Record<string, unknown>): EarlyJobLogRow | null {
  if (!isEarlyJobLog(r.decision)) return null;
  return {
    decision: r.decision,
    mobileUserId: str(r.mobile_user_id),
    note: str(r.note),
    decidedBy: str(r.decided_by_name),
    decidedAt: iso(r.decided_at),
    eventAt: iso(r.event_at),
  };
}

export function toEarlyJobRow(r: Record<string, unknown>): EarlyJobRow {
  const source = r.early_job_source === 'AUTO' || r.early_job_source === 'TRAFFIC' ? r.early_job_source : null;
  return {
    jobId: String(r.job_id),
    jobRef: str(r.detail_id),
    vehicleNumber: str(r.vehicle_number),
    company: str(r.company),
    jobTime: str(r.job_time),
    jobDate: str(r.job_date) ?? '',
    timeSlot: str(r.time_slot),
    status: str(r.status),
    pairsRaw: str(r.workshop_scopes),
    earlyJob: bit(r.early_job),
    source,
    latest: toLogRow(r),
  };
}

export async function readEarlyJob(
  executor: ClaimExecutor,
  jobId: string,
  opts: { lock?: boolean } = {},
): Promise<EarlyJobRow | null> {
  const hint: EarlyJobTableHint = opts.lock ? ' WITH (UPDLOCK, HOLDLOCK)' : '';
  const r = await executor.request()
    .input('job_id', sql.NVarChar(100), jobId)
    .query(`${earlyJobFrom(hint)} WHERE j.id = @job_id`);
  const row = r.recordset[0] as Record<string, unknown> | undefined;
  return row ? toEarlyJobRow(row) : null;
}

/** Up to 200 jobs in one round trip (mobile feed). */
export async function readEarlyJobs(executor: ClaimExecutor, jobIds: readonly string[]): Promise<EarlyJobRow[]> {
  if (jobIds.length === 0) return [];
  const req = executor.request();
  const params = jobIds.slice(0, 200).map((id, i) => {
    req.input(`j${i}`, sql.NVarChar(100), id);
    return `@j${i}`;
  });
  const r = await req.query(`${earlyJobFrom()} WHERE j.id IN (${params.join(', ')})`);
  return (r.recordset as Record<string, unknown>[]).map(toEarlyJobRow);
}

export interface EarlyJobLogInsert {
  jobId: string;
  visitSeq: number | null;
  mobileUserId: string | null;
  reportId: string | null;
  decision: EarlyJobLog;
  note: string | null;
  eventAt: Date | null;
  email: string;
  name: string | null;
}

type LogRequest = ReturnType<ClaimExecutor['request']>;

function bindLogRow(req: LogRequest, row: EarlyJobLogInsert): LogRequest {
  return req
    .input('job_id', sql.NVarChar(100), row.jobId)
    .input('visit_seq', sql.Int, row.visitSeq)
    .input('mobile_user_id', sql.NVarChar(100), row.mobileUserId)
    .input('report_id', sql.NVarChar(100), row.reportId)
    .input('decision', sql.VarChar(12), row.decision)
    .input('note', sql.NVarChar(500), row.note)
    .input('event_at', sql.DateTime2, row.eventAt)
    .input('email', sql.NVarChar(255), row.email)
    .input('name', sql.NVarChar(255), row.name);
}

export async function insertEarlyJobLog(executor: ClaimExecutor, row: EarlyJobLogInsert): Promise<void> {
  await bindLogRow(executor.request(), row).query(`
      INSERT INTO fc_early_start_decisions
        (job_id, visit_seq, mobile_user_id, report_id, decision, note, event_at, decided_by_email, decided_by_name)
      VALUES (@job_id, @visit_seq, @mobile_user_id, @report_id, @decision, @note, @event_at, @email, @name)
    `);
}

/**
 * Insert a log row only while the job is still SCHEDULED (latest Early Job
 * decision is TAGGED, or none) - one statement, so concurrent callers cannot
 * both write. Returns whether a row was inserted.
 */
export async function insertLateIfScheduled(executor: ClaimExecutor, row: EarlyJobLogInsert): Promise<boolean> {
  const r = await bindLogRow(executor.request(), row).query<{ n: number }>(`
      INSERT INTO fc_early_start_decisions
        (job_id, visit_seq, mobile_user_id, report_id, decision, note, event_at, decided_by_email, decided_by_name)
      SELECT @job_id, @visit_seq, @mobile_user_id, @report_id, @decision, @note, @event_at, @email, @name
      WHERE ISNULL((
        SELECT TOP 1 d.decision FROM fc_early_start_decisions d WITH (UPDLOCK, HOLDLOCK)
        WHERE d.job_id = @job_id AND d.decision IN (${LOG_LIST})
        ORDER BY d.id DESC
      ), 'TAGGED') = 'TAGGED';
      SELECT @@ROWCOUNT AS n;
    `);
  return Number(r.recordset[0]?.n ?? 0) > 0;
}

export async function setEarlyJobTag(
  executor: ClaimExecutor,
  jobId: string,
  tagged: boolean,
  source: EarlyJobSource,
): Promise<void> {
  await executor.request()
    .input('job_id', sql.NVarChar(100), jobId)
    .input('tagged', sql.Bit, tagged)
    .input('source', sql.VarChar(10), source)
    .query('UPDATE fc_detailing_jobs SET early_job = @tagged, early_job_source = @source WHERE id = @job_id');
}

export async function writePairs(
  executor: ClaimExecutor,
  jobId: string,
  pairs: readonly WorkshopScopePair[],
): Promise<void> {
  await executor.request()
    .input('job_id', sql.NVarChar(100), jobId)
    .input('scopes', sql.NVarChar(sql.MAX), JSON.stringify(pairs))
    .query('UPDATE fc_detailing_jobs SET workshop_scopes = @scopes, updated_at = GETDATE() WHERE id = @job_id');
}

/** Another Early Job paying this CCR on `day` (R4), if any. */
export async function payingJobForCcrDay(
  executor: ClaimExecutor,
  args: { mobileUserId: string; day: string; excludeJobId: string },
): Promise<{ jobId: string; vehicleNumber: string | null } | null> {
  const r = await executor.request()
    .input('mu', sql.NVarChar(100), args.mobileUserId)
    .input('day', sql.Date, args.day)
    .input('job_id', sql.NVarChar(100), args.excludeJobId)
    .query<{ id: string; vehicle_number: string | null }>(`
      SELECT TOP 1 j.id, j.vehicle_number
      FROM fc_detailing_jobs j ${EARLY_JOB_LATEST_APPLY}
      WHERE j.early_job = 1 AND j.job_date = @day AND j.id <> @job_id
        AND lg.decision IN ('ON_TIME', 'RESTORED') AND lg.mobile_user_id = @mu
    `);
  const hit = r.recordset[0];
  return hit ? { jobId: hit.id, vehicleNumber: hit.vehicle_number } : null;
}

/** Mobile user id behind a pair's ccrEmail (cap identity for a re-tag). */
export async function mobileUserIdByEmail(executor: ClaimExecutor, email: string): Promise<string | null> {
  const r = await executor.request()
    .input('email', sql.NVarChar(255), email.trim().toLowerCase())
    .query<{ id: string }>('SELECT TOP 1 id FROM mobile_users WHERE LOWER(email) = @email');
  return r.recordset[0]?.id ?? null;
}
