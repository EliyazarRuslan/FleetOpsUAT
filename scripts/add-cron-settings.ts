/**
 * Idempotent migration for admin-configurable cron schedules:
 *
 *   fc_cron_settings — one row per background job (see
 *   src/server/cron/registry.ts). The scheduler in server.ts re-reads this
 *   table every minute, so admin edits in Settings → Scheduled Jobs apply
 *   without a restart. Seeded from the current env/default schedule of each
 *   job so behaviour is unchanged on first run.
 *
 * Run: npx tsx scripts/add-cron-settings.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool, sql } from '../src/lib/db';
import { CRON_JOBS, envCronConfig } from '../src/server/cron/registry';

async function main() {
  const pool = await getPool();

  await pool.request().query(`
    IF OBJECT_ID(N'fc_cron_settings', N'U') IS NULL
    BEGIN
      CREATE TABLE fc_cron_settings (
        job_key NVARCHAR(50) NOT NULL PRIMARY KEY,
        schedule NVARCHAR(100) NOT NULL,
        timezone NVARCHAR(64) NOT NULL,
        enabled BIT NOT NULL DEFAULT 1,
        updated_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        updated_by NVARCHAR(200) NULL
      );
    END
  `);

  for (const meta of CRON_JOBS) {
    const cfg = envCronConfig(meta);
    await pool.request()
      .input('key', sql.NVarChar(50), meta.key)
      .input('schedule', sql.NVarChar(100), cfg.schedule)
      .input('tz', sql.NVarChar(64), cfg.timezone)
      .input('enabled', sql.Bit, cfg.enabled ? 1 : 0)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM fc_cron_settings WHERE job_key = @key)
          INSERT INTO fc_cron_settings (job_key, schedule, timezone, enabled, updated_by)
          VALUES (@key, @schedule, @tz, @enabled, 'migration');
      `);
  }

  console.log(`fc_cron_settings ready (${CRON_JOBS.length} jobs seeded from env/defaults).`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
