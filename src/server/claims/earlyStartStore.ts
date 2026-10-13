// fc_early_start_decisions — append-only log of Traffic's early-start $25
// decisions. The LATEST row per (job, visit, CCR) is the visit's state; no row
// means PENDING. The money itself lives on the visit's report (amendment
// chain), so this table only answers "who decided what, when, and why".
import { getPool, sql } from '@/lib/db';
import type { ClaimExecutor } from './projectRunnerClaim';
import type { EarlyStartDecision } from '@/lib/claims/earlyStart';

export const EARLY_START_TABLE_DDL = `
  IF OBJECT_ID('fc_early_start_decisions', 'U') IS NULL
  BEGIN
    CREATE TABLE fc_early_start_decisions (
      id INT IDENTITY(1,1) PRIMARY KEY,
      job_id NVARCHAR(100) NOT NULL,
      visit_seq INT NULL,
      mobile_user_id NVARCHAR(100) NOT NULL,
      report_id NVARCHAR(100) NULL,
      decision VARCHAR(12) NOT NULL,
      note NVARCHAR(500) NULL,
      decided_by_email NVARCHAR(255) NOT NULL,
      decided_by_name NVARCHAR(255) NULL,
      created_at DATETIME2 NOT NULL DEFAULT GETDATE()
    );
    CREATE INDEX IX_fc_early_start_decisions_visit
      ON fc_early_start_decisions (job_id, mobile_user_id, visit_seq, id);
  END`;

let ensured = false;

/** Lazily create the table (same pattern as fc_detailing_job_actions). */
export async function ensureEarlyStartTable(): Promise<void> {
  if (ensured) return;
  const pool = await getPool();
  await pool.request().query(EARLY_START_TABLE_DDL);
  ensured = true;
}

export interface DecisionRow {
  jobId: string;
  visitSeq: number | null;
  mobileUserId: string;
  reportId: string | null;
  decision: EarlyStartDecision;
  note: string | null;
  email: string;
  name: string | null;
}

export async function insertDecision(executor: ClaimExecutor, row: DecisionRow): Promise<void> {
  await executor
    .request()
    .input('job_id', sql.NVarChar(100), row.jobId)
    .input('visit_seq', sql.Int, row.visitSeq)
    .input('mobile_user_id', sql.NVarChar(100), row.mobileUserId)
    .input('report_id', sql.NVarChar(100), row.reportId)
    .input('decision', sql.VarChar(12), row.decision)
    .input('note', sql.NVarChar(500), row.note)
    .input('email', sql.NVarChar(255), row.email)
    .input('name', sql.NVarChar(255), row.name)
    .query(`
      INSERT INTO fc_early_start_decisions
        (job_id, visit_seq, mobile_user_id, report_id, decision, note, decided_by_email, decided_by_name)
      VALUES (@job_id, @visit_seq, @mobile_user_id, @report_id, @decision, @note, @email, @name)
    `);
}
