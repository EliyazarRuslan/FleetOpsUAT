/**
 * One-off migration: drop the users.role CHECK constraint (CK_users_role_v5
 * or older v4). Roles are no longer a fixed list — admins create custom roles
 * in Settings → Module Access (fc_custom_roles), and the users API now
 * validates role assignments against built-in + custom roles at the app
 * layer (src/server/customRoles.ts getValidRoleKeys).
 *
 * Until this runs, assigning a CUSTOM role as a user's PRIMARY role
 * (first role in the picker) fails with a CHECK constraint violation;
 * custom roles as secondary roles work fine.
 *
 * Idempotent. Run: npx tsx scripts/migrate-user-role-constraint-v6-drop.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  for (const name of ['CK_users_role_v5', 'CK_users_role_v4']) {
    const found = await pool
      .request()
      .query(`SELECT 1 FROM sys.check_constraints WHERE name = '${name}'`);
    if (found.recordset.length > 0) {
      await pool.request().query(`ALTER TABLE users DROP CONSTRAINT ${name}`);
      console.log(`✓ dropped ${name}`);
    } else {
      console.log(`• ${name} not found — skip`);
    }
  }

  console.log('Done. Role validation is app-level (built-in + fc_custom_roles).');
  process.exit(0);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
