/**
 * Idempotent migration: add last_activity_at to the users table.
 *
 * Powers the Settings → Active Sessions view: a super_admin can see who is
 * currently logged in and actively using the system. The column is stamped
 * (throttled) on every authenticated request in src/lib/auth.ts.
 *
 * Idempotent — guarded with IF NOT EXISTS on sys.columns.
 *
 * Run: npx tsx scripts/add-users-last-activity.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (
      SELECT 1 FROM sys.columns
      WHERE object_id = OBJECT_ID('users') AND name = 'last_activity_at'
    )
    BEGIN
      ALTER TABLE users ADD last_activity_at DATETIME2 NULL;
    END
  `);
  console.log('✓ users.last_activity_at ready.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
