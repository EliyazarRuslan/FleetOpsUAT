/**
 * Idempotent migration: create fc_vehicle_voucher_forms — one row per digital
 * Goldbell voucher filled on mobile (open/close rental, SWOP, spare-key
 * undertaking, CCE checklists).
 *
 *   form_data   JSON map keyed `${sectionKey}.${fieldKey}` (VoucherFormData)
 *   signatures  JSON array of VoucherSignature ({slotKey,name,url,signedAt})
 *   pdf_url     set once the voucher is generated; also merged into the
 *               detailing job's photo_urls so the web attachment grid sees it
 *   status      DRAFT → SIGNED (generated) | VOID
 *
 * Run: npx tsx scripts/add-vehicle-voucher-forms-table.ts
 * Safe to re-run: table + every index guarded with IF NOT EXISTS.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_vehicle_voucher_forms')
    BEGIN
      CREATE TABLE fc_vehicle_voucher_forms (
        id INT IDENTITY(1,1) PRIMARY KEY,
        voucher_type NVARCHAR(40) NOT NULL,
        status NVARCHAR(10) NOT NULL
          CONSTRAINT DF_fc_voucher_forms_status DEFAULT 'DRAFT',
        job_id NVARCHAR(100) NULL,
        vehicle_number NVARCHAR(50) NULL,
        company NVARCHAR(255) NULL,
        form_data NVARCHAR(MAX) NOT NULL,
        signatures NVARCHAR(MAX) NOT NULL
          CONSTRAINT DF_fc_voucher_forms_signatures DEFAULT '[]',
        pdf_url NVARCHAR(500) NULL,
        created_by_mobile_user NVARCHAR(100) NULL,
        created_by_name NVARCHAR(200) NULL,
        created_at DATETIME2 NULL
          CONSTRAINT DF_fc_voucher_forms_created DEFAULT SYSUTCDATETIME(),
        updated_at DATETIME2 NULL,
        signed_at DATETIME2 NULL
      );
    END
  `);
  console.log('fc_vehicle_voucher_forms table ready.');

  // Indexes created separately so a table that predates them still gets them.
  const indexes: Array<{ name: string; ddl: string }> = [
    {
      name: 'IX_fc_voucher_forms_job',
      ddl: 'CREATE INDEX IX_fc_voucher_forms_job ON fc_vehicle_voucher_forms (job_id)',
    },
    {
      name: 'IX_fc_voucher_forms_status',
      ddl: 'CREATE INDEX IX_fc_voucher_forms_status ON fc_vehicle_voucher_forms (status, created_at DESC)',
    },
    {
      name: 'IX_fc_voucher_forms_vehicle',
      ddl: 'CREATE INDEX IX_fc_voucher_forms_vehicle ON fc_vehicle_voucher_forms (vehicle_number)',
    },
    {
      name: 'IX_fc_voucher_forms_creator',
      ddl: 'CREATE INDEX IX_fc_voucher_forms_creator ON fc_vehicle_voucher_forms (created_by_mobile_user, created_at DESC)',
    },
  ];

  for (const ix of indexes) {
    await pool.request().query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE name = '${ix.name}'
          AND object_id = OBJECT_ID('fc_vehicle_voucher_forms')
      )
      BEGIN
        ${ix.ddl};
      END
    `);
    console.log(`index ${ix.name} ready.`);
  }

  console.log('Done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
