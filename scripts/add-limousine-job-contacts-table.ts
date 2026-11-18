/**
 * Idempotent migration: create account-specific Booked By and Passenger
 * contact lists used by Limousine New Job.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-job-contacts-table.ts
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
    IF OBJECT_ID('dbo.fc_limousine_job_contacts', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.fc_limousine_job_contacts (
        id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_fc_limousine_job_contacts PRIMARY KEY DEFAULT NEWID(),
        account_id UNIQUEIDENTIFIER NOT NULL,
        contact_type NVARCHAR(20) NOT NULL
          CONSTRAINT CK_fc_limousine_job_contacts_type CHECK (contact_type IN ('BOOKED_BY', 'PASSENGER')),
        full_name NVARCHAR(200) NOT NULL,
        normalized_name NVARCHAR(200) NOT NULL,
        phone NVARCHAR(30) NULL,
        email NVARCHAR(255) NULL,
        created_by INT NULL,
        created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_job_contacts_created_at DEFAULT GETDATE(),
        CONSTRAINT FK_fc_limousine_job_contacts_account FOREIGN KEY (account_id)
          REFERENCES dbo.Limousine(id) ON DELETE CASCADE,
        CONSTRAINT UQ_fc_limousine_job_contacts_account_type_name
          UNIQUE (account_id, contact_type, normalized_name)
      );
    END
  `);
  console.log('fc_limousine_job_contacts table ready.');
  await pool.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
