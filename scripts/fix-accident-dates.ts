/**
 * One-shot: convert Excel serial date strings stored in fc_accident_cases
 * to human-readable 'd MMM yyyy' format.
 *
 * Idempotent — only touches rows where the value parses as a float
 * in the 20000–80000 Excel-serial range.
 *
 * Affected columns (all varchar): date_of_accident, reporting_date,
 * date_in_ws_raw, date_return_raw.
 *
 * Usage: npx tsx scripts/fix-accident-dates.ts
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import sql from 'mssql';

const COLUMNS = [
  'date_of_accident',
  'reporting_date',
  'date_in_ws_raw',
  'date_return_raw',
];

async function main() {
  const pool = await new sql.ConnectionPool({
    server: process.env.DB_SERVER || 'GBITR01V.goldbell.com.sg',
    port: parseInt(process.env.DB_PORT || '1433'),
    database: process.env.DB_NAME || 'GBCR_Platform',
    user: process.env.DB_USER || 'WriteUser',
    password: process.env.DB_PASSWORD || '',
    options: { encrypt: false, trustServerCertificate: true },
  }).connect();

  console.log('🔧 Converting Excel serial dates in fc_accident_cases\n');

  for (const col of COLUMNS) {
    // Check column exists
    const exists = await pool.request()
      .input('col', sql.VarChar(50), col)
      .query(`SELECT 1 AS ok FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='fc_accident_cases' AND COLUMN_NAME=@col`);
    if (exists.recordset.length === 0) {
      console.log(`   ⚠  ${col} — column not found, skipping`);
      continue;
    }

    const before = await pool.request().query(`
      SELECT COUNT(*) AS n FROM fc_accident_cases
      WHERE TRY_CAST(${col} AS FLOAT) BETWEEN 20000 AND 80000
    `);
    const count = before.recordset[0].n;
    if (count === 0) {
      console.log(`   ${col.padEnd(22)} — 0 rows need conversion`);
      continue;
    }

    await pool.request().query(`
      UPDATE fc_accident_cases
      SET ${col} = FORMAT(
        DATEADD(second,
          CAST((TRY_CAST(${col} AS FLOAT) - 25569) * 86400 AS BIGINT),
          '1970-01-01'),
        'd MMM yyyy'),
      updated_at = GETDATE()
      WHERE TRY_CAST(${col} AS FLOAT) BETWEEN 20000 AND 80000
    `);
    console.log(`   ✅ ${col.padEnd(22)} — converted ${count} rows`);
  }

  console.log('\n✅ Done');
  await pool.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
