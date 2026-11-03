/**
 * Seed: grant admin_team the Workshop action that manages vendor portal users
 * (create / reset password / deactivate / activate) from Workshop → Vendors via
 * /api/workshop/vendors/:id/users. The action is sensitive, so under Access
 * Control v2 it is deny-by-default; super_admin bypasses and needs no row.
 *
 * Workshop module VIEW is NOT granted here. The script reads whether
 * admin_team can view the Workshop page and prints a warning if not — grant it
 * in Settings → Access Control if needed.
 *
 * Idempotent — MERGE upserts each (role, module, field) row.
 * Dry run by default (reads only, writes nothing); pass --apply to write.
 *
 * Run: npx tsx scripts/seed-vendor-portal-permissions.ts [--apply]
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool, sql } from '../src/lib/db';
import {
  MODULE_READ_FIELD, POLICY_MODULE, POLICY_ROLE, POLICY_V2_FIELD, actionFieldName,
} from '../src/lib/accessCatalog/types';

const ROLE = 'admin_team';
const MODULE = 'workshop';

const GRANTS: { role: string; module: string; field: string }[] = [
  { role: ROLE, module: MODULE, field: actionFieldName('vendors:manage-users') },
];

const APPLY = process.argv.includes('--apply');

type Pool = Awaited<ReturnType<typeof getPool>>;

async function permissionRow(pool: Pool, role: string, module: string, field: string): Promise<boolean | null> {
  const r = await pool.request()
    .input('role', sql.VarChar(30), role)
    .input('module', sql.VarChar(50), module)
    .input('field', sql.VarChar(100), field)
    .query<{ can_edit: boolean | number }>(
      `SELECT can_edit FROM fc_field_permissions WHERE role = @role AND module = @module AND field_name = @field`,
    );
  const row = r.recordset[0];
  return row ? Boolean(row.can_edit) : null;
}

/** Warn (never grant) when admin_team cannot open the Workshop page. */
async function warnIfNoWorkshopView(pool: Pool): Promise<void> {
  const view = await permissionRow(pool, ROLE, MODULE, MODULE_READ_FIELD);
  const v2 = (await permissionRow(pool, POLICY_ROLE, POLICY_MODULE, POLICY_V2_FIELD)) === true;
  if (view === false || (v2 && view !== true)) {
    console.warn(`WARNING: ${ROLE} has no ${MODULE} view (${ROLE}::${MODULE}::${MODULE_READ_FIELD}) — `
      + 'they cannot open the Workshop page. Grant it in Settings → Access Control; this script does not.');
  }
}

async function main() {
  const pool = await getPool();
  await warnIfNoWorkshopView(pool);

  if (!APPLY) {
    for (const g of GRANTS) console.log(`[dry-run] would upsert ${g.role}::${g.module}::${g.field} (can_edit = 1)`);
    console.log('Dry run only — re-run with --apply to write.');
    process.exit(0);
  }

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
