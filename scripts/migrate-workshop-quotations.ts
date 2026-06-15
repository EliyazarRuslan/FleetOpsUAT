/**
 * One-off migration: link the (previously unused) `quotations` table to
 * workshop jobs and add a follow-up job field on workshop_jobs.
 *
 *   - quotations.workshop_job_id NVARCHAR(100) NULL  (+ index)
 *   - quotations.rejected_by INT NULL
 *   - workshop_jobs.next_workshop_job NVARCHAR(255) NULL
 *
 * Idempotent. Run: npx tsx scripts/migrate-workshop-quotations.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

const COLUMNS: Array<{ table: string; name: string; ddl: string }> = [
  {
    table: 'quotations',
    name: 'workshop_job_id',
    ddl: 'workshop_job_id NVARCHAR(100) NULL',
  },
  {
    table: 'quotations',
    name: 'rejected_by',
    ddl: 'rejected_by INT NULL',
  },
  {
    table: 'workshop_jobs',
    name: 'next_workshop_job',
    ddl: 'next_workshop_job NVARCHAR(255) NULL',
  },
];

async function main() {
  const pool = await getPool();

  for (const col of COLUMNS) {
    const exists = await pool
      .request()
      .input('table', col.table)
      .input('column', col.name)
      .query(
        `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = @table AND COLUMN_NAME = @column`,
      );
    if (exists.recordset.length === 0) {
      await pool.request().query(`ALTER TABLE ${col.table} ADD ${col.ddl}`);
      console.log(`✓ added ${col.table}.${col.name}`);
    } else {
      console.log(`• ${col.table}.${col.name} already exists — skip`);
    }
  }

  // Index on quotations.workshop_job_id
  const idx = await pool
    .request()
    .query(
      `SELECT 1 FROM sys.indexes WHERE name = 'idx_quotations_workshop_job' AND object_id = OBJECT_ID('quotations')`,
    );
  if (idx.recordset.length === 0) {
    await pool
      .request()
      .query(`CREATE INDEX idx_quotations_workshop_job ON quotations (workshop_job_id)`);
    console.log('✓ created index idx_quotations_workshop_job');
  } else {
    console.log('• index idx_quotations_workshop_job already exists — skip');
  }

  // Print resulting schemas so API code can match column types exactly.
  for (const table of ['quotations', 'quotation_items']) {
    const cols = await pool
      .request()
      .input('table', table)
      .query(
        `SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, NUMERIC_PRECISION, NUMERIC_SCALE, IS_NULLABLE, COLUMNPROPERTY(OBJECT_ID(@table), COLUMN_NAME, 'IsIdentity') AS IS_IDENTITY
         FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = @table ORDER BY ORDINAL_POSITION`,
      );
    console.log(`\n${table}:`);
    for (const c of cols.recordset) {
      console.log(
        `  ${c.COLUMN_NAME} ${c.DATA_TYPE}` +
          (c.CHARACTER_MAXIMUM_LENGTH ? `(${c.CHARACTER_MAXIMUM_LENGTH})` : '') +
          (c.NUMERIC_PRECISION && c.DATA_TYPE !== 'int' && c.DATA_TYPE !== 'bigint'
            ? `(${c.NUMERIC_PRECISION},${c.NUMERIC_SCALE})`
            : '') +
          ` ${c.IS_NULLABLE === 'YES' ? 'NULL' : 'NOT NULL'}` +
          (c.IS_IDENTITY ? ' IDENTITY' : ''),
      );
    }
  }

  console.log('\ndone.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});

// NOTE: constraint update applied 2026-06-12 — see migrate run history:
// quotations.status CHECK extended to include 'pending' (workshop approval flow).
