/**
 * Idempotent seed: Access Control v2 rows for the Breakdown Roster module
 * (added 2026-09, after the v2 flip — so the module needs explicit grants or
 * deny-by-default hides it from everyone but super_admin).
 *
 *   view            branch_manager, cce, customer_service, recovery_team, asset, traffic_controller, manager, finance
 *   create          branch_manager, cce
 *   edit/generate   branch_manager, cce
 *   adjust          branch_manager, cce
 *   manage-rates    branch_manager            (super_admin implicit)
 *   export          branch_manager, cce, customer_service, finance, manager
 *
 * Run: npx tsx scripts/seed-breakdown-roster-permissions.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool, sql } from '../src/lib/db';
import { MODULE_CREATE_FIELD, MODULE_READ_FIELD, actionFieldName } from '../src/lib/accessCatalog/types';

const MODULE = 'breakdown-roster';
const GRANTS: Array<[field: string, roles: string[]]> = [
  [MODULE_READ_FIELD, ['branch_manager', 'cce', 'customer_service', 'recovery_team', 'asset', 'traffic_controller', 'manager', 'finance']],
  [MODULE_CREATE_FIELD, ['branch_manager', 'cce']],
  [actionFieldName('edit'), ['branch_manager', 'cce']],
  [actionFieldName('generate'), ['branch_manager', 'cce']],
  [actionFieldName('adjust'), ['branch_manager', 'cce']],
  [actionFieldName('manage-rates'), ['branch_manager']],
  [actionFieldName('export'), ['branch_manager', 'cce', 'customer_service', 'finance', 'manager']],
];

async function main() {
  const pool = await getPool();
  let n = 0;
  for (const [field, roles] of GRANTS) {
    for (const role of roles) {
      await pool.request()
        .input('role', sql.VarChar(30), role).input('module', sql.VarChar(50), MODULE).input('field', sql.VarChar(100), field)
        .query(`
          MERGE fc_field_permissions AS t
          USING (SELECT @role AS role, @module AS module, @field AS field_name) AS s
            ON t.role = s.role AND t.module = s.module AND t.field_name = s.field_name
          WHEN MATCHED THEN UPDATE SET can_edit = 1
          WHEN NOT MATCHED THEN INSERT (role, module, field_name, can_edit) VALUES (s.role, s.module, s.field_name, 1);`);
      n++;
    }
  }
  console.log(`[seed] breakdown-roster permissions ensured (${n} rows)`);
}
main().then(() => process.exit(0)).catch((e) => { console.error('[seed] failed:', e); process.exit(1); });
