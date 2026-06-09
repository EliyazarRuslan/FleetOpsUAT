/**
 * One-off migration: add first_name, last_name, pin_hash to the users table.
 * Idempotent — guards each column with INFORMATION_SCHEMA.
 *
 * Run: npx tsx scripts/migrate-user-columns.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function addColumn(pool: Awaited<ReturnType<typeof getPool>>, name: string, ddlType: string) {
  const exists = await pool
    .request()
    .query(
      `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'users' AND COLUMN_NAME = '${name}'`,
    );
  if (exists.recordset.length > 0) {
    console.log(`• users.${name} already exists — skip`);
    return;
  }
  await pool.request().query(`ALTER TABLE users ADD ${name} ${ddlType} NULL`);
  console.log(`✓ added users.${name} ${ddlType}`);
}

async function main() {
  const pool = await getPool();
  await addColumn(pool, 'first_name', 'NVARCHAR(100)');
  await addColumn(pool, 'last_name', 'NVARCHAR(100)');
  await addColumn(pool, 'pin_hash', 'VARCHAR(100)');
  console.log('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
