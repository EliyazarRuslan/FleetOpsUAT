/**
 * Idempotent migration: fc_login_events — one row per password-login attempt.
 *
 * With Entra Application Proxy in passthrough mode there is no WAF; this
 * table is the detection signal (credential stuffing, lockout storms) and the
 * forensic trail for IT. Written fire-and-forget from src/lib/login-events.ts.
 *
 * Run: npx tsx scripts/add-login-events.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env' });
dotenv.config({ path: '.env.local', override: true });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_login_events')
    BEGIN
      CREATE TABLE fc_login_events (
        id          BIGINT IDENTITY(1,1) PRIMARY KEY,
        occurred_at DATETIME2 NOT NULL CONSTRAINT DF_fc_login_events_occurred_at DEFAULT GETDATE(),
        surface     VARCHAR(20)   NOT NULL,  -- 'web-password'
        outcome     VARCHAR(30)   NOT NULL,  -- success | bad_password | unknown_user | locked | disabled | rate_limited
        email       NVARCHAR(255) NULL,
        user_id     INT           NULL,
        ip          VARCHAR(64)   NOT NULL,
        host        NVARCHAR(255) NULL,
        user_agent  NVARCHAR(512) NULL
      );
      CREATE INDEX IX_fc_login_events_occurred ON fc_login_events (occurred_at DESC);
      CREATE INDEX IX_fc_login_events_email    ON fc_login_events (email, occurred_at DESC);
      CREATE INDEX IX_fc_login_events_ip       ON fc_login_events (ip, occurred_at DESC);
    END
  `);
  console.log('✓ fc_login_events ready.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
