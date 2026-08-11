/**
 * Idempotent migration: fc_sharepoint_files maps FleetOps app-relative upload
 * URLs to SharePoint drive items (SharePoint-primary attachment store).
 *
 * Run: npx tsx scripts/add-sharepoint-files-table.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_sharepoint_files')
    BEGIN
      CREATE TABLE fc_sharepoint_files (
        id INT IDENTITY(1,1) PRIMARY KEY,
        app_url NVARCHAR(500) NOT NULL,
        drive_item_id NVARCHAR(200) NOT NULL,
        web_url NVARCHAR(1000) NULL,
        vehicle_number NVARCHAR(50) NULL,
        category NVARCHAR(80) NOT NULL,
        content_type NVARCHAR(120) NULL,
        created_at DATETIME2 NOT NULL
          CONSTRAINT DF_fc_sharepoint_files_created DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_fc_sharepoint_files_app_url UNIQUE (app_url)
      );
    END
  `);
  console.log('fc_sharepoint_files table ready.');

  const indexes: Array<{ name: string; ddl: string }> = [
    {
      name: 'IX_fc_sharepoint_files_vehicle',
      ddl: 'CREATE INDEX IX_fc_sharepoint_files_vehicle ON fc_sharepoint_files (vehicle_number)',
    },
    {
      name: 'IX_fc_sharepoint_files_drive_item',
      ddl: 'CREATE INDEX IX_fc_sharepoint_files_drive_item ON fc_sharepoint_files (drive_item_id)',
    },
  ];

  for (const ix of indexes) {
    await pool.request().query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE name = '${ix.name}'
          AND object_id = OBJECT_ID('fc_sharepoint_files')
      )
      BEGIN
        ${ix.ddl};
      END
    `);
    console.log(`index ${ix.name} ready.`);
  }

  await pool.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
