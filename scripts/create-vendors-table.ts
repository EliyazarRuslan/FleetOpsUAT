/**
 * Idempotent migration: create fc_vendors master table.
 *
 * Unified vendor master data for Module H — covers WORKSHOP, TOW, WASH, ONSITE
 * vendor types in one surface. (Legacy fc_tow_vendors stays as-is; this table
 * is the new master-data home surfaced under Settings → Vendors.)
 *
 * Run: DOTENV_CONFIG_PATH=.env.local tsx -r dotenv/config scripts/create-vendors-table.ts
 */
import sql from 'mssql';

function parseUrl(url: string): sql.config {
  const m = url.match(/^sqlserver:\/\/([^:]+):(\d+);(.+)$/);
  if (!m) throw new Error('Bad DATABASE_URL');
  const [, server, portStr, paramStr] = m;
  const params = Object.fromEntries(
    paramStr.split(';').filter(Boolean).map((kv) => {
      const i = kv.indexOf('=');
      return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
    }),
  );
  return {
    server, port: Number(portStr), database: params.database,
    user: params.user, password: params.password,
    options: {
      encrypt: params.encrypt !== 'false',
      trustServerCertificate: params.trustServerCertificate === 'true',
      enableArithAbort: true,
    },
    requestTimeout: 120_000,
  } satisfies sql.config;
}

async function run() {
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));

  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_vendors')
    BEGIN
      CREATE TABLE fc_vendors (
        id             NVARCHAR(100) NOT NULL PRIMARY KEY,
        vendor_type    NVARCHAR(20)  NOT NULL,   -- WORKSHOP | TOW | WASH | ONSITE
        name           NVARCHAR(255) NOT NULL,
        contact_person NVARCHAR(255) NULL,
        phone          NVARCHAR(50)  NULL,
        email          NVARCHAR(255) NULL,
        address        NVARCHAR(500) NULL,
        services       NVARCHAR(500) NULL,
        active         BIT           NOT NULL DEFAULT 1,
        created_at     DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
        updated_at     DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
      );
      CREATE INDEX idx_fc_vendors_type ON fc_vendors (vendor_type, active);
    END
  `);

  console.log('fc_vendors ready.');
  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
