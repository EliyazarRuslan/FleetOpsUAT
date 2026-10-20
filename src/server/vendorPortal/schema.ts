// Vendor portal storage (spec 2026-10-19 §5). The app never runs this DDL;
// scripts/add-vendor-portal.ts does. Every vendor-portal path no-ops until
// hasVendorPortalSchema() is true (cached true-only, like the Early Job guard).
import type { sql } from '@/lib/db';

type Executor = { request: () => sql.Request };

/** CHECK constraints whose parent column is quotations.status (alias cc). */
const STATUS_CHECKS = `sys.check_constraints cc
  JOIN sys.columns c ON c.object_id = cc.parent_object_id AND c.column_id = cc.parent_column_id
  WHERE cc.parent_object_id = OBJECT_ID('quotations') AND c.name = 'status'`;

/** Any index on quotation_items whose first key column is quotation_id (FORCESEEK target). */
const ITEMS_SEEK_INDEX = `SELECT 1 FROM sys.index_columns ic
  JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
  WHERE ic.object_id = OBJECT_ID('quotation_items') AND ic.key_ordinal = 1 AND c.name = 'quotation_id'`;

/** Every quotations.status the DB accepts once migrated (legacy values kept). */
export const QUOTATION_STATUS_VALUES: readonly string[] = [
  'draft', 'sent', 'pending', 'approved', 'rejected', 'expired', 'awaiting_vendor', 'withdrawn',
];

