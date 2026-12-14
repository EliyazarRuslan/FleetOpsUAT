// Limousine → Maximo invoice storage. The app never runs this DDL: the user
// runs scripts/add-limousine-mx-invoices.ts per environment, with sign-off.
// Purely additive — two new tables, nothing existing is altered.
//
//   fc_limousine_account_mx_customers  the Maximo customer number typed in for an
//                                      account (kept out of dbo.Limousine, which
//                                      is filled by the account sync)
//   fc_limousine_mx_invoices           one row per invoiced job: what was sent,
//                                      the send state, and what Maximo returned
import type { sql } from '@/lib/db';
import { INVOICE_JOB_KINDS, INVOICE_STATUSES } from '@/lib/limoInvoice/types';

type Executor = { request: () => sql.Request };

/** IN-list built from the TS vocabulary so the DB CHECKs cannot drift from it. */
const inList = (values: readonly string[]): string => values.map((v) => `'${v}'`).join(',');

const indexGuard = (name: string): string => `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = '${name}')`;

export const LIMO_INVOICE_DDL: readonly string[] = [
  `IF OBJECT_ID('dbo.fc_limousine_account_mx_customers') IS NULL
   CREATE TABLE dbo.fc_limousine_account_mx_customers (
     account_id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_fc_limousine_account_mx_customers PRIMARY KEY,
     mx_customer NVARCHAR(30) NOT NULL,
     updated_by INT NULL,
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_account_mx_customers_updated DEFAULT GETDATE()
   )`,
  `IF OBJECT_ID('dbo.fc_limousine_mx_invoices') IS NULL
   CREATE TABLE dbo.fc_limousine_mx_invoices (
     id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_fc_limousine_mx_invoices PRIMARY KEY,
     job_kind VARCHAR(10) NOT NULL,
     job_id UNIQUEIDENTIFIER NOT NULL,
     job_code NVARCHAR(20) NOT NULL,
     external_ref VARCHAR(10) NOT NULL,
     account_id NVARCHAR(50) NULL,
     mx_customer NVARCHAR(30) NOT NULL,
     request_json NVARCHAR(MAX) NOT NULL,
     expected_pretax DECIMAL(12,2) NOT NULL,
     status VARCHAR(10) NOT NULL CONSTRAINT DF_fc_limousine_mx_invoices_status DEFAULT 'QUEUED',
     gateway_mode VARCHAR(4) NULL,
     attempts INT NOT NULL CONSTRAINT DF_fc_limousine_mx_invoices_attempts DEFAULT 0,
     next_attempt_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_mx_invoices_next DEFAULT GETDATE(),
     locked_until DATETIME2 NULL,
     last_error_code VARCHAR(60) NULL,
     last_error NVARCHAR(1000) NULL,
     mx_sales_order NVARCHAR(30) NULL,
     mx_agreement NVARCHAR(30) NULL,
     mx_invoice NVARCHAR(30) NULL,
     mx_invoice_status NVARCHAR(30) NULL,
     mx_pretax DECIMAL(12,2) NULL,
     mx_gst DECIMAL(12,2) NULL,
     mx_total DECIMAL(12,2) NULL,
     amount_matches BIT NULL,
     requested_by INT NULL,
     requested_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_mx_invoices_requested DEFAULT GETDATE(),
     sent_at DATETIME2 NULL,
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_mx_invoices_updated DEFAULT GETDATE(),
     CONSTRAINT CK_fc_limousine_mx_invoices_kind CHECK (job_kind IN (${inList(INVOICE_JOB_KINDS)})),
     CONSTRAINT CK_fc_limousine_mx_invoices_status CHECK (status IN (${inList(INVOICE_STATUSES)}))
   )`,
  // One invoice per job.
  `${indexGuard('UX_fc_limousine_mx_invoices_job')}
   CREATE UNIQUE INDEX UX_fc_limousine_mx_invoices_job ON dbo.fc_limousine_mx_invoices (job_kind, job_id)`,
  // The reference Maximo dedupes on is used once.
  `${indexGuard('UX_fc_limousine_mx_invoices_ref')}
   CREATE UNIQUE INDEX UX_fc_limousine_mx_invoices_ref ON dbo.fc_limousine_mx_invoices (external_ref)`,
  `${indexGuard('IX_fc_limousine_mx_invoices_due')}
   CREATE INDEX IX_fc_limousine_mx_invoices_due ON dbo.fc_limousine_mx_invoices (status, next_attempt_at)`,
];

/** T-SQL for SSMS (`--print-tsql`): each statement is its own GO batch. */
export function limoInvoiceTsql(): string {
  return LIMO_INVOICE_DDL.map((statement) => `${statement}\nGO`).join('\n');
}

let schemaReady = false;

export function resetLimoInvoiceSchemaCache(): void {
  schemaReady = false;
}

/** True once both tables and both unique indexes exist (cached once true). */
export async function hasLimoInvoiceSchema(executor: Executor): Promise<boolean> {
  if (schemaReady) return true;
  const r = await executor.request().query<{ ready: number }>(`
    SELECT CASE
      WHEN OBJECT_ID('dbo.fc_limousine_account_mx_customers') IS NOT NULL
       AND OBJECT_ID('dbo.fc_limousine_mx_invoices') IS NOT NULL
       AND EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.fc_limousine_mx_invoices') AND name = 'UX_fc_limousine_mx_invoices_job')
       AND EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.fc_limousine_mx_invoices') AND name = 'UX_fc_limousine_mx_invoices_ref')
      THEN 1 ELSE 0 END AS ready`);
  schemaReady = Number(r.recordset[0]?.ready ?? 0) === 1;
  return schemaReady;
}

export const MISSING_LIMO_INVOICE_SCHEMA = 'Maximo invoicing is not set up yet — run scripts/add-limousine-mx-invoices.ts';
