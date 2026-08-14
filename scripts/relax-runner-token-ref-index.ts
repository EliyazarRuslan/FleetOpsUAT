/**
 * Replace uq_runner_tokens_job_ref (UNIQUE on fc_runner_tokens.job_ref) with a
 * plain lookup index.
 *
 * Why: the unique index dates from when every runner link minted a fresh job
 * ref. Since the reuse-existing-ref change, every re-send of a job's link
 * inserts a new token carrying the job's ONE ref (its detail_id), so the
 * second send of any job now dies with "Cannot insert duplicate key row …
 * uq_runner_tokens_job_ref" and the CCE sees "Failed to create link".
 *
 * Cross-job ref integrity is enforced at mint time (SQL SEQUENCEs in
 * src/server/detailing/jobRef.ts; reuse only ever copies the job's own
 * detail_id), so the database-level uniqueness is not just unnecessary — it
 * contradicts the design.
 *
 * Idempotent — safe to re-run. Run with:
 *   npx tsx scripts/relax-runner-token-ref-index.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool } from '../src/lib/db';

async function main(): Promise<void> {
  const pool = await getPool();

  await pool.request().query(`
    IF EXISTS (
      SELECT 1 FROM sys.indexes
      WHERE name = 'uq_runner_tokens_job_ref' AND object_id = OBJECT_ID('fc_runner_tokens')
    )
      DROP INDEX uq_runner_tokens_job_ref ON fc_runner_tokens;
  `);
  console.log('uq_runner_tokens_job_ref: dropped (or already absent)');

  await pool.request().query(`
    IF NOT EXISTS (
      SELECT 1 FROM sys.indexes
      WHERE name = 'ix_runner_tokens_job_ref' AND object_id = OBJECT_ID('fc_runner_tokens')
    )
      CREATE INDEX ix_runner_tokens_job_ref ON fc_runner_tokens(job_ref) WHERE job_ref IS NOT NULL;
  `);
  console.log('ix_runner_tokens_job_ref: created (or already present)');

  process.exit(0);
}

main().catch((err) => {
  console.error('[relax-runner-token-ref-index] failed:', err);
  process.exit(1);
});
