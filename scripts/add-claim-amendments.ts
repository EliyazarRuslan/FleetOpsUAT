/**
 * Idempotent migration for claim amendments (spec 2026-10-06):
 *   detailing_reports        + visit_seq, supersedes_report_id, superseded_at,
 *                              change_reason, amended_by, amended_via
 *                            + filtered index on the effective rows
 *                            + FK_dr_supersedes (supersedes_report_id → id)
 *   fc_runner_submissions    + derived_from_report_ids, projected_at, amendment_count
 *   fc_runner_submission_deltas (new) — PENDING top-ups on APPROVED claims
 *
 * --backfill fills visit_seq for existing rows: the n-th report a CCR filed on
 * a job (by submitted_at) gets the n-th of that CCR's workshop pairs; rows
 * with no pairs get a running number. Safe to re-run: only NULLs are touched.
 *
 * Run: npx tsx scripts/add-claim-amendments.ts [--backfill]
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  await pool.request().query(`
    IF COL_LENGTH('detailing_reports', 'visit_seq') IS NULL
      ALTER TABLE detailing_reports ADD visit_seq INT NULL;
    IF COL_LENGTH('detailing_reports', 'supersedes_report_id') IS NULL
      ALTER TABLE detailing_reports ADD supersedes_report_id NVARCHAR(100) NULL;
    IF COL_LENGTH('detailing_reports', 'superseded_at') IS NULL
      ALTER TABLE detailing_reports ADD superseded_at DATETIME NULL;
    IF COL_LENGTH('detailing_reports', 'change_reason') IS NULL
      ALTER TABLE detailing_reports ADD change_reason NVARCHAR(500) NULL;
    IF COL_LENGTH('detailing_reports', 'amended_by') IS NULL
      ALTER TABLE detailing_reports ADD amended_by NVARCHAR(255) NULL;
    IF COL_LENGTH('detailing_reports', 'amended_via') IS NULL
      ALTER TABLE detailing_reports ADD amended_via VARCHAR(10) NULL;
  `);
  console.log('[migrate] detailing_reports amendment columns ensured');

  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_dr_effective' AND object_id = OBJECT_ID('detailing_reports'))
      CREATE INDEX ix_dr_effective ON detailing_reports (mobile_user_id, detail_date)
        WHERE superseded_at IS NULL;
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_dr_supersedes' AND object_id = OBJECT_ID('detailing_reports'))
      CREATE INDEX ix_dr_supersedes ON detailing_reports (supersedes_report_id)
        WHERE supersedes_report_id IS NOT NULL;
  `);
  console.log('[migrate] detailing_reports indexes ensured');

  // The chain must point at a real row: a dangling supersedes_report_id would
  // orphan the amendment history the day receipt walks.
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_dr_supersedes')
      ALTER TABLE detailing_reports ADD CONSTRAINT FK_dr_supersedes
        FOREIGN KEY (supersedes_report_id) REFERENCES detailing_reports(id);
  `);
  console.log('[migrate] FK_dr_supersedes ensured');

  await pool.request().query(`
    IF COL_LENGTH('fc_runner_submissions', 'derived_from_report_ids') IS NULL
      ALTER TABLE fc_runner_submissions ADD derived_from_report_ids NVARCHAR(400) NULL;
    IF COL_LENGTH('fc_runner_submissions', 'projected_at') IS NULL
      ALTER TABLE fc_runner_submissions ADD projected_at DATETIME NULL;
    IF COL_LENGTH('fc_runner_submissions', 'amendment_count') IS NULL
      ALTER TABLE fc_runner_submissions ADD amendment_count INT NOT NULL CONSTRAINT DF_rs_amendment_count DEFAULT 0;
  `);
  console.log('[migrate] fc_runner_submissions projection columns ensured');

  await pool.request().query(`
    IF OBJECT_ID('fc_runner_submission_deltas', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_runner_submission_deltas (
        id INT IDENTITY(1,1) PRIMARY KEY,
        submission_id INT NOT NULL,
        report_id NVARCHAR(100) NOT NULL,
        details_delta INT NOT NULL,
        amount_delta DECIMAL(12,2) NOT NULL,
        reason NVARCHAR(500) NOT NULL,
        approval_status VARCHAR(10) NOT NULL CONSTRAINT DF_rsd_status DEFAULT 'PENDING',
        approved_by INT NULL,
        approved_at DATETIME NULL,
        rejection_reason NVARCHAR(500) NULL,
        created_at DATETIME NOT NULL CONSTRAINT DF_rsd_created DEFAULT GETDATE(),
        CONSTRAINT FK_rsd_submission FOREIGN KEY (submission_id) REFERENCES fc_runner_submissions(id),
        CONSTRAINT CK_rsd_status CHECK (approval_status IN ('PENDING','APPROVED','REJECTED'))
      );
      CREATE INDEX ix_rsd_submission ON fc_runner_submission_deltas (submission_id, approval_status);
      CREATE INDEX ix_rsd_report ON fc_runner_submission_deltas (report_id);
      PRINT 'fc_runner_submission_deltas created';
    END
  `);
  console.log('[migrate] fc_runner_submission_deltas ensured');

  if (process.argv.includes('--backfill')) {
    // n-th report by this CCR on this job (submitted_at order) → n-th pair seq
    // of this CCR on the job (workshop_scopes JSON, persisted seq).
    const r = await pool.request().query(`
      ;WITH ranked AS (
        SELECT dr.id, dr.detailing_job_id, dr.mobile_user_id,
               ROW_NUMBER() OVER (PARTITION BY dr.detailing_job_id, dr.mobile_user_id ORDER BY dr.submitted_at, dr.id) AS n
        FROM detailing_reports dr
        WHERE dr.visit_seq IS NULL AND dr.detailing_job_id IS NOT NULL
      ),
      pairs AS (
        SELECT j.id AS job_id,
               LOWER(LTRIM(RTRIM(COALESCE(p.ccrEmail, '')))) AS ccr_email,
               p.seq AS seq,
               ROW_NUMBER() OVER (PARTITION BY j.id, LOWER(LTRIM(RTRIM(COALESCE(p.ccrEmail, '')))) ORDER BY p.seq) AS n
        FROM fc_detailing_jobs j
        CROSS APPLY OPENJSON(j.workshop_scopes) WITH (seq INT '$.seq', ccrEmail NVARCHAR(255) '$.ccrEmail') p
        WHERE ISJSON(j.workshop_scopes) = 1 AND p.seq IS NOT NULL
      )
      UPDATE dr SET visit_seq = COALESCE(pr.seq, ranked.n)
      FROM detailing_reports dr
      JOIN ranked ON ranked.id = dr.id
      LEFT JOIN mobile_users mu ON mu.id = dr.mobile_user_id
      LEFT JOIN pairs pr ON pr.job_id = ranked.detailing_job_id
                        AND pr.ccr_email = LOWER(LTRIM(RTRIM(COALESCE(mu.email, ''))))
                        AND pr.n = ranked.n
    `);
    console.log(`[migrate] visit_seq backfilled on ${r.rowsAffected[0]} rows`);
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error('[migrate] failed:', e); process.exit(1); });
