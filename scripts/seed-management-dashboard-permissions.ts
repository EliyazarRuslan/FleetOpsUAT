/**
 * Idempotent seed: Access Control v2 rows for the four Management Dashboard
 * modules (added 2026-09-04, replacing the retired /dashboards page). Under v2
 * a new module is deny-by-default, so without these grants only super_admin
 * (implicit bypass) can see the page.
 *
 *   view    branch_manager, finance   (per module)
 *   export  branch_manager, finance   (per module)
 *
 * Also deletes the four retired `dashboards-*` module rows — their page, API
 * routes and catalog entries are gone, so the rows are dead weight that still
 * show up in the Access Control matrix.
 *
 * Run: npx tsx scripts/seed-management-dashboard-permissions.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool, sql } from '../src/lib/db';
import { MODULE_READ_FIELD, actionFieldName } from '../src/lib/accessCatalog/types';

const MODULES = ['mgmt-dash-jobs', 'mgmt-dash-cce', 'mgmt-dash-incentives', 'mgmt-dash-crew'];
const GRANTS: Array<[field: string, roles: string[]]> = [
  [MODULE_READ_FIELD, ['branch_manager', 'finance']],
  [actionFieldName('export'), ['branch_manager', 'finance']],
];
const RETIRED_MODULES = ['dashboards-management', 'dashboards-traffic', 'dashboards-workshop', 'dashboards-admin'];

async function main() {
  const pool = await getPool();
  let granted = 0;
  for (const moduleName of MODULES) {
    for (const [field, roles] of GRANTS) {
      for (const role of roles) {
        await pool.request()
          .input('role', sql.VarChar(30), role)
          .input('module', sql.VarChar(50), moduleName)
          .input('field', sql.VarChar(100), field)
          .query(`
            MERGE fc_field_permissions AS t
            USING (SELECT @role AS role, @module AS module, @field AS field_name) AS s
              ON t.role = s.role AND t.module = s.module AND t.field_name = s.field_name
            WHEN MATCHED THEN UPDATE SET can_edit = 1
            WHEN NOT MATCHED THEN INSERT (role, module, field_name, can_edit) VALUES (s.role, s.module, s.field_name, 1);`);
        granted++;
      }
    }
  }

  // Retired modules — parameterised IN list built from the constant above.
  const request = pool.request();
  const placeholders = RETIRED_MODULES.map((moduleName, i) => {
    request.input(`old${i}`, sql.VarChar(50), moduleName);
    return `@old${i}`;
  });
  const deleted = await request.query(
    `DELETE FROM fc_field_permissions WHERE module IN (${placeholders.join(', ')})`,
  );

  console.log(`[seed] management dashboard permissions ensured (${granted} rows across ${MODULES.length} modules)`);
  console.log(`[seed] retired dashboards-* rows deleted (${deleted.rowsAffected[0] ?? 0} rows)`);
}
main().then(() => process.exit(0)).catch((e) => { console.error('[seed] failed:', e); process.exit(1); });
