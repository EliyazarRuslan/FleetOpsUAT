/**
 * Creates fc_srt_week_leads — the weekly "Nombor 1 SRT" nomination (one row
 * per Monday-start SGT week). Idempotent; safe to re-run.
 *
 * Run with env loaded:
 *   set -a; source .env.local; set +a; npx tsx scripts/add-srt-week-lead-table.ts
 */
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name = 'fc_srt_week_leads' AND xtype = 'U')
    BEGIN
      CREATE TABLE fc_srt_week_leads (
        id INT IDENTITY(1,1) PRIMARY KEY,
        week_start DATE NOT NULL UNIQUE,
        mobile_user_id NVARCHAR(100) NOT NULL,
        web_user_id INT NULL,
        name NVARCHAR(200) NOT NULL,
        email NVARCHAR(255) NULL,
        assigned_by NVARCHAR(255) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE()
      );
      PRINT 'fc_srt_week_leads created';
    END
    ELSE
      PRINT 'fc_srt_week_leads already exists';
  `);
  console.log('done');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
