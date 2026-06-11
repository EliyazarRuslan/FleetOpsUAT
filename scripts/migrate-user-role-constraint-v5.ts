/**
 * One-off migration: replace CK_users_role_v4 with CK_users_role_v5 so the
 * `role` CHECK constraint matches the app's ROLES list (adds ccr, srt,
 * sales_exec). Idempotent.
 *
 * Run: npx tsx scripts/migrate-user-role-constraint-v5.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

const ROLES = [
  'super_admin', 'branch_manager', 'customer_service', 'rental_officer',
  'inspector', 'driver', 'finance', 'recovery_team', 'traffic_controller',
  'workshop_staff', 'wash_vendor', 'cce', 'ccr', 'srt', 'sales_exec',
];

async function main() {
  const pool = await getPool();

  const v5 = await pool
    .request()
    .query(`SELECT 1 FROM sys.check_constraints WHERE name = 'CK_users_role_v5'`);
  if (v5.recordset.length > 0) {
    console.log('• CK_users_role_v5 already exists — skip');
    process.exit(0);
  }

  const v4 = await pool
    .request()
    .query(`SELECT 1 FROM sys.check_constraints WHERE name = 'CK_users_role_v4'`);
  if (v4.recordset.length > 0) {
    await pool.request().query(`ALTER TABLE users DROP CONSTRAINT CK_users_role_v4`);
    console.log('✓ dropped CK_users_role_v4');
  } else {
    console.log('• CK_users_role_v4 not found — skip drop');
  }

  const list = ROLES.map((r) => `'${r}'`).join(', ');
  await pool.request().query(
    `ALTER TABLE users ADD CONSTRAINT CK_users_role_v5 CHECK (role IN (${list}))`,
  );
  console.log(`✓ added CK_users_role_v5 (${ROLES.length} roles)`);
  console.log('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
