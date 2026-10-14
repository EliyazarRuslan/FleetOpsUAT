// Early Job $25 storage. The tag is fc_detailing_jobs.early_job (+ _source);
// the state is the latest fc_early_start_decisions row whose decision is one
// of EARLY_JOB_LOGS (old AUTHORIZED / DECLINED rows are history only — Q3).
// Spec: docs/superpowers/specs/2026-10-14-early-job-depart-design.md (Data)
import type { ClaimExecutor } from './projectRunnerClaim';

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
