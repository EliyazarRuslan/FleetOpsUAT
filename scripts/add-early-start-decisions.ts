/**
 * Idempotent migration for Early Job $25 (spec 2026-10-14):
 *  1. fc_detailing_jobs.early_job (BIT NULL) + early_job_source (VARCHAR(10));
 *     fc_early_start_decisions created or upgraded (nullable mobile_user_id,
 *     event_at, index on job_id). Backfills nothing — only jobs saved after
 *     deploy get tagged.
 *  2. Grants the sensitive action detailing::authorize-early-start to
 *     traffic_controller only (super_admin always passes). Removes a
 *     branch_manager grant an earlier version of this script may have written.
 *
 * Run: npx tsx scripts/add-early-start-decisions.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool, sql } from '../src/lib/db';
import { EARLY_JOB_DDL } from '../src/server/claims/earlyJobStore';

const GRANT_ROLES = ['traffic_controller'];
const REVOKE_ROLES = ['branch_manager'];
const FIELD = '__action__:authorize-early-start';

async function main() {
  const pool = await getPool();
  for (const statement of EARLY_JOB_DDL) await pool.request().query(statement);
  console.log('[migrate] Early Job columns + fc_early_start_decisions ensured');

  for (const role of GRANT_ROLES) {
    await pool.request()
      .input('role', sql.VarChar(30), role)
      .input('module', sql.VarChar(50), 'detailing')
      .input('field', sql.VarChar(100), FIELD)
      .query(`
        MERGE fc_field_permissions AS t
        USING (SELECT @role AS role, @module AS module, @field AS field_name) AS s
        ON t.role = s.role AND t.module = s.module AND t.field_name = s.field_name
        WHEN MATCHED THEN UPDATE SET can_edit = 1
        WHEN NOT MATCHED THEN INSERT (role, module, field_name, can_edit) VALUES (@role, @module, @field, 1);
      `);
    console.log(`[migrate] granted ${role}::detailing::${FIELD}`);
  }
  for (const role of REVOKE_ROLES) {
    await pool.request()
      .input('role', sql.VarChar(30), role)
      .input('field', sql.VarChar(100), FIELD)
      .query("DELETE FROM fc_field_permissions WHERE role = @role AND module = 'detailing' AND field_name = @field");
    console.log(`[migrate] ensured ${role} has no ${FIELD}`);
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error('[migrate] failed:', e); process.exit(1); });
