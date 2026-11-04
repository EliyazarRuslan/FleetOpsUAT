// Pre-open readiness & QC storage (spec 2026-11-02 §4). The app never runs
// this DDL. The user runs scripts/add-preopen-qc.ts per environment with
// sign-off. Every pre-open path no-ops until hasPreopenQcSchema() is true
// (cached true-only, like the damage billing / vehicle condition guards).
// Purely additive: four new tables, nothing existing is altered.
//
// Key types match the live tables: fc_vehicle_conditions.id is
// NVARCHAR(100), fc_vehicle_voucher_forms.id and users.id are INT.
import type { sql } from '@/lib/db';
import {
  ACTION_CATEGORIES, ACTION_SOURCES, ACTION_STATUSES, CHECK_STATUSES, CONSUMED_KINDS, PREOPEN_EVENT_KINDS,
} from '@/lib/preopen/types';

type Executor = { request: () => sql.Request };

/** IN-list built from the TS vocabulary so DB CHECKs cannot drift from it. */
const inList = (values: readonly string[]): string => values.map((v) => `'${v}'`).join(',');

const indexGuard = (name: string): string => `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = '${name}')`;

const need = (table: string, script: string): string =>
  `IF OBJECT_ID('${table}') IS NULL THROW 50000, '${table} missing - run ${script} first', 1;`;

export const PREOPEN_QC_DDL: readonly string[] = [
  need('fc_vehicle_voucher_forms', 'scripts/add-vehicle-voucher-forms-table.ts'),
  need('fc_vehicle_conditions', 'scripts/add-vehicle-condition.ts'),
  need('fc_app_settings', 'scripts/add-vendor-portal.ts'),
  // POC-YYYY-NNNNN counter, one row per year.
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_preopen_check_counters')
   CREATE TABLE fc_preopen_check_counters (
     yr SMALLINT NOT NULL PRIMARY KEY,
     last_no INT NOT NULL,
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_preopen_counters_updated DEFAULT GETDATE(),
     CONSTRAINT CK_fc_preopen_counters_no CHECK (last_no BETWEEN 0 AND 99999)
   )`,
  // One check per submitted pre-open voucher.
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_preopen_checks')
   CREATE TABLE fc_preopen_checks (
     id NVARCHAR(100) NOT NULL PRIMARY KEY,
     ref NVARCHAR(20) NOT NULL,
     voucher_id INT NOT NULL,
     condition_id NVARCHAR(100) NULL,
     vehicle_number NVARCHAR(50) NOT NULL,
     status VARCHAR(16) NOT NULL CONSTRAINT DF_fc_preopen_checks_status DEFAULT 'SUBMITTED',
     submitted_by NVARCHAR(100) NULL,
     submitted_by_name NVARCHAR(200) NULL,
     submitted_at DATETIME2 NOT NULL,
     qc_signed_by_user_id INT NULL, qc_signed_at DATETIME2 NULL,
     qc_note NVARCHAR(1000) NULL, qc_pdf_url NVARCHAR(500) NULL,
     suggested_status NVARCHAR(40) NULL, confirmed_status NVARCHAR(40) NULL,
     consumed_by_kind VARCHAR(20) NULL, consumed_ref NVARCHAR(100) NULL, consumed_at DATETIME2 NULL,
     lapsed_at DATETIME2 NULL,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_preopen_checks_created DEFAULT GETDATE(),
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_preopen_checks_updated DEFAULT GETDATE(),
     row_version ROWVERSION NOT NULL,
     CONSTRAINT UX_fc_preopen_checks_voucher UNIQUE (voucher_id),
     CONSTRAINT UX_fc_preopen_checks_ref UNIQUE (ref),
     CONSTRAINT CK_fc_preopen_checks_status CHECK (status IN (${inList(CHECK_STATUSES)})),
     CONSTRAINT CK_fc_preopen_checks_consumed CHECK (consumed_by_kind IS NULL OR consumed_by_kind IN (${inList(CONSUMED_KINDS)})),
     CONSTRAINT CK_fc_preopen_checks_pdf CHECK (qc_pdf_url IS NULL OR qc_pdf_url LIKE '/uploads/preopen-qc/%'),
     CONSTRAINT FK_fc_preopen_checks_voucher FOREIGN KEY (voucher_id) REFERENCES fc_vehicle_voucher_forms(id),
     CONSTRAINT FK_fc_preopen_checks_condition FOREIGN KEY (condition_id) REFERENCES fc_vehicle_conditions(id)
   )`,
  `${indexGuard('IX_fc_preopen_checks_plate')}
   CREATE INDEX IX_fc_preopen_checks_plate ON fc_preopen_checks (vehicle_number, submitted_at DESC) INCLUDE (status, qc_signed_at, consumed_at)`,
  `${indexGuard('IX_fc_preopen_checks_status')}
   CREATE INDEX IX_fc_preopen_checks_status ON fc_preopen_checks (status, updated_at DESC)`,
  // Stage 2 work items (derived from Stage 1, added manually, or raised by QC).
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_preopen_actions')
   CREATE TABLE fc_preopen_actions (
     id NVARCHAR(100) NOT NULL PRIMARY KEY,
     check_id NVARCHAR(100) NOT NULL,
     source VARCHAR(10) NOT NULL,
     category VARCHAR(16) NOT NULL,
     label NVARCHAR(300) NOT NULL,
     field_ref NVARCHAR(120) NULL,
     mark_ids NVARCHAR(MAX) NOT NULL CONSTRAINT DF_fc_preopen_actions_marks DEFAULT N'[]',
     status VARCHAR(12) NOT NULL CONSTRAINT DF_fc_preopen_actions_status DEFAULT 'OPEN',
     assignee_note NVARCHAR(500) NULL, done_note NVARCHAR(1000) NULL, waive_reason NVARCHAR(500) NULL,
     done_by_user_id INT NULL, done_at DATETIME2 NULL,
     verified_by_user_id INT NULL, verified_at DATETIME2 NULL,
     workshop_job_id NVARCHAR(100) NULL,
     sort INT NOT NULL CONSTRAINT DF_fc_preopen_actions_sort DEFAULT 0,
     created_by_user_id INT NULL,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_preopen_actions_created DEFAULT GETDATE(),
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_preopen_actions_updated DEFAULT GETDATE(),
     CONSTRAINT CK_fc_preopen_actions_source CHECK (source IN (${inList(ACTION_SOURCES)})),
     CONSTRAINT CK_fc_preopen_actions_category CHECK (category IN (${inList(ACTION_CATEGORIES)})),
     CONSTRAINT CK_fc_preopen_actions_status CHECK (status IN (${inList(ACTION_STATUSES)})),
     CONSTRAINT CK_fc_preopen_actions_marks CHECK (ISJSON(mark_ids) = 1),
     CONSTRAINT FK_fc_preopen_actions_check FOREIGN KEY (check_id) REFERENCES fc_preopen_checks(id)
   )`,
  `${indexGuard('IX_fc_preopen_actions_check')}
   CREATE INDEX IX_fc_preopen_actions_check ON fc_preopen_actions (check_id, sort)`,
  // A derived action is created once per Stage 1 field (idempotent generate).
  `${indexGuard('UX_fc_preopen_actions_field_ref')}
   CREATE UNIQUE INDEX UX_fc_preopen_actions_field_ref ON fc_preopen_actions (check_id, field_ref) WHERE field_ref IS NOT NULL`,
  // Audit trail. check_id is NULL-able: an override with no check still records.
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_preopen_events')
   CREATE TABLE fc_preopen_events (
     id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
     check_id NVARCHAR(100) NULL,
     vehicle_number NVARCHAR(50) NOT NULL,
     kind VARCHAR(20) NOT NULL,
     from_value NVARCHAR(200) NULL, to_value NVARCHAR(200) NULL, note NVARCHAR(1000) NULL,
     actor_user_id INT NULL, actor_mobile_user_id NVARCHAR(100) NULL,
     at DATETIME2 NOT NULL CONSTRAINT DF_fc_preopen_events_at DEFAULT GETDATE(),
     CONSTRAINT CK_fc_preopen_events_kind CHECK (kind IN (${inList(PREOPEN_EVENT_KINDS)})),
     CONSTRAINT FK_fc_preopen_events_check FOREIGN KEY (check_id) REFERENCES fc_preopen_checks(id)
   )`,
  `${indexGuard('IX_fc_preopen_events_check')}
   CREATE INDEX IX_fc_preopen_events_check ON fc_preopen_events (check_id, at)`,
  `${indexGuard('IX_fc_preopen_events_plate')}
   CREATE INDEX IX_fc_preopen_events_plate ON fc_preopen_events (vehicle_number, at DESC)`,
];

