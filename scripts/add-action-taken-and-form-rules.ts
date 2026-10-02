/**
 * One-off migration (idempotent):
 *   1. breakdown_reports.action_taken   NVARCHAR(2000) NULL  — what the SRT did on site
 *   2. fc_detailing_jobs.action_taken   NVARCHAR(2000) NULL  — what the CCR/SRT did on the job
 *   3. fc_form_field_rules               — admin overrides for required fields
 *      (form_key, field_key, required, updated_by, updated_at)
 *
 * Spec: docs/superpowers/specs/2026-10-02-action-taken-required-fields-design.md
 * Run:  npx tsx scripts/add-action-taken-and-form-rules.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

type Pool = Awaited<ReturnType<typeof getPool>>;

async function columnExists(pool: Pool, table: string, column: string): Promise<boolean> {
  const r = await pool
    .request()
    .input('t', table)
    .input('c', column)
    .query(`SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = @t AND COLUMN_NAME = @c`);
  return r.recordset.length > 0;
}

async function addColumn(pool: Pool, table: string, column: string, ddl: string): Promise<void> {
  if (await columnExists(pool, table, column)) {
    console.log(`• ${table}.${column} already exists — skip`);
    return;
  }
  await pool.request().query(`ALTER TABLE ${table} ADD ${column} ${ddl}`);
  console.log(`✓ added ${table}.${column}`);
}

async function main() {
  const pool = await getPool();
  await addColumn(pool, 'breakdown_reports', 'action_taken', 'NVARCHAR(2000) NULL');
  await addColumn(pool, 'fc_detailing_jobs', 'action_taken', 'NVARCHAR(2000) NULL');

  const table = await pool.request().query(`SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'fc_form_field_rules'`);
  if (table.recordset.length > 0) {
    console.log('• fc_form_field_rules already exists — skip');
  } else {
    await pool.request().query(`
      CREATE TABLE fc_form_field_rules (
        form_key    VARCHAR(60)   NOT NULL,
        field_key   VARCHAR(60)   NOT NULL,
        required    BIT           NOT NULL,
        updated_by  NVARCHAR(255) NULL,
        updated_at  DATETIME2     NOT NULL CONSTRAINT DF_fc_form_field_rules_updated DEFAULT GETDATE(),
        CONSTRAINT PK_fc_form_field_rules PRIMARY KEY (form_key, field_key)
      )`);
    console.log('✓ created fc_form_field_rules');
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
