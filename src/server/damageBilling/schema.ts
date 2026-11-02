// Close-rental damage billing storage (spec 2026-10-26 §5). The app never runs
// this DDL; scripts/add-damage-billing.ts does. Every damage-billing path
// no-ops until hasDamageBillingSchema() is true (cached true-only, like the
// accident management / vehicle condition guards). Purely additive: five new
// tables, nothing existing is altered.
//
// Key types match the live tables: fc_vehicle_conditions.id,
// workshop_jobs.id and fc_customer_charges.id are NVARCHAR(100),
// fc_vehicle_voucher_forms.id and users.id are INT.
import type { sql } from '@/lib/db';
import {
  ASSESSMENT_STATUSES, LINE_KINDS, PRICE_TABLES, RATE_CATEGORIES, RATE_PRICE_TABLES, RATE_UNITS,
} from '@/lib/damageBilling/types';

type Executor = { request: () => sql.Request };

/** IN-list built from the TS vocabulary so DB CHECKs cannot drift from it. */
const inList = (values: readonly string[]): string => values.map((v) => `'${v}'`).join(',');

const indexGuard = (name: string) => `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = '${name}')`;

export const DAMAGE_BILLING_DDL: readonly string[] = [
  `IF OBJECT_ID('fc_vehicle_conditions') IS NULL THROW 50000, 'fc_vehicle_conditions missing - run scripts/add-vehicle-condition.ts first', 1;`,
  // Rate card. rate NULL = "price needed": the engine emits the line with no
  // amount and the settlement cannot be signed until the CCE prices it.
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_damage_rates')
   CREATE TABLE fc_damage_rates (
     id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
     code VARCHAR(60) NOT NULL,
     category VARCHAR(16) NOT NULL,
     price_table VARCHAR(12) NOT NULL,
     label NVARCHAR(200) NOT NULL,
     unit VARCHAR(12) NOT NULL,
     rate DECIMAL(12,2) NULL,
     band_min INT NULL,
     band_max INT NULL,
     active BIT NOT NULL CONSTRAINT DF_fc_damage_rates_active DEFAULT 1,
     sort INT NOT NULL CONSTRAINT DF_fc_damage_rates_sort DEFAULT 0,
     updated_by_user_id INT NULL,
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_damage_rates_updated DEFAULT GETDATE(),
     CONSTRAINT UX_fc_damage_rates_code UNIQUE (code),
     CONSTRAINT CK_fc_damage_rates_category CHECK (category IN (${inList(RATE_CATEGORIES)})),
     CONSTRAINT CK_fc_damage_rates_price_table CHECK (price_table IN (${inList(RATE_PRICE_TABLES)})),
     CONSTRAINT CK_fc_damage_rates_unit CHECK (unit IN (${inList(RATE_UNITS)})),
     CONSTRAINT CK_fc_damage_rates_rate CHECK (rate IS NULL OR rate >= 0),
     CONSTRAINT CK_fc_damage_rates_band CHECK (band_min IS NULL OR band_max IS NULL OR band_max >= band_min)
   )`,
  // One assessment per CHECK_IN condition. Rows are locked at SENT by the app;
  // row_version backs the optimistic-concurrency check on every save.
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_damage_assessments')
   CREATE TABLE fc_damage_assessments (
     id NVARCHAR(100) NOT NULL PRIMARY KEY,
     ref NVARCHAR(20) NOT NULL,
     condition_id NVARCHAR(100) NOT NULL,
     voucher_id INT NOT NULL,
     vehicle_number NVARCHAR(50) NOT NULL,
     agreement_no NVARCHAR(50) NULL,
     customer_code NVARCHAR(50) NULL,
     customer_name NVARCHAR(200) NULL,
     price_table VARCHAR(12) NOT NULL,
     mileage_allowance_km INT NULL,
     status VARCHAR(16) NOT NULL CONSTRAINT DF_fc_damage_assessments_status DEFAULT 'DRAFT',
     subtotal DECIMAL(12,2) NOT NULL CONSTRAINT DF_fc_damage_assessments_subtotal DEFAULT 0,
     gst_rate DECIMAL(5,4) NOT NULL,
     gst_amount DECIMAL(12,2) NOT NULL CONSTRAINT DF_fc_damage_assessments_gst DEFAULT 0,
     total DECIMAL(12,2) NOT NULL CONSTRAINT DF_fc_damage_assessments_total DEFAULT 0,
     needs_manager BIT NOT NULL CONSTRAINT DF_fc_damage_assessments_needs_manager DEFAULT 0,
     manager_approved_by INT NULL,
     manager_approved_at DATETIME2 NULL,
     signed_by_user_id INT NULL,
     signed_at DATETIME2 NULL,
     pdf_url NVARCHAR(500) NULL,
     sent_to NVARCHAR(800) NULL,
     sent_at DATETIME2 NULL,
     charge_id NVARCHAR(100) NULL,
     outcome_note NVARCHAR(1000) NULL,
     suggested_status NVARCHAR(50) NULL,
     confirmed_status NVARCHAR(50) NULL,
     workshop_job_id NVARCHAR(100) NULL,
     -- Send claim (M5): taken under UPDLOCK before the email; mailed_at is set
     -- once the email went, so a retry completes the commit without re-emailing.
     -- A claim with no mailed_at older than 10 minutes is stale (taken over).
     send_claimed_at DATETIME2 NULL,
     send_claimed_by INT NULL,
     mailed_at DATETIME2 NULL,
     created_by_user_id INT NULL,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_damage_assessments_created DEFAULT GETDATE(),
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_damage_assessments_updated DEFAULT GETDATE(),
     row_version ROWVERSION NOT NULL,
     CONSTRAINT UX_fc_damage_assessments_condition UNIQUE (condition_id),
     CONSTRAINT UX_fc_damage_assessments_ref UNIQUE (ref),
     CONSTRAINT CK_fc_damage_assessments_status CHECK (status IN (${inList(ASSESSMENT_STATUSES)})),
     CONSTRAINT CK_fc_damage_assessments_price_table CHECK (price_table IN (${inList(PRICE_TABLES)})),
     CONSTRAINT CK_fc_damage_assessments_allowance CHECK (mileage_allowance_km IS NULL OR mileage_allowance_km >= 0),
     CONSTRAINT CK_fc_damage_assessments_money CHECK (subtotal >= 0 AND gst_amount >= 0 AND total >= 0),
     CONSTRAINT CK_fc_damage_assessments_gst_rate CHECK (gst_rate BETWEEN 0 AND 1),
     CONSTRAINT CK_fc_damage_assessments_pdf CHECK (pdf_url IS NULL OR pdf_url LIKE '/uploads/%'),
     CONSTRAINT FK_fc_damage_assessments_condition FOREIGN KEY (condition_id) REFERENCES fc_vehicle_conditions(id)
   )`,
  // "To assess" / "Needs manager" tabs filter by status.
  `${indexGuard('IX_fc_damage_assessments_status')}
   CREATE INDEX IX_fc_damage_assessments_status ON fc_damage_assessments (status, created_at) INCLUDE (vehicle_number, needs_manager)`,
  `${indexGuard('IX_fc_damage_assessments_vehicle')}
   CREATE INDEX IX_fc_damage_assessments_vehicle ON fc_damage_assessments (vehicle_number, created_at)`,
  // Lines: amount NULL = "price needed" (blocks signing). mark_ids / panel_ids
  // are JSON string arrays (photo refs and panel grouping on the PDF).
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_damage_assessment_lines')
   CREATE TABLE fc_damage_assessment_lines (
     id NVARCHAR(100) NOT NULL PRIMARY KEY,
     assessment_id NVARCHAR(100) NOT NULL,
     kind VARCHAR(16) NOT NULL,
     label NVARCHAR(200) NOT NULL,
     mark_ids NVARCHAR(MAX) NOT NULL CONSTRAINT DF_fc_damage_lines_marks DEFAULT N'[]',
     panel_ids NVARCHAR(MAX) NOT NULL CONSTRAINT DF_fc_damage_lines_panels DEFAULT N'[]',
     quantity DECIMAL(10,2) NOT NULL CONSTRAINT DF_fc_damage_lines_quantity DEFAULT 1,
     unit_rate DECIMAL(12,2) NULL,
     engine_amount DECIMAL(12,2) NULL,
     amount DECIMAL(12,2) NULL,
     adjust_reason NVARCHAR(500) NULL,
     raised BIT NOT NULL CONSTRAINT DF_fc_damage_lines_raised DEFAULT 0,
     sort INT NOT NULL CONSTRAINT DF_fc_damage_lines_sort DEFAULT 0,
     -- Rate code of a missing key / accessory line: its stable line key (the label follows the editable rate label).
     code VARCHAR(60) NULL,
     CONSTRAINT CK_fc_damage_assessment_lines_kind CHECK (kind IN (${inList(LINE_KINDS)})),
     CONSTRAINT CK_fc_damage_assessment_lines_marks CHECK (ISJSON(mark_ids) = 1),
     CONSTRAINT CK_fc_damage_assessment_lines_panels CHECK (ISJSON(panel_ids) = 1),
     CONSTRAINT CK_fc_damage_assessment_lines_quantity CHECK (quantity >= 0),
     CONSTRAINT CK_fc_damage_assessment_lines_unit_rate CHECK (unit_rate IS NULL OR unit_rate >= 0),
     CONSTRAINT CK_fc_damage_assessment_lines_engine CHECK (engine_amount IS NULL OR engine_amount >= 0),
     CONSTRAINT CK_fc_damage_assessment_lines_amount CHECK (amount IS NULL OR amount >= 0),
     CONSTRAINT FK_fc_damage_assessment_lines_assessment FOREIGN KEY (assessment_id) REFERENCES fc_damage_assessments(id)
   )`,
  // Per-year ref counter (DMG-YYYY-NNNNN): allocated under UPDLOCK/HOLDLOCK
  // inside the assessment-insert transaction, so a rolled-back create never
  // burns a number.
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_damage_assessment_counters')
   CREATE TABLE fc_damage_assessment_counters (
     yr SMALLINT NOT NULL PRIMARY KEY,
     last_no INT NOT NULL,
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_damage_counters_updated DEFAULT GETDATE(),
     CONSTRAINT CK_fc_damage_counters_no CHECK (last_no BETWEEN 0 AND 99999)
   )`,
  `${indexGuard('IX_fc_damage_assessment_lines_assessment')}
   CREATE INDEX IX_fc_damage_assessment_lines_assessment ON fc_damage_assessment_lines (assessment_id, sort)`,
  // The CCE's choices behind an assessment (M3): panel-beating toggles, panel
  // overrides for coarse marks, line edits / removals with reasons, manual
  // lines and the raises a manager approved. JSON, one row per assessment; the
  // server recomputes the engine from source data and replays these on every
  // save, so lines are always reproducible.
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_damage_assessment_options')
   CREATE TABLE fc_damage_assessment_options (
     assessment_id NVARCHAR(100) NOT NULL PRIMARY KEY,
     options NVARCHAR(MAX) NOT NULL,
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_damage_options_updated DEFAULT GETDATE(),
     CONSTRAINT CK_fc_damage_assessment_options_json CHECK (ISJSON(options) = 1),
     CONSTRAINT FK_fc_damage_assessment_options_assessment FOREIGN KEY (assessment_id) REFERENCES fc_damage_assessments(id)
   )`,
];

let schemaReady = false;
let warned = false;

export function resetDamageBillingSchemaCache(): void {
  schemaReady = false;
  warned = false;
}

export async function hasDamageBillingSchema(executor: Executor): Promise<boolean> {
  if (schemaReady) return true;
  const r = await executor.request().query<{ ready: number }>(`
    SELECT CASE
      WHEN OBJECT_ID('fc_damage_rates') IS NOT NULL
       AND OBJECT_ID('fc_damage_assessments') IS NOT NULL
       AND OBJECT_ID('fc_damage_assessment_lines') IS NOT NULL
       AND OBJECT_ID('fc_damage_assessment_counters') IS NOT NULL
       AND OBJECT_ID('fc_damage_assessment_options') IS NOT NULL
       AND EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_fc_damage_assessments_vehicle')
       AND EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_fc_damage_assessment_lines_assessment')
      THEN 1 ELSE 0 END AS ready`);
  schemaReady = Number(r.recordset[0]?.ready ?? 0) === 1;
  if (!schemaReady && !warned) {
    warned = true;
    console.error('[damage-billing] schema missing — run npx tsx scripts/add-damage-billing.ts --apply');
  }
  return schemaReady;
}
