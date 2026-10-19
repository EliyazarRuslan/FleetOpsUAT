/**
 * Seed: grant admin_team the Settings action that manages vendor portal users
 * (create / reset password / deactivate / activate) via
 * /api/settings/vendors/:id/users. The action is sensitive, so under Access
 * Control v2 it is deny-by-default; super_admin bypasses and needs no row.
 *
 * Idempotent — MERGE upserts each (role, module, field) row.
 * Dry run by default (prints the rows, touches nothing); pass --apply to write.
 *
 * Run: npx tsx scripts/seed-vendor-portal-permissions.ts [--apply]
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool, sql } from '../src/lib/db';
import { actionFieldName } from '../src/lib/accessCatalog/types';

const GRANTS: { role: string; module: string; field: string }[] = [
  { role: 'admin_team', module: 'settings', field: actionFieldName('vendors:manage-users') },
];

const APPLY = process.argv.includes('--apply');

async function main() {
  if (!APPLY) {
    for (const g of GRANTS) console.log(`[dry-run] would upsert ${g.role}::${g.module}::${g.field} (can_edit = 1)`);
    console.log('Dry run only — re-run with --apply to write.');
    process.exit(0);
  }

  const pool = await getPool();

  for (const g of GRANTS) {
    const result = await pool.request()
      .input('role', sql.VarChar(30), g.role)
      .input('module', sql.VarChar(50), g.module)
      .input('field', sql.VarChar(100), g.field)
      .query(`
        MERGE fc_field_permissions AS t
        USING (SELECT @role AS role, @module AS module, @field AS field_name) AS s
        ON t.role = s.role AND t.module = s.module AND t.field_name = s.field_name
        WHEN MATCHED THEN UPDATE SET can_edit = 1
        WHEN NOT MATCHED THEN INSERT (role, module, field_name, can_edit) VALUES (@role, @module, @field, 1);
      `);
    console.log(`upserted ${g.role}::${g.module}::${g.field} (${result.rowsAffected[0]} row)`);
  }

  console.log('Done. Permission cache refreshes within 60s; restart not required.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
