/**
 * One-off migration: add `roles` (CSV) to users for multi-role support.
 * Keeps the existing single `role` column as the primary role. Backfills
 * roles = role for existing rows. Idempotent.
 *
 * Run: npx tsx scripts/migrate-user-roles.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  const exists = await pool
    .request()
    .query(
      `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'users' AND COLUMN_NAME = 'roles'`,
    );
  if (exists.recordset.length === 0) {
    await pool.request().query(`ALTER TABLE users ADD roles NVARCHAR(255) NULL`);
    console.log('✓ added users.roles NVARCHAR(255)');
  } else {
    console.log('• users.roles already exists — skip');
  }

  const updated = await pool
    .request()
    .query(`UPDATE users SET roles = role WHERE (roles IS NULL OR roles = '') AND role IS NOT NULL`);
  console.log(`✓ backfilled roles for ${updated.rowsAffected[0]} rows`);
  console.log('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
