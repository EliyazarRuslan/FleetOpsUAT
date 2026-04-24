/**
 * Discovery: find all columns in the schema that look like a salesperson field.
 *
 * Scans INFORMATION_SCHEMA.COLUMNS for any column whose name starts with 'sales'
 * (case-insensitive) in the fc_* operational tables as well as any other table
 * in the active database. Prints the distinct values (first 10) for each hit.
 *
 * Usage: npx tsx scripts/scan-salesperson-cols.ts
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import sql from 'mssql';

interface ColumnHit {
  tableSchema: string;
  tableName: string;
  columnName: string;
  dataType: string;
}

async function main(): Promise<void> {
  const pool = await new sql.ConnectionPool({
    server: process.env.DB_SERVER || 'GBITR01V.goldbell.com.sg',
    port: parseInt(process.env.DB_PORT || '1433'),
    database: process.env.DB_NAME || 'GBCR_Platform',
    user: process.env.DB_USER || 'ReadUser',
    password: process.env.DB_PASSWORD || '',
    options: { encrypt: false, trustServerCertificate: true },
    requestTimeout: 60000,
    connectionTimeout: 30000,
  }).connect();

  console.log(`DB: ${process.env.DB_NAME} @ ${process.env.DB_SERVER}`);
  console.log('');

  // Broaden to catch salesman / salesperson / sales / saleslead / etc.
  const cols = await pool.request().query<ColumnHit>(`
    SELECT
      c.TABLE_SCHEMA  AS tableSchema,
      c.TABLE_NAME    AS tableName,
      c.COLUMN_NAME   AS columnName,
      c.DATA_TYPE     AS dataType
    FROM INFORMATION_SCHEMA.COLUMNS c
    INNER JOIN INFORMATION_SCHEMA.TABLES t
      ON t.TABLE_SCHEMA = c.TABLE_SCHEMA
     AND t.TABLE_NAME  = c.TABLE_NAME
    WHERE t.TABLE_TYPE = 'BASE TABLE'
      AND (
            c.COLUMN_NAME LIKE 'sales%'
         OR c.COLUMN_NAME LIKE '%salesperson%'
         OR c.COLUMN_NAME LIKE '%salesman%'
      )
    ORDER BY c.TABLE_NAME, c.COLUMN_NAME
  `);

  console.log(`Found ${cols.recordset.length} column(s) starting with 'sales':`);
  console.log('');

  for (const col of cols.recordset) {
    const fqtn = `[${col.tableSchema}].[${col.tableName}]`;
    const colQuoted = `[${col.columnName}]`;
    console.log(`--- ${fqtn}.${col.columnName} (${col.dataType}) ---`);

    try {
      const distinctCount = await pool.request().query(`
        SELECT COUNT(DISTINCT ${colQuoted}) AS c
        FROM ${fqtn}
        WHERE ${colQuoted} IS NOT NULL AND LTRIM(RTRIM(${colQuoted})) <> ''
      `);
      const totalRows = await pool.request().query(`
        SELECT COUNT(*) AS c FROM ${fqtn}
      `);
      const nonEmpty = await pool.request().query(`
        SELECT COUNT(*) AS c FROM ${fqtn}
        WHERE ${colQuoted} IS NOT NULL AND LTRIM(RTRIM(${colQuoted})) <> ''
      `);
      console.log(`    total rows:       ${totalRows.recordset[0].c}`);
      console.log(`    non-empty rows:   ${nonEmpty.recordset[0].c}`);
      console.log(`    distinct values:  ${distinctCount.recordset[0].c}`);

      const samples = await pool.request().query(`
        SELECT TOP 10 ${colQuoted} AS v
        FROM ${fqtn}
        WHERE ${colQuoted} IS NOT NULL AND LTRIM(RTRIM(${colQuoted})) <> ''
        GROUP BY ${colQuoted}
        ORDER BY ${colQuoted}
      `);
      console.log('    sample values:');
      for (const r of samples.recordset) {
        console.log(`      - "${r.v}"`);
      }
    } catch (err) {
      console.log(`    (could not sample: ${(err as Error).message})`);
    }
    console.log('');
  }

  await pool.close();
  console.log('Done');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
