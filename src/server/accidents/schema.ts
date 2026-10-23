// Accident management storage (spec 2026-10-23 §3). The app never runs this
// DDL; scripts/add-accident-management.ts does. Every accident-management path
// no-ops until hasAccidentManagementSchema() is true (cached true-only, like
// the vendor portal / vehicle condition guards). fc_accident_cases is only
// EXTENDED (nullable columns): legacy rows and the existing registers keep
// working unchanged.
//
// Key types match the live tables (read 2026-10-23): fc_accident_cases.id and
// workshop_jobs.id are NVARCHAR(100), users.id is INT, mobile_users.id is
// NVARCHAR(100).
import type { sql } from '@/lib/db';
import {
  ACCIDENT_STATUSES, ATTACHMENT_KINDS, CLAIM_OUTCOMES, CLAIM_STATUSES, CLAIMING, COST_CLAIM_TYPES, COST_PAYERS,
  COST_TYPES, COVERAGES, EVENT_KINDS, REPORT_STATUSES, SEVERITIES,
} from '@/lib/accidents/vocabulary';

type Executor = { request: () => sql.Request };

/** IN-list built from the TS vocabulary so DB CHECKs cannot drift from it. */
const inList = (values: readonly string[]): string => values.map((v) => `'${v}'`).join(',');

/** Added fc_accident_cases columns (all NULL: legacy rows stay valid). */
const CASE_COLUMNS: ReadonlyArray<[name: string, type: string]> = [
  ['incident_no', 'NVARCHAR(20)'],
  ['status', 'NVARCHAR(20)'],
  ['severity', 'NVARCHAR(10)'],
  ['accident_at', 'DATETIME2'],
  ['notified_at', 'DATETIME2'],
  ['report_filed_at', 'DATETIME2'],
  ['claim_submitted_at', 'DATETIME2'],
  ['surveyor_at', 'DATETIME2'],
  ['repair_approved_at', 'DATETIME2'],
  ['vehicle_returned_at', 'DATETIME2'],
  ['cleared_at', 'DATETIME2'],
  ['insurer', 'NVARCHAR(200)'],
  ['policy_no', 'NVARCHAR(100)'],
  ['coverage', 'NVARCHAR(20)'],
  ['claiming', 'NVARCHAR(20)'],
  ['claim_status', 'NVARCHAR(20)'],
  ['claim_outcome', 'NVARCHAR(10)'],
  ['dispute_reason', 'NVARCHAR(1000)'],
  ['rental_agreement_no', 'NVARCHAR(50)'],
  ['driver_name', 'NVARCHAR(200)'],
  ['customer_id', 'NVARCHAR(100)'],
  // Spec §3.1 says INT, but workshop_jobs.id is NVARCHAR(100) on every env.
  ['workshop_job_id', 'NVARCHAR(100)'],
];
const LAST_CASE_COLUMN = CASE_COLUMNS[CASE_COLUMNS.length - 1][0];

/** Nullable enum columns on fc_accident_cases → CHECK name + vocabulary. */
const CASE_CHECKS: ReadonlyArray<[column: string, name: string, values: readonly string[]]> = [
  ['status', 'CK_fc_accident_cases_status', ACCIDENT_STATUSES],
  ['severity', 'CK_fc_accident_cases_severity', SEVERITIES],
  ['coverage', 'CK_fc_accident_cases_coverage', COVERAGES],
  ['claiming', 'CK_fc_accident_cases_claiming', CLAIMING],
  ['claim_status', 'CK_fc_accident_cases_claim_status', CLAIM_STATUSES],
  ['claim_outcome', 'CK_fc_accident_cases_claim_outcome', CLAIM_OUTCOMES],
];

const indexGuard = (name: string) => `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = '${name}')`;