/** T-SQL for SSMS (`--print-tsql`). Each statement is its own GO batch, and a
 *  THROW ends only its own batch, so the prerequisite guards stop the run only
 *  under SQLCMD mode with `:on error exit` (same as add-vehicle-condition). */
export function preopenQcTsql(): string {
  return [
    '-- Run in SSMS with SQLCMD mode ON (Query > SQLCMD Mode)',
    ':on error exit',
    ...PREOPEN_QC_DDL.map((s) => `${s}\nGO`),
  ].join('\n');
}

let schemaReady = false;
let warned = false;

export function resetPreopenQcSchemaCache(): void {
  schemaReady = false;
  warned = false;
}

export async function hasPreopenQcSchema(executor: Executor): Promise<boolean> {
  if (schemaReady) return true;
  const r = await executor.request().query<{ ready: number }>(`
    SELECT CASE
      WHEN OBJECT_ID('fc_preopen_check_counters') IS NOT NULL
       AND OBJECT_ID('fc_preopen_checks') IS NOT NULL
       AND OBJECT_ID('fc_preopen_actions') IS NOT NULL
       AND OBJECT_ID('fc_preopen_events') IS NOT NULL
       AND EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_fc_preopen_events_plate')
      THEN 1 ELSE 0 END AS ready`);
  schemaReady = Number(r.recordset[0]?.ready ?? 0) === 1;
  if (!schemaReady && !warned) {
    warned = true;
    console.error('[preopen] schema missing — run npx tsx scripts/add-preopen-qc.ts --apply');
  }
  return schemaReady;
}
