import { agreementSigningEnabled } from '@/lib/agreementSigning/flag';
import type { sql } from '@/lib/db';

type Executor = { request: () => sql.Request };

// Only scripts/add-agreement-signing.ts executes these statements.
// Events must survive cancellation, which deletes the placing row.
export const AGREEMENT_SIGNING_DDL: readonly string[] = [
  `IF OBJECT_ID('fc_job_agreement_signings', 'U') IS NULL
   CREATE TABLE fc_job_agreement_signings (
     id NVARCHAR(100) NOT NULL PRIMARY KEY,
     job_id NVARCHAR(100) NOT NULL,
     original_photo_id NVARCHAR(100) NOT NULL,
     original_url NVARCHAR(2048) NOT NULL,
     original_sha256 CHAR(64) NOT NULL,
     original_filename NVARCHAR(255) NOT NULL,
     page_count INT NOT NULL,
     sign_page INT NULL,
     box_x DECIMAL(12,4) NULL,
     box_y DECIMAL(12,4) NULL,
     box_w DECIMAL(12,4) NULL,
     box_h DECIMAL(12,4) NULL,
     status NVARCHAR(20) NOT NULL CONSTRAINT CK_jas_status CHECK (status IN ('placing','awaiting','signed','unable','voided','replaced')),
     stamp_status NVARCHAR(20) NULL CONSTRAINT CK_jas_stamp_status CHECK (stamp_status IS NULL OR stamp_status IN ('pending','done','failed')),
     signer_name NVARCHAR(100) NULL,
     signer_designation NVARCHAR(100) NULL,
     signer_nric_last4 NVARCHAR(4) NULL,
     signer_no_nric BIT NOT NULL CONSTRAINT DF_jas_no_nric DEFAULT 0,
     signer_id_note NVARCHAR(40) NULL,
     signature_url NVARCHAR(2048) NULL,
     signature_sha256 CHAR(64) NULL,
     witness_mobile_user_id NVARCHAR(100) NULL,
     witness_name NVARCHAR(200) NULL,
     signed_at_device DATETIME2 NULL,
     received_at DATETIME2 NULL,
     signed_photo_id NVARCHAR(100) NULL,
     signed_url NVARCHAR(2048) NULL,
     signed_sha256 CHAR(64) NULL,
     unable_reason NVARCHAR(40) NULL,
     unable_note NVARCHAR(300) NULL,
     voided_by NVARCHAR(100) NULL,
     voided_at DATETIME2 NULL,
     void_reason NVARCHAR(300) NULL,
     replaced_by_id NVARCHAR(100) NULL,
     client_sign_id NVARCHAR(100) NULL,
     customer_email NVARCHAR(255) NULL,
     sent_to NVARCHAR(800) NULL,
     sent_at DATETIME2 NULL,
     created_by NVARCHAR(100) NOT NULL,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_jas_created DEFAULT GETDATE(),
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_jas_updated DEFAULT GETDATE(),
     CONSTRAINT CK_jas_id_branch CHECK ((signer_no_nric = 0 AND signer_id_note IS NULL)
                                    OR (signer_no_nric = 1 AND signer_nric_last4 IS NULL))
   )`,
  `IF OBJECT_ID('fc_job_agreement_signing_events', 'U') IS NULL
   CREATE TABLE fc_job_agreement_signing_events (
     signing_id NVARCHAR(100) NOT NULL,
     event NVARCHAR(50) NOT NULL,
     actor NVARCHAR(100) NOT NULL,
     [at] DATETIME2 NOT NULL CONSTRAINT DF_jase_at DEFAULT GETDATE(),
     detail NVARCHAR(MAX) NULL
   )`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_jas_job' AND object_id = OBJECT_ID('fc_job_agreement_signings'))
   CREATE INDEX IX_jas_job ON fc_job_agreement_signings (job_id)`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_jas_job_active' AND object_id = OBJECT_ID('fc_job_agreement_signings'))
   CREATE UNIQUE INDEX UX_jas_job_active ON fc_job_agreement_signings (job_id) WHERE status IN ('placing','awaiting','signed','unable')`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_jase_signing' AND object_id = OBJECT_ID('fc_job_agreement_signing_events'))
   CREATE INDEX IX_jase_signing ON fc_job_agreement_signing_events (signing_id)`,
];

let schemaReady = false;
let warned = false;

export function resetAgreementSigningSchemaCache(): void {
  schemaReady = false;
  warned = false;
}

export async function hasAgreementSigningSchema(executor: Executor): Promise<boolean> {
  if (schemaReady) return true;
  const result = await executor.request().query<{ ready: number }>(`
    SELECT CASE
      WHEN OBJECT_ID('fc_job_agreement_signings') IS NOT NULL
       AND OBJECT_ID('fc_job_agreement_signing_events') IS NOT NULL
       AND EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_jas_job_active'
                   AND object_id = OBJECT_ID('fc_job_agreement_signings'))
       AND EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_jase_signing'
                   AND object_id = OBJECT_ID('fc_job_agreement_signing_events'))
      THEN 1 ELSE 0 END AS ready`);
  if (Number(result.recordset[0]?.ready) === 1) {
    schemaReady = true;
  } else if (!schemaReady && !warned) {
    warned = true;
    console.error('[agreement-signing] schema missing — run npx tsx scripts/add-agreement-signing.ts');
  }
  return schemaReady;
}

export async function agreementSigningReady(executor: Executor): Promise<boolean> {
  return agreementSigningEnabled() && hasAgreementSigningSchema(executor);
}
