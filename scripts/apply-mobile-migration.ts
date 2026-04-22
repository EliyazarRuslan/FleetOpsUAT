/**
 * One-shot: apply the mobile-tables migration SQL directly against the local
 * MSSQL DB using the connection info from .env.local.
 *
 * Idempotent — the SQL inside uses IF OBJECT_ID(...) IS NULL guards.
 *
 * Usage: npx tsx scripts/apply-mobile-migration.ts
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import sql from 'mssql';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

async function main() {
  const migrationPath = join(
    __dirname,
    '..',
    'prisma',
    'migrations',
    '202604210930_add_mobile_tables',
    'migration.sql',
  );
  const ddl = readFileSync(migrationPath, 'utf8');

  const pool = await new sql.ConnectionPool({
    server: process.env.DB_SERVER || 'GBITR01V.goldbell.com.sg',
    port: parseInt(process.env.DB_PORT || '1433'),
    database: process.env.DB_NAME || 'GBCR_Platform',
    user: process.env.DB_USER || 'WriteUser',
    password: process.env.DB_PASSWORD || '',
    options: { encrypt: false, trustServerCertificate: true },
    requestTimeout: 60000,
    connectionTimeout: 30000,
  }).connect();

  console.log('🔧 Applying mobile tables migration\n');
  console.log(`   DB:     ${process.env.DB_NAME}`);
  console.log(`   User:   ${process.env.DB_USER}`);
  console.log(`   Source: ${migrationPath}\n`);

  // Split on GO (SQL Server batch separator) or semicolon — but our DDL uses
  // idempotent IF guards per block. Execute whole file via `.batch()` which
  // accepts multi-statement scripts.
  try {
    await pool.request().batch(ddl);
    console.log('✅ Migration applied');
  } catch (err) {
    console.error('❌ Migration failed:', err);
    process.exit(1);
  }

  // Verify tables exist
  const check = await pool.request().query(`
    SELECT TABLE_NAME
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_NAME IN ('mobile_users', 'mobile_devices', 'breakdown_reports', 'breakdown_report_photos')
    ORDER BY TABLE_NAME
  `);
  console.log('\nVerified tables present:');
  for (const r of check.recordset) console.log(`   ✓ ${r.TABLE_NAME}`);
  if (check.recordset.length !== 4) {
    console.error(`❌ Expected 4 tables, found ${check.recordset.length}`);
    process.exit(1);
  }

  await pool.close();
  console.log('\n✅ Done');
}

main().catch((e) => { console.error(e); process.exit(1); });
