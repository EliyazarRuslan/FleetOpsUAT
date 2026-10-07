/**
 * Idempotent migration: create the Limousine dropdown-options table behind the
 * New Job "Job type" fields — Driver Name + Vehicle (In house), Source
 * (Outsource) and Vehicle type (both). One row per (kind, name); users
 * add/delete rows from the form. Re-running widens an older table's kind
 * CHECK to include VEHICLE_TYPE.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-options-table.ts
 */
import sql from 'mssql';

function parseUrl(url: string): sql.config {
  const match = url.match(/^sqlserver:\/\/([^:]+):([^@]+)@([^:]+):(\d+);(.+)$/);
  if (!match) throw new Error('Bad DATABASE_URL');
  const [, user, password, server, port, paramsText] = match;
  const params = Object.fromEntries(paramsText.split(';').filter(Boolean).map((entry) => {
    const index = entry.indexOf('=');
    return [entry.slice(0, index).trim(), entry.slice(index + 1).trim()];
  }));
  return {
    server,
    port: Number(port),
    database: params.database,
    user,
    password,
    options: { encrypt: params.encrypt !== 'false', trustServerCertificate: params.trustServerCertificate === 'true' },
    requestTimeout: 120_000,
  } satisfies sql.config;
}

async function run() {
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));
  await pool.request().query(`
    IF OBJECT_ID('dbo.fc_limousine_options', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.fc_limousine_options (
        id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_fc_limousine_options PRIMARY KEY DEFAULT NEWID(),
        kind NVARCHAR(20) NOT NULL
          CONSTRAINT CK_fc_limousine_options_kind CHECK (kind IN ('DRIVER', 'VEHICLE', 'SOURCE', 'VEHICLE_TYPE')),
        name NVARCHAR(200) NOT NULL,
        created_by INT NULL,
        created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_options_created_at DEFAULT GETDATE(),
        CONSTRAINT UQ_fc_limousine_options_kind_name UNIQUE (kind, name)
      );
    END
  `);
  // v2: Vehicle type — widen a table created by v1 (3 kinds). Only rewrites
  // the CHECK when its definition doesn't already allow VEHICLE_TYPE.
  await pool.request().query(`
    IF EXISTS (
      SELECT 1 FROM sys.check_constraints
      WHERE name = 'CK_fc_limousine_options_kind'
        AND parent_object_id = OBJECT_ID('dbo.fc_limousine_options')
        AND definition NOT LIKE '%VEHICLE[_]TYPE%'
    )
    BEGIN
      ALTER TABLE dbo.fc_limousine_options DROP CONSTRAINT CK_fc_limousine_options_kind;
      ALTER TABLE dbo.fc_limousine_options ADD CONSTRAINT CK_fc_limousine_options_kind
        CHECK (kind IN ('DRIVER', 'VEHICLE', 'SOURCE', 'VEHICLE_TYPE'));
    END
  `);
  console.log('fc_limousine_options table ready.');
  await pool.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
