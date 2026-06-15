/**
 * One-off migration: quotation approval workflow.
 *  - fc_quotation_approvers: pool of users allowed to approve quotations
 *    (managed in Settings → Approvals).
 *  - quotations.assigned_approver: specific user a quotation is routed to;
 *    when set, only that user (or super_admin) may approve/reject.
 * Idempotent.  Run: npx tsx scripts/migrate-quotation-approvers.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  const t = await pool.request().query(
    `SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'fc_quotation_approvers'`,
  );
  if (t.recordset.length === 0) {
    await pool.request().query(`
      CREATE TABLE fc_quotation_approvers (
        id INT IDENTITY(1,1) PRIMARY KEY,
        user_id INT NOT NULL UNIQUE,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE()
      )
    `);
    console.log('✓ created fc_quotation_approvers');
  } else console.log('• fc_quotation_approvers exists — skip');

  const c = await pool.request().query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'quotations' AND COLUMN_NAME = 'assigned_approver'`,
  );
  if (c.recordset.length === 0) {
    await pool.request().query(`ALTER TABLE quotations ADD assigned_approver INT NULL`);
    console.log('✓ added quotations.assigned_approver');
  } else console.log('• quotations.assigned_approver exists — skip');

  console.log('done.');
  process.exit(0);
}
main().catch((e) => { console.error('migration failed:', e); process.exit(1); });
