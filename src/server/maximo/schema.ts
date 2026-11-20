// Maximo work-order sync storage (spec 2026-11-20 §4). The app never runs this
// DDL. The user runs scripts/add-maximo-sync.ts per environment with sign-off.
// Every sync path no-ops until hasMaximoSyncSchema() is true (cached true-only,
// like the pre-open QC / vehicle condition guards). Purely additive: two new
// tables, nothing existing is altered.
//
// workshop_job_id is NVARCHAR(100) to match the Prisma-owned job id. There is
// deliberately no foreign key: the job table is wiped by test tooling.
import type { sql } from '@/lib/db';
import { LINK_ORIGINS, LOG_ACTIONS, SYNC_STATUSES } from '@/lib/maximo/types';

type Executor = { request: () => sql.Request };

/** IN-list built from the TS vocabulary so DB CHECKs cannot drift from it. */
const inList = (values: readonly string[]): string => values.map((v) => `'${v}'`).join(',');

const indexGuard = (name: string): string => `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = '${name}')`;

export const MAXIMO_SYNC_DDL: readonly string[] = [
  "IF COL_LENGTH('quotations', 'revision') IS NULL OR COL_LENGTH('workshop_jobs', 'vendor_id') IS NULL THROW 50000, 'vendor portal schema missing - run scripts/add-vendor-portal.ts first', 1;",
  // One row per workshop job: what we last pushed, what is desired, retry state.
  `IF OBJECT_ID('fc_maximo_work_orders') IS NULL
   CREATE TABLE fc_maximo_work_orders (
     workshop_job_id NVARCHAR(100) NOT NULL CONSTRAINT PK_fc_maximo_work_orders PRIMARY KEY,
     sync_status VARCHAR(12) NOT NULL CONSTRAINT DF_fc_maximo_work_orders_status DEFAULT 'PENDING',
     hold_code VARCHAR(40) NULL,
     last_error NVARCHAR(1000) NULL,
     attempts INT NOT NULL CONSTRAINT DF_fc_maximo_work_orders_attempts DEFAULT 0,
     next_attempt_at DATETIME2 NOT NULL CONSTRAINT DF_fc_maximo_work_orders_next DEFAULT GETDATE(),
     locked_until DATETIME2 NULL,
     desired_sig VARCHAR(120) NULL,
     pushed_sig VARCHAR(120) NULL,
     pushed_subtotal DECIMAL(12,2) NULL,
     pushed_total DECIMAL(12,2) NULL,
     pushed_at DATETIME2 NULL,
     wonum NVARCHAR(30) NULL,
     siteid NVARCHAR(20) NULL,
     assetnum NVARCHAR(50) NULL,
     origin VARCHAR(10) NULL,
     mx_status NVARCHAR(20) NULL,
     mx_status_at DATETIME2 NULL,
     mx_seen_at DATETIME2 NULL,
     alerted_at DATETIME2 NULL,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_maximo_work_orders_created DEFAULT GETDATE(),
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_maximo_work_orders_updated DEFAULT GETDATE(),
     CONSTRAINT CK_fc_maximo_work_orders_status CHECK (sync_status IN (${inList(SYNC_STATUSES)})),
     CONSTRAINT CK_fc_maximo_work_orders_origin CHECK (origin IS NULL OR origin IN (${inList(LINK_ORIGINS)}))
   )`,
  `${indexGuard('IX_fc_maximo_work_orders_due')}
   CREATE INDEX IX_fc_maximo_work_orders_due ON fc_maximo_work_orders (sync_status, next_attempt_at)`,
  // A Maximo work order links to at most one job.
  `${indexGuard('UX_fc_maximo_work_orders_wo')}
   CREATE UNIQUE INDEX UX_fc_maximo_work_orders_wo ON fc_maximo_work_orders (siteid, wonum) WHERE wonum IS NOT NULL`,
  // Append-only audit trail of every sync decision.
  `IF OBJECT_ID('fc_maximo_sync_log') IS NULL
   CREATE TABLE fc_maximo_sync_log (
     id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_fc_maximo_sync_log PRIMARY KEY,
     workshop_job_id NVARCHAR(100) NOT NULL,
     action VARCHAR(12) NOT NULL,
     detail NVARCHAR(1000) NULL,
     wonum NVARCHAR(30) NULL,
     sig VARCHAR(120) NULL,
     actor_user_id INT NULL,
     at DATETIME2 NOT NULL CONSTRAINT DF_fc_maximo_sync_log_at DEFAULT GETDATE(),
     CONSTRAINT CK_fc_maximo_sync_log_action CHECK (action IN (${inList(LOG_ACTIONS)}))
   )`,
  `${indexGuard('IX_fc_maximo_sync_log_job')}
   CREATE INDEX IX_fc_maximo_sync_log_job ON fc_maximo_sync_log (workshop_job_id, at DESC)`,
  `${indexGuard('IX_fc_maximo_sync_log_at')}
   CREATE INDEX IX_fc_maximo_sync_log_at ON fc_maximo_sync_log (at DESC)`,
];

/** T-SQL for SSMS (`--print-tsql`). Each statement is its own GO batch, and a
 *  THROW ends only its own batch, so the prerequisite guard stops the run only
 *  under SQLCMD mode with `:on error exit` (same as add-preopen-qc). */
export function maximoSyncTsql(): string {
  return [
    '-- Run in SSMS with SQLCMD mode ON (Query > SQLCMD Mode)',
    ':on error exit',
    ...MAXIMO_SYNC_DDL.map((s) => `${s}\nGO`),
  ].join('\n');
}

let schemaReady = false;
let warned = false;

export function resetMaximoSyncSchemaCache(): void {
  schemaReady = false;
  warned = false;
}

export async function hasMaximoSyncSchema(executor: Executor): Promise<boolean> {
  if (schemaReady) return true;
  const r = await executor.request().query<{ ready: number }>(`
    SELECT CASE
      WHEN OBJECT_ID('fc_maximo_work_orders') IS NOT NULL
       AND OBJECT_ID('fc_maximo_sync_log') IS NOT NULL
       AND EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_fc_maximo_work_orders_wo')
       AND COL_LENGTH('quotations', 'revision') IS NOT NULL
      THEN 1 ELSE 0 END AS ready`);
  schemaReady = Number(r.recordset[0]?.ready ?? 0) === 1;
  if (!schemaReady && !warned) {
    warned = true;
    console.error('[maximo] schema missing — run npx tsx scripts/add-maximo-sync.ts --apply');
  }
  return schemaReady;
}
