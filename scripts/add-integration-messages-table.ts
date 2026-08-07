/**
 * Idempotent migration: create fc_integration_messages — durable log + outbox
 * for the Phase 2 Maximo two-way integration (INTEGRATION_AUDIT_REPORT.md C1).
 *
 * One table, both directions (mirrors Maximo's MAXINTMSGTRK):
 *   direction IN   — messages received from Maximo publish channels
 *                    (asset / WO status webhooks). Deduped on external_msg_id.
 *   direction OUT  — outbox rows FleetOps queues for async push to Maximo
 *                    (WO create / status). A dispatcher drains QUEUED rows.
 *
 * Status flow:  IN: RECEIVED → PROCESSED | ERROR
 *              OUT: QUEUED → SENT | ERROR
 *
 * Run: npx tsx scripts/add-integration-messages-table.ts
 * Safe to re-run: guarded with IF NOT EXISTS. Requires explicit sign-off
 * before running against the live DB (AGENTS.md migration rule).
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_integration_messages')
    BEGIN
      CREATE TABLE fc_integration_messages (
        id INT IDENTITY(1,1) PRIMARY KEY,
        direction NVARCHAR(3) NOT NULL,            -- IN | OUT
        source NVARCHAR(20) NOT NULL,              -- MAXIMO (future: CRM, AX)
        iface NVARCHAR(60) NOT NULL,               -- e.g. GB_MX_FO_ASSET, GB_FO_MX_WO_CREATE
        external_msg_id NVARCHAR(100) NULL,        -- Maximo meamsgid (inbound dedupe key)
        correlation_id NVARCHAR(100) NULL,         -- assetnum / wonum / FleetOps record id
        payload NVARCHAR(MAX) NOT NULL,            -- raw JSON as received/queued
        status NVARCHAR(12) NOT NULL,              -- RECEIVED|PROCESSED|ERROR|QUEUED|SENT
        error NVARCHAR(1000) NULL,
        attempts INT NOT NULL CONSTRAINT DF_fc_intmsg_attempts DEFAULT 0,
        received_at DATETIME2 NOT NULL CONSTRAINT DF_fc_intmsg_received DEFAULT SYSUTCDATETIME(),
        processed_at DATETIME2 NULL
      );
      CREATE INDEX IX_fc_intmsg_status ON fc_integration_messages (direction, status, received_at);
      CREATE INDEX IX_fc_intmsg_correlation ON fc_integration_messages (correlation_id);
      -- Filtered unique index: dedupe inbound redeliveries by Maximo message id
      CREATE UNIQUE INDEX UX_fc_intmsg_extid ON fc_integration_messages (source, external_msg_id)
        WHERE external_msg_id IS NOT NULL;
    END
  `);
  console.log('fc_integration_messages table ready.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