export const VENDOR_PORTAL_DDL: readonly string[] = [
  `IF OBJECT_ID('fc_vendors') IS NULL THROW 50000, 'fc_vendors missing - run scripts/create-vendors-table.ts first', 1;
   IF OBJECT_ID('quotations') IS NULL THROW 50000, 'quotations table missing', 1;
   IF OBJECT_ID('quotation_items') IS NULL THROW 50000, 'quotation_items table missing', 1;
   IF OBJECT_ID('workshop_jobs') IS NULL THROW 50000, 'workshop_jobs table missing', 1;`,
  // Widen the legacy status rule (draft/sent/pending/approved/rejected/expired)
  // with the portal's AWAITING_VENDOR + WITHDRAWN before any portal write.
  // Matched by parent COLUMN, not name: environments may carry a system-named
  // CHECK. Collation is case-insensitive, so the codebase's uppercase values pass.
  `IF EXISTS (SELECT 1 FROM ${STATUS_CHECKS} AND CHARINDEX('awaiting_vendor', cc.definition) = 0)
      OR NOT EXISTS (SELECT 1 FROM ${STATUS_CHECKS} AND CHARINDEX('awaiting_vendor', cc.definition) > 0)
   BEGIN
     BEGIN TRY
       BEGIN TRAN;
       -- Constraint names come from the sys catalog (never user input) and are
       -- QUOTENAME-escaped before going into the dynamic DROP.
       DECLARE @drop NVARCHAR(MAX) = N'';
       SELECT @drop = @drop + N'ALTER TABLE quotations DROP CONSTRAINT ' + QUOTENAME(cc.name) + N';'
       FROM ${STATUS_CHECKS} AND CHARINDEX('awaiting_vendor', cc.definition) = 0;
       IF @drop <> N'' EXEC sp_executesql @drop;
       IF NOT EXISTS (SELECT 1 FROM ${STATUS_CHECKS} AND CHARINDEX('awaiting_vendor', cc.definition) > 0)
         ALTER TABLE quotations WITH CHECK ADD CONSTRAINT CK_quotations_status
         CHECK ([status] IN (${QUOTATION_STATUS_VALUES.map((v) => `'${v}'`).join(',')}));
       COMMIT;
     END TRY
     BEGIN CATCH
       IF @@TRANCOUNT > 0 ROLLBACK;
       THROW;
     END CATCH
   END`,
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_vendor_users')
   CREATE TABLE fc_vendor_users (
     id NVARCHAR(100) NOT NULL PRIMARY KEY,
     vendor_id NVARCHAR(100) NOT NULL,
     username NVARCHAR(150) NOT NULL,
     display_name NVARCHAR(200) NOT NULL,
     email NVARCHAR(255) NULL,
     password_hash NVARCHAR(200) NOT NULL,
     credential_version INT NOT NULL CONSTRAINT DF_fc_vendor_users_cv DEFAULT 1,
     must_change_password BIT NOT NULL CONSTRAINT DF_fc_vendor_users_mcp DEFAULT 1,
     failed_logins INT NOT NULL CONSTRAINT DF_fc_vendor_users_fl DEFAULT 0,
     locked_until DATETIME2 NULL,
     active BIT NOT NULL CONSTRAINT DF_fc_vendor_users_active DEFAULT 1,
     last_login_at DATETIME2 NULL,
     created_by INT NULL,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_vendor_users_created DEFAULT GETDATE(),
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_vendor_users_updated DEFAULT GETDATE(),
     CONSTRAINT FK_fc_vendor_users_vendor FOREIGN KEY (vendor_id) REFERENCES fc_vendors(id)
   )`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_fc_vendor_users_username')
   CREATE UNIQUE INDEX UX_fc_vendor_users_username ON fc_vendor_users (username)`,
  `IF COL_LENGTH('workshop_jobs', 'vendor_id') IS NULL
   ALTER TABLE workshop_jobs ADD vendor_id NVARCHAR(100) NULL`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_workshop_jobs_vendor')
   CREATE INDEX IX_workshop_jobs_vendor ON workshop_jobs (vendor_id, status)`,
  `IF COL_LENGTH('quotations', 'vendor_id') IS NULL ALTER TABLE quotations ADD vendor_id NVARCHAR(100) NULL`,
  `IF COL_LENGTH('quotations', 'kind') IS NULL ALTER TABLE quotations ADD kind VARCHAR(16) NOT NULL CONSTRAINT DF_quotations_kind DEFAULT 'ORIGINAL'`,
  `IF COL_LENGTH('quotations', 'revision') IS NULL ALTER TABLE quotations ADD revision INT NOT NULL CONSTRAINT DF_quotations_revision DEFAULT 1`,
  `IF COL_LENGTH('quotations', 'released_by') IS NULL ALTER TABLE quotations ADD released_by INT NULL`,
  `IF COL_LENGTH('quotations', 'released_at') IS NULL ALTER TABLE quotations ADD released_at DATETIME2 NULL`,
  `IF COL_LENGTH('quotations', 'submitted_at') IS NULL ALTER TABLE quotations ADD submitted_at DATETIME2 NULL`,
  `IF COL_LENGTH('quotations', 'withdrawn_at') IS NULL ALTER TABLE quotations ADD withdrawn_at DATETIME2 NULL`,
  `IF COL_LENGTH('quotations', 'authorised_at') IS NULL ALTER TABLE quotations ADD authorised_at DATETIME2 NULL`,
  `IF COL_LENGTH('quotations', 'estimated_ready_at') IS NULL ALTER TABLE quotations ADD estimated_ready_at DATETIME2 NULL`,
  `IF COL_LENGTH('quotations', 'draft_json') IS NULL ALTER TABLE quotations ADD draft_json NVARCHAR(MAX) NULL`,
  // Same columns as scripts/add-quotation-portal-columns.ts — absent on the
  // dev/UAT DB (2026-10-19), and vendor uploads set pdf_url.
  `IF COL_LENGTH('quotations', 'pdf_url') IS NULL ALTER TABLE quotations ADD pdf_url NVARCHAR(500) NULL`,
  `IF COL_LENGTH('quotations', 'source') IS NULL ALTER TABLE quotations ADD source NVARCHAR(20) NULL`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_quotations_vendor')
   CREATE INDEX IX_quotations_vendor ON quotations (vendor_id, status)`,
  `IF COL_LENGTH('quotation_items', 'markup_factor') IS NULL ALTER TABLE quotation_items ADD markup_factor DECIMAL(4,2) NULL`,
  `IF COL_LENGTH('quotation_items', 'customer_unit_price') IS NULL ALTER TABLE quotation_items ADD customer_unit_price DECIMAL(12,2) NULL`,
  `IF COL_LENGTH('quotation_items', 'customer_total') IS NULL ALTER TABLE quotation_items ADD customer_total DECIMAL(12,2) NULL`,
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'quotation_revisions')
   CREATE TABLE quotation_revisions (
     id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
     quotation_id INT NOT NULL,
     revision INT NOT NULL,
     action VARCHAR(16) NOT NULL,
     snapshot_json NVARCHAR(MAX) NOT NULL,
     vendor_user_id NVARCHAR(100) NULL,
     staff_user_id INT NULL,
     idempotency_key VARCHAR(64) NULL,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_quotation_revisions_created DEFAULT GETDATE()
   )`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_quotation_revisions_idem')
   CREATE UNIQUE INDEX UX_quotation_revisions_idem ON quotation_revisions (quotation_id, idempotency_key)
   WHERE idempotency_key IS NOT NULL`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_quotation_revisions_q')
   CREATE INDEX IX_quotation_revisions_q ON quotation_revisions (quotation_id, revision)`,
  // Seek index for the quotation_items reads in vendor write transactions
  // (FORCESEEK, lifecycle.sql.ts): any index led by quotation_id will do.
  `IF NOT EXISTS (${ITEMS_SEEK_INDEX})
   CREATE INDEX IX_quotation_items_quotation ON quotation_items (quotation_id)`,
  `IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_quotations_kind')
   ALTER TABLE quotations ADD CONSTRAINT CK_quotations_kind CHECK (kind IN ('ORIGINAL','SUPPLEMENTARY'))`,
  `IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_quotation_items_markup')
   ALTER TABLE quotation_items ADD CONSTRAINT CK_quotation_items_markup CHECK (markup_factor IS NULL OR markup_factor IN (1.30, 1.50))`,
  `IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_quotation_revisions_action')
   ALTER TABLE quotation_revisions ADD CONSTRAINT CK_quotation_revisions_action CHECK (action IN ('DRAFT','SUBMIT','AMEND','WITHDRAW','READY_RETURN','SUPPLEMENTARY'))`,
  `IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_quotation_revisions_quotation')
   ALTER TABLE quotation_revisions ADD CONSTRAINT FK_quotation_revisions_quotation FOREIGN KEY (quotation_id) REFERENCES quotations(id)`,
  // System-wide switches (src/server/appSettings.ts), e.g. quotation.legacy_link_enabled.
  // Readers fall back to each setting's default while this table is absent.
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_app_settings')
   CREATE TABLE fc_app_settings (
     setting_key NVARCHAR(100) NOT NULL PRIMARY KEY,
     value NVARCHAR(400) NOT NULL,
     updated_by INT NULL,
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_app_settings_updated DEFAULT GETDATE()
   )`,
];

