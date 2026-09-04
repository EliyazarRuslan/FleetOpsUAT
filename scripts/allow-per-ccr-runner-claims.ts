/**
 * Multi-CCR jobs need one claim row per runner. The old uq_rs_job unique on
 * job_id alone meant the second CCR (e.g. Hussin returning to HQ) was dropped.
 *
 *   1. Drop uq_rs_job
 *   2. Unique (job_id, mobile_user_id) for mobile/AUTO claims
 *   3. Backfill AUTO claims from detailing_reports that have no matching row
 *
 * Run: node node_modules/tsx/dist/cli.mjs scripts/allow-per-ccr-runner-claims.ts
 */
import 'dotenv/config';
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  const unique = await pool.request().query<{ name: string }>(`
    SELECT name FROM sys.indexes
    WHERE object_id = OBJECT_ID('fc_runner_submissions') AND name = 'uq_rs_job'
  `);
  if (unique.recordset[0]) {
    await pool.request().query('ALTER TABLE fc_runner_submissions DROP CONSTRAINT uq_rs_job');
    console.log('dropped uq_rs_job');
  } else {
    console.log('uq_rs_job already gone');
  }

  const filtered = await pool.request().query<{ name: string }>(`
    SELECT name FROM sys.indexes
    WHERE object_id = OBJECT_ID('fc_runner_submissions') AND name = 'ux_rs_job_user'
  `);
  if (!filtered.recordset[0]) {
    await pool.request().query(`
      CREATE UNIQUE INDEX ux_rs_job_user
      ON fc_runner_submissions (job_id, mobile_user_id)
      WHERE mobile_user_id IS NOT NULL
    `);
    console.log('created ux_rs_job_user');
  } else {
    console.log('ux_rs_job_user already exists');
  }

  const inserted = await pool.request().query(`
    INSERT INTO fc_runner_submissions (
      token, job_id, num_details, trip_allowance_total,
      ccr_email, mobile_user_id, source,
      veh_expense_declared, rpl_expense_declared, approval_status
    )
    SELECT
      NULL,
      dr.detailing_job_id,
      COALESCE(dr.number_of_detail, 1),
      COALESCE(dr.total_trip_allowance, 0),
      mu.email,
      dr.mobile_user_id,
      'AUTO',
      0, 0, 'PENDING'
    FROM detailing_reports dr
    INNER JOIN mobile_users mu ON mu.id = dr.mobile_user_id
    WHERE dr.auto_claimed = 1
      AND dr.detailing_job_id IS NOT NULL
      AND dr.mobile_user_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM fc_runner_submissions s
        WHERE s.job_id = dr.detailing_job_id
          AND s.mobile_user_id = dr.mobile_user_id
      )
  `);
  const n = inserted.rowsAffected.reduce((a, b) => a + b, 0);
  console.log(`backfilled ${n} claim row(s)`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .then(() => process.exit(0));
