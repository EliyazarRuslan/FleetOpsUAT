import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import sql from 'mssql';

const DDL = `
IF COL_LENGTH('fc_fleet_listing', 'keys_total') IS NULL
  ALTER TABLE fc_fleet_listing ADD keys_total INT NULL;

IF COL_LENGTH('fc_fleet_listing', 'keys_handed') IS NULL
  ALTER TABLE fc_fleet_listing ADD keys_handed INT NULL;

IF COL_LENGTH('fc_fleet_listing', 'date_pass_key') IS NULL
  ALTER TABLE fc_fleet_listing ADD date_pass_key DATE NULL;

IF COL_LENGTH('fc_fleet_listing', 'date_return_key') IS NULL
  ALTER TABLE fc_fleet_listing ADD date_return_key DATE NULL;

IF COL_LENGTH('fc_fleet_listing', 'key_remarks') IS NULL
  ALTER TABLE fc_fleet_listing ADD key_remarks NVARCHAR(500) NULL;

IF COL_LENGTH('fc_fleet_listing', 'keys_missing') IS NULL
  ALTER TABLE fc_fleet_listing ADD keys_missing BIT NOT NULL CONSTRAINT df_fl_keys_missing DEFAULT 0;
`;

async function main() {
  const pool = await new sql.ConnectionPool({
    server: process.env.DB_SERVER || '',
    port: parseInt(process.env.DB_PORT || '1433'),
    database: process.env.DB_NAME || '',
    user: process.env.DB_USER || '',
    password: process.env.DB_PASSWORD || '',
    options: { encrypt: false, trustServerCertificate: true },
  }).connect();

  await pool.request().batch(DDL);
  console.log('Keys-revamp migration applied');

  const r = await pool.request().query(`
    SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_NAME='fc_fleet_listing'
      AND COLUMN_NAME IN ('keys_total','keys_handed','date_pass_key','date_return_key','key_remarks','keys_missing')
    ORDER BY COLUMN_NAME
  `);
  for (const row of r.recordset) console.log(`  - ${row.COLUMN_NAME}`);

  await pool.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
