/**
 * Access Control v2 migration: make room for the three new GBCR roles
 * (`manager`, `asset`, `admin_team`) on users.role.
 *
 * There is nothing to ADD — role validation moved to the app layer in v6
 * (src/server/customRoles.ts getValidRoleKeys = BUILT_IN_ROLES ∪
 * fc_custom_roles), so the correct end state is *no* CHECK constraint on
 * users.role. This script only guarantees that end state: any surviving
 * CK_users_role_v5 / v4 (installations that never ran the v6 drop) is removed,
 * otherwise assigning `manager` / `asset` / `admin_team` as a PRIMARY role
 * fails with a CHECK constraint violation.
 *
 * Idempotent — safe to re-run; reports exactly what it changed.
 *
 * Run (after sign-off): npx tsx scripts/migrate-add-roles-v7.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

/** Roles introduced by Access Control v2 — validated app-level, listed here
 *  for the operator running the migration. */
const NEW_ROLES = ['manager', 'asset', 'admin_team'];

/** Every constraint name that has ever gated users.role. */
const LEGACY_CONSTRAINTS = ['CK_users_role_v5', 'CK_users_role_v4'];

async function main() {
  const pool = await getPool();
  let dropped = 0;

  for (const name of LEGACY_CONSTRAINTS) {
    const found = await pool
      .request()
      .input('name', name)
      .query(`SELECT 1 FROM sys.check_constraints WHERE name = @name`);
    if (found.recordset.length > 0) {
      // Identifier comes from the constant list above, never from input.
      await pool.request().query(`ALTER TABLE users DROP CONSTRAINT ${name}`);
      console.log(`✓ dropped ${name}`);
      dropped++;
    } else {
      console.log(`• ${name} not found — skip`);
    }
  }

  // Belt and braces: report anything else still constraining users.role, since
  // an unknown constraint would block the new roles just as effectively.
  const remaining = await pool.request().query(`
    SELECT cc.name
    FROM sys.check_constraints cc
    JOIN sys.tables t ON t.object_id = cc.parent_object_id
    WHERE t.name = 'users' AND cc.definition LIKE '%[role]%'
  `);
  if (remaining.recordset.length > 0) {
    const names = remaining.recordset.map((r: Record<string, unknown>) => String(r.name));
    console.log(`\n! users.role still has CHECK constraint(s): ${names.join(', ')}`);
    console.log('  Review these manually — they may reject the new roles.');
  }

  console.log(
    `\ndone — ${dropped} constraint(s) dropped. New roles (${NEW_ROLES.join(', ')}) ` +
    'are validated app-level via getValidRoleKeys(); no constraint is re-added.',
  );
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
