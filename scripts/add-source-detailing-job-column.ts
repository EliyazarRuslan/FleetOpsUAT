/**
 * Adds source_detailing_job_id to breakdown_cases — links an accident case
 * replicated from a FAILED detailing workshop visit back to its
 * fc_detailing_jobs row (Recoveries shows the source job read-only with an
 * editable Workshop & Job Scope).
 *
 * Idempotent — safe to re-run.
 *
 *   npx tsx scripts/add-source-detailing-job-column.ts
 */
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (
      SELECT 1 FROM sys.columns
      WHERE object_id = OBJECT_ID('breakdown_cases') AND name = 'source_detailing_job_id'
    )
    BEGIN
      ALTER TABLE breakdown_cases ADD source_detailing_job_id NVARCHAR(100) NULL;
      PRINT 'breakdown_cases.source_detailing_job_id added';
    END
    ELSE
      PRINT 'breakdown_cases.source_detailing_job_id already exists';
  `);
  console.log('[migrate] breakdown_cases.source_detailing_job_id ensured');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[migrate] failed:', err);
    process.exit(1);
  });
