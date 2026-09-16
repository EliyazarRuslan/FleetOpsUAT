/**
 * Idempotent migration: brute-force lockout columns on users.
 *
 *   failed_login_count INT NOT NULL DEFAULT 0 — consecutive bad passwords
 *   locked_until       DATETIME2 NULL         — login refused while GETDATE() < locked_until
 *
 * Both reset on a successful login or an admin unlock
 * (POST /api/settings/users/[id]/unlock). Backoff table: src/lib/login-lockout.ts.
 * Comparisons happen in SQL against GETDATE() (SGT wall time, project convention).
 *
 * Run: npx tsx scripts/add-users-lockout.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env' });
dotenv.config({ path: '.env.local', override: true });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (
      SELECT 1 FROM sys.columns
      WHERE object_id = OBJECT_ID('users') AND name = 'failed_login_count'
    )
    BEGIN
      ALTER TABLE users ADD failed_login_count INT NOT NULL
        CONSTRAINT DF_users_failed_login_count DEFAULT 0;
    END
  `);
  await pool.request().query(`
    IF NOT EXISTS (
      SELECT 1 FROM sys.columns
      WHERE object_id = OBJECT_ID('users') AND name = 'locked_until'
    )
    BEGIN
      ALTER TABLE users ADD locked_until DATETIME2 NULL;
    END
  `);
  console.log('✓ users.failed_login_count + users.locked_until ready.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
