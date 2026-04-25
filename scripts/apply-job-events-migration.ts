/**
 * Apply fc_job_events migration — append-only event log foundation
 * for Phases 2/3/5/6 of the platform redesign.
 *
 * Idempotent — safe to run multiple times.
 *
 * Usage: npx tsx scripts/apply-job-events-migration.ts
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import sql from 'mssql';
import { readFileSync } from 'fs';
import { join } from 'path';

async function main() {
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

  console.log(`DB: ${process.env.DB_NAME} @ ${process.env.DB_SERVER}`);

  const migrationPath = join(
    __dirname,
    '..',
    'prisma',
    'migrations',
    '202604250900_job_events',
    'migration.sql',
  );
  const migrationSql = readFileSync(migrationPath, 'utf-8');

  try {
    // mssql.batch handles GO separators correctly when fed the whole file.
    await pool.request().batch(migrationSql);
    console.log('  ok: fc_job_events migration applied');
  } catch (err) {
    console.error('Migration failed:', err);
    process.exit(1);
  }

  const tableCheck = await pool.request().query<{ TABLE_NAME: string }>(`
    SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'fc_job_events'
  `);
  console.log(`fc_job_events: ${tableCheck.recordset.length > 0 ? 'exists' : 'MISSING'}`);

  const indexCheck = await pool.request().query<{ name: string }>(`
    SELECT name FROM sys.indexes WHERE object_id = OBJECT_ID('fc_job_events')
      AND name LIKE 'idx_fc_job_events_%'
  `);
  console.log(
    `Indexes (${indexCheck.recordset.length}): ${indexCheck.recordset.map((r) => r.name).join(', ')}`,
  );

  await pool.close();
  console.log('Done');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
