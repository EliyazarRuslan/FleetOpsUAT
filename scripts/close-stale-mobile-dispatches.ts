/**
 * Close orphaned mobile dispatches whose job/case is already terminal.
 * Run: npx tsx scripts/close-stale-mobile-dispatches.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env' });
import { getPool, sql } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  const detailing = await pool.request().query(`
    UPDATE d
    SET status = N'COMPLETED',
        updated_at = SYSUTCDATETIME()
    FROM fc_mobile_dispatches d
    INNER JOIN fc_detailing_jobs j ON j.id = d.case_id
    WHERE d.case_type = N'DETAILING'
      AND d.status NOT IN (N'CANCELLED', N'COMPLETED')
      AND j.status IN (N'COMPLETED', N'CANCELLED');
    SELECT @@ROWCOUNT AS closed;
  `);
  console.log('closed_detailing_dispatches', detailing.recordset[0]?.closed ?? detailing.rowsAffected);

  const breakdown = await pool.request().query(`
    UPDATE d
    SET status = N'COMPLETED',
        updated_at = SYSUTCDATETIME()
    FROM fc_mobile_dispatches d
    INNER JOIN breakdown_cases b ON b.id = d.case_id
    WHERE d.case_type IN (N'BREAKDOWN', N'ACCIDENT')
      AND d.status NOT IN (N'CANCELLED', N'COMPLETED')
      AND b.status IN (N'RESOLVED', N'CLOSED', N'CANCELLED');
    SELECT @@ROWCOUNT AS closed;
  `);
  console.log('closed_breakdown_dispatches', breakdown.recordset[0]?.closed ?? breakdown.rowsAffected);

  // Eli's remaining open set after cleanup
  const left = await pool.request()
    .input('uid', sql.NVarChar(100), 'cmp4yuphm0000qyd1372e3ty6')
    .query(`
      SELECT d.case_type, d.case_id, d.status, j.vehicle_number, j.status AS job_status, j.detail_id
      FROM fc_mobile_dispatches d
      LEFT JOIN fc_detailing_jobs j ON j.id = d.case_id AND d.case_type = N'DETAILING'
      WHERE d.mobile_user_id = @uid
        AND d.status NOT IN (N'CANCELLED', N'COMPLETED')
      ORDER BY d.created_at DESC
    `);
  console.log('eli_open_after', left.recordset.length);
  for (const row of left.recordset) console.log(JSON.stringify(row));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
