/**
 * Idempotent migration: create the Limousine ride-charges table behind the
 * Jobs → Charges tab. One row per charge line of a limousine job (a bookings
 * row). Amounts are SGD DECIMAL(12,2). Deleting the job deletes its charges
 * (done by DELETE /api/bookings/[id], in the same transaction).
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-job-charges-table.ts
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
    IF OBJECT_ID('dbo.fc_limousine_job_charges', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.fc_limousine_job_charges (
        id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_fc_limousine_job_charges PRIMARY KEY DEFAULT NEWID(),
        -- No FK: bookings.id is not guaranteed to carry a key constraint. The
        -- job DELETE route removes a job's charges in the same transaction.
        booking_id UNIQUEIDENTIFIER NOT NULL,
        line_no INT NOT NULL,
        charge_type NVARCHAR(30) NOT NULL
          CONSTRAINT CK_fc_limousine_job_charges_type CHECK (charge_type IN (
            'BASE_FARE', 'CHAUFFEUR', 'ADDITIONAL_ITEM', 'ADDITIONAL_HOURS', 'WAITING_TIME', 'MIDNIGHT_SURCHARGE',
            'EXTRA_STOP', 'PARKING', 'ERP_TOLL', 'OTHER')),
        description NVARCHAR(2000) NULL,  -- multi-line (see alter-limousine-job-charges-v2.ts)
        amount DECIMAL(12, 2) NOT NULL CONSTRAINT CK_fc_limousine_job_charges_amount CHECK (amount >= 0),
        created_by INT NULL,
        created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_job_charges_created_at DEFAULT GETDATE(),
        CONSTRAINT UQ_fc_limousine_job_charges_line UNIQUE (booking_id, line_no)
      );
    END
  `);
  console.log('fc_limousine_job_charges table ready.');
  await pool.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
