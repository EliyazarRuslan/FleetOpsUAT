/**
 * Normalize all salesperson name columns to UPPER + TRIM in place, then backfill
 * fc_salespersons with the distinct non-empty uppercased values. Idempotent:
 * running again is a no-op once everything is already uppercased and present.
 *
 * Covered columns (discovered via scan-salesperson-cols.ts):
 *   - fc_fleet_listing.salesman
 *   - fc_agreements.salesman
 *   - fc_customers.salesman
 *   - fc_cce_assignments.sales
 *
 * Usage: npx tsx scripts/normalize-salesperson-names.ts
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import sql from 'mssql';

interface Target {
  table: string;
  column: string;
}

const TARGETS: ReadonlyArray<Target> = [
  { table: 'fc_fleet_listing', column: 'salesman' },
  { table: 'fc_agreements', column: 'salesman' },
  { table: 'fc_customers', column: 'salesman' },
  { table: 'fc_cce_assignments', column: 'sales' },
];

async function main(): Promise<void> {
  const pool = await new sql.ConnectionPool({
    server: process.env.DB_SERVER || 'GBITR01V.goldbell.com.sg',
    port: parseInt(process.env.DB_PORT || '1433'),
    database: process.env.DB_NAME || 'GBCR_Platform',
    user: process.env.DB_USER || 'WriteUser',
    password: process.env.DB_PASSWORD || '',
    options: { encrypt: false, trustServerCertificate: true },
    requestTimeout: 120000,
    connectionTimeout: 30000,
  }).connect();

  console.log(`DB: ${process.env.DB_NAME} @ ${process.env.DB_SERVER}`);
  console.log('');

  // Sanity check: fc_salespersons must exist before backfill.
  const masterExists = await pool.request().query(`
    SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'fc_salespersons'
  `);
  if (masterExists.recordset[0].c !== 1) {
    console.error('fc_salespersons does not exist. Run apply-salesperson-master.ts first.');
    process.exit(1);
  }

  // ---- Phase 1: normalize in place ----
  console.log('--- Phase 1: normalize (UPPER + TRIM) ---');
  const normalizeReport: Array<{ table: string; column: string; updated: number }> = [];
  for (const t of TARGETS) {
    // Default MSSQL collation is case-insensitive, so a plain
    //   [col] <> UPPER([col])
    // comparison evaluates to FALSE for e.g. 'ElynnGoh' vs 'ELYNNGOH' and the
    // UPDATE becomes a silent no-op. Force a binary collation on both sides so
    // case AND whitespace differences are detected.
    const r = await pool.request().query(`
      UPDATE [${t.table}]
      SET [${t.column}] = UPPER(LTRIM(RTRIM([${t.column}])))
      WHERE [${t.column}] IS NOT NULL
        AND [${t.column}] <> ''
        AND [${t.column}] COLLATE Latin1_General_BIN2
            <> UPPER(LTRIM(RTRIM([${t.column}]))) COLLATE Latin1_General_BIN2
    `);
    const updated = r.rowsAffected[0] ?? 0;
    normalizeReport.push({ table: t.table, column: t.column, updated });
    console.log(`  ${t.table}.${t.column}: ${updated} row(s) normalized`);
  }
  console.log('');

  // ---- Phase 2: collect distinct names ----
  console.log('--- Phase 2: collect distinct non-empty names ---');
  const unionSql = TARGETS.map(
    (t) =>
      `SELECT DISTINCT UPPER(LTRIM(RTRIM([${t.column}]))) AS name
         FROM [${t.table}]
         WHERE [${t.column}] IS NOT NULL AND LTRIM(RTRIM([${t.column}])) <> ''`,
  ).join('\n    UNION\n    ');

  const distinct = await pool.request().query<{ name: string }>(`
    SELECT name FROM (
      ${unionSql}
    ) u
    ORDER BY name
  `);
  console.log(`  Distinct names across all columns: ${distinct.recordset.length}`);
  console.log('');

  // ---- Phase 3: insert into master if not exists ----
  console.log('--- Phase 3: insert into fc_salespersons ---');
  let inserted = 0;
  let skipped = 0;
  for (const row of distinct.recordset) {
    const name = row.name;
    if (!name || name.length === 0) continue;
    if (name.length > 100) {
      console.warn(`  (skipping name longer than 100 chars: "${name.slice(0, 40)}..." len=${name.length})`);
      skipped += 1;
      continue;
    }

    const req = pool.request();
    req.input('n', sql.VarChar(100), name);
    const res = await req.query(`
      IF NOT EXISTS (SELECT 1 FROM fc_salespersons WHERE name = @n)
        INSERT INTO fc_salespersons (name) VALUES (@n);
    `);
    // rowsAffected[0] is 1 if the IF branch ran and inserted, 0 otherwise.
    if ((res.rowsAffected[0] ?? 0) > 0) inserted += 1;
  }
  console.log(`  Inserted ${inserted} new row(s) into fc_salespersons`);
  if (skipped > 0) console.log(`  Skipped ${skipped} over-length row(s)`);
  console.log('');

  // ---- Summary ----
  const masterCount = await pool.request().query(`SELECT COUNT(*) AS c FROM fc_salespersons`);
  const sample = await pool.request().query(`
    SELECT TOP 10 id, name, active, created_at
    FROM fc_salespersons
    ORDER BY name
  `);

  console.log('=== Report ===');
  console.log('Normalized rows per table:');
  for (const r of normalizeReport) {
    console.log(`  ${r.table}.${r.column}: ${r.updated}`);
  }
  console.log(`Master row count: ${masterCount.recordset[0].c}`);
  console.log(`Master rows inserted this run: ${inserted}`);
  console.log('Sample (first 10 by name):');
  for (const r of sample.recordset) {
    console.log(`  [${r.id}] ${r.name} (active=${r.active})`);
  }

  await pool.close();
  console.log('');
  console.log('Done');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