export const ACCIDENT_MANAGEMENT_DDL: readonly string[] = [
  `IF OBJECT_ID('fc_accident_cases') IS NULL THROW 50000, 'fc_accident_cases missing - nothing to extend', 1;`,
  ...CASE_COLUMNS.map(([name, type]) =>
    `IF COL_LENGTH('fc_accident_cases', '${name}') IS NULL ALTER TABLE fc_accident_cases ADD ${name} ${type} NULL`),
  ...CASE_CHECKS.map(([column, name, values]) =>
    `IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = '${name}')
   ALTER TABLE fc_accident_cases WITH CHECK ADD CONSTRAINT ${name} CHECK (${column} IS NULL OR ${column} IN (${inList(values)}))`),
  // Filtered: legacy rows keep incident_no NULL; every new case has one.
  `${indexGuard('UX_fc_accident_cases_incident_no')}
   CREATE UNIQUE INDEX UX_fc_accident_cases_incident_no ON fc_accident_cases (incident_no) WHERE incident_no IS NOT NULL`,
  // Booking guard (M4) looks up open cases by plate.
  `${indexGuard('IX_fc_accident_cases_vehicle_status')}
   CREATE INDEX IX_fc_accident_cases_vehicle_status ON fc_accident_cases (vehicle_number, status) INCLUDE (severity, section)`,
  // Per-year incident counter: allocated under UPDLOCK/HOLDLOCK inside the
  // case-insert transaction, so a rolled-back create never burns a number.
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_accident_incident_counters')
   CREATE TABLE fc_accident_incident_counters (
     yr SMALLINT NOT NULL PRIMARY KEY,
     last_no INT NOT NULL,
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_accident_counters_updated DEFAULT GETDATE(),
     CONSTRAINT CK_fc_accident_counters_no CHECK (last_no BETWEEN 0 AND 99999)
   )`,
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_accident_costs')
   CREATE TABLE fc_accident_costs (
     id NVARCHAR(100) NOT NULL PRIMARY KEY,
     case_id NVARCHAR(100) NOT NULL,
     cost_type VARCHAR(20) NOT NULL,
     claim_type VARCHAR(12) NOT NULL,
     payer VARCHAR(12) NOT NULL,
     amount DECIMAL(12,2) NOT NULL,
     invoice_no NVARCHAR(100) NULL,
     note NVARCHAR(500) NULL,
     created_by INT NULL,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_accident_costs_created DEFAULT GETDATE(),
     updated_by INT NULL,
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_accident_costs_updated DEFAULT GETDATE(),
     deleted_by INT NULL,
     deleted_at DATETIME2 NULL,
     CONSTRAINT CK_fc_accident_costs_type CHECK (cost_type IN (${inList(COST_TYPES)})),
     CONSTRAINT CK_fc_accident_costs_claim CHECK (claim_type IN (${inList(COST_CLAIM_TYPES)})),
     CONSTRAINT CK_fc_accident_costs_payer CHECK (payer IN (${inList(COST_PAYERS)})),
     CONSTRAINT CK_fc_accident_costs_amount CHECK (amount >= 0),
     CONSTRAINT FK_fc_accident_costs_case FOREIGN KEY (case_id) REFERENCES fc_accident_cases(id)
   )`,
  `${indexGuard('IX_fc_accident_costs_case')}
   CREATE INDEX IX_fc_accident_costs_case ON fc_accident_costs (case_id) INCLUDE (claim_type, payer, amount, deleted_at)`,
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_accident_reports')
   CREATE TABLE fc_accident_reports (
     id NVARCHAR(100) NOT NULL PRIMARY KEY,
     case_id NVARCHAR(100) NOT NULL,
     status VARCHAR(8) NOT NULL CONSTRAINT DF_fc_accident_reports_status DEFAULT 'DRAFT',
     form_data NVARCHAR(MAX) NOT NULL CONSTRAINT DF_fc_accident_reports_form DEFAULT N'{}',
     driver_nric_enc VARBINARY(256) NULL,
     nric_key_id VARCHAR(20) NULL,
     sketch_url NVARCHAR(500) NULL,
     signatures NVARCHAR(MAX) NULL,
     pdf_url NVARCHAR(500) NULL,
     gps_lat DECIMAL(9,6) NULL,
     gps_lng DECIMAL(9,6) NULL,
     client_report_id NVARCHAR(100) NULL,
     created_by_mobile_user_id NVARCHAR(100) NULL,
     created_by_user_id INT NULL,
     signed_at DATETIME2 NULL,
     voided_at DATETIME2 NULL,
     void_reason NVARCHAR(500) NULL,
     revision INT NOT NULL CONSTRAINT DF_fc_accident_reports_revision DEFAULT 1,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_accident_reports_created DEFAULT GETDATE(),
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_accident_reports_updated DEFAULT GETDATE(),
     CONSTRAINT CK_fc_accident_reports_status CHECK (status IN (${inList(REPORT_STATUSES)})),
     CONSTRAINT CK_fc_accident_reports_form CHECK (ISJSON(form_data) = 1),
     CONSTRAINT CK_fc_accident_reports_signatures CHECK (signatures IS NULL OR ISJSON(signatures) = 1),
     CONSTRAINT CK_fc_accident_reports_sketch CHECK (sketch_url IS NULL OR sketch_url LIKE '/uploads/%'),
     CONSTRAINT CK_fc_accident_reports_pdf CHECK (pdf_url IS NULL OR pdf_url LIKE '/uploads/%'),
     CONSTRAINT FK_fc_accident_reports_case FOREIGN KEY (case_id) REFERENCES fc_accident_cases(id)
   )`,
  `${indexGuard('IX_fc_accident_reports_case')}
   CREATE INDEX IX_fc_accident_reports_case ON fc_accident_reports (case_id, status)`,
  // Offline idempotency: a mobile retry with the same client id returns the same draft.
  `${indexGuard('UX_fc_accident_reports_client')}
   CREATE UNIQUE INDEX UX_fc_accident_reports_client ON fc_accident_reports (created_by_mobile_user_id, client_report_id) WHERE client_report_id IS NOT NULL`,
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_accident_events')
   CREATE TABLE fc_accident_events (
     id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
     case_id NVARCHAR(100) NOT NULL,
     kind VARCHAR(20) NOT NULL,
     from_value NVARCHAR(200) NULL,
     to_value NVARCHAR(200) NULL,
     note NVARCHAR(1000) NULL,
     actor_user_id INT NULL,
     actor_mobile_user_id NVARCHAR(100) NULL,
     at DATETIME2 NOT NULL CONSTRAINT DF_fc_accident_events_at DEFAULT GETDATE(),
     CONSTRAINT CK_fc_accident_events_kind CHECK (kind IN (${inList(EVENT_KINDS)})),
     CONSTRAINT FK_fc_accident_events_case FOREIGN KEY (case_id) REFERENCES fc_accident_cases(id)
   )`,
  `${indexGuard('IX_fc_accident_events_case')}
   CREATE INDEX IX_fc_accident_events_case ON fc_accident_events (case_id, at)`,
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_accident_attachments')
   CREATE TABLE fc_accident_attachments (
     id NVARCHAR(100) NOT NULL PRIMARY KEY,
     case_id NVARCHAR(100) NOT NULL,
     report_id NVARCHAR(100) NULL,
     kind VARCHAR(20) NOT NULL,
     url NVARCHAR(500) NULL,
     link_url NVARCHAR(500) NULL,
     file_name NVARCHAR(255) NULL,
     content_type NVARCHAR(100) NULL,
     sha256 CHAR(64) NULL,
     uploaded_by_user_id INT NULL,
     uploaded_by_mobile_user_id NVARCHAR(100) NULL,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_accident_attachments_created DEFAULT GETDATE(),
     deleted_at DATETIME2 NULL,
     CONSTRAINT CK_fc_accident_attachments_kind CHECK (kind IN (${inList(ATTACHMENT_KINDS)})),
     CONSTRAINT CK_fc_accident_attachments_url CHECK (url IS NULL OR url LIKE '/uploads/%'),
     CONSTRAINT CK_fc_accident_attachments_link CHECK (link_url IS NULL OR link_url LIKE 'https://%'),
     CONSTRAINT CK_fc_accident_attachments_target CHECK (url IS NOT NULL OR link_url IS NOT NULL),
     CONSTRAINT FK_fc_accident_attachments_case FOREIGN KEY (case_id) REFERENCES fc_accident_cases(id),
     CONSTRAINT FK_fc_accident_attachments_report FOREIGN KEY (report_id) REFERENCES fc_accident_reports(id)
   )`,
  `${indexGuard('IX_fc_accident_attachments_case')}
   CREATE INDEX IX_fc_accident_attachments_case ON fc_accident_attachments (case_id, kind)`,
];

let schemaReady = false;
let warned = false;

export function resetAccidentManagementSchemaCache(): void {
  schemaReady = false;
  warned = false;
}

export async function hasAccidentManagementSchema(executor: Executor): Promise<boolean> {
  if (schemaReady) return true;
  const r = await executor.request().query<{ ready: number }>(`
    SELECT CASE
      WHEN OBJECT_ID('fc_accident_incident_counters') IS NOT NULL
       AND OBJECT_ID('fc_accident_costs') IS NOT NULL
       AND OBJECT_ID('fc_accident_reports') IS NOT NULL
       AND OBJECT_ID('fc_accident_events') IS NOT NULL
       AND OBJECT_ID('fc_accident_attachments') IS NOT NULL
       AND COL_LENGTH('fc_accident_cases', '${LAST_CASE_COLUMN}') IS NOT NULL
       AND EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_fc_accident_cases_incident_no')
       AND EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_fc_accident_attachments_case')
      THEN 1 ELSE 0 END AS ready`);
  schemaReady = Number(r.recordset[0]?.ready ?? 0) === 1;
  if (!schemaReady && !warned) {
    warned = true;
    console.error('[accidents] schema missing — run npx tsx scripts/add-accident-management.ts --apply');
  }
  return schemaReady;
}