let schemaReady = false;
let warned = false;

export function resetVendorPortalSchemaCache(): void {
  schemaReady = false;
  warned = false;
}

export async function hasVendorPortalSchema(executor: Executor): Promise<boolean> {
  if (schemaReady) return true;
  const r = await executor.request().query<{ ready: number }>(`
    SELECT CASE
      WHEN OBJECT_ID('fc_vendor_users') IS NOT NULL
       AND OBJECT_ID('quotation_revisions') IS NOT NULL
       AND COL_LENGTH('workshop_jobs', 'vendor_id') IS NOT NULL
       AND COL_LENGTH('quotation_items', 'markup_factor') IS NOT NULL
       AND COL_LENGTH('quotations', 'pdf_url') IS NOT NULL
       AND EXISTS (${ITEMS_SEEK_INDEX})
       AND NOT EXISTS (SELECT 1 FROM ${STATUS_CHECKS} AND CHARINDEX('awaiting_vendor', cc.definition) = 0)
       AND EXISTS (SELECT 1 FROM ${STATUS_CHECKS} AND CHARINDEX('awaiting_vendor', cc.definition) > 0)
      THEN 1 ELSE 0 END AS ready`);
  schemaReady = Number(r.recordset[0]?.ready ?? 0) === 1;
  if (!schemaReady && !warned) {
    warned = true;
    console.error('[vendor-portal] schema missing — run npx tsx scripts/add-vendor-portal.ts');
  }
  return schemaReady;
}
