/**
 * Idempotent migration: the Limousine job-cancellation table behind Edit
 * Charges → Job cancellation. One row per cancelled limousine job (bookings
 * row) with the share of its charges still billed: 0, 50 or 100 percent.
 * No row = not cancelled. Deleting the job removes its row (DELETE
 * /api/bookings/[id], same batch as its charge lines).
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-job-cancellations-table.ts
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
    IF OBJECT_ID('dbo.fc_limousine_job_cancellations', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.fc_limousine_job_cancellations (
        booking_id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_fc_limousine_job_cancellations PRIMARY KEY,
        charge_percent INT NOT NULL CONSTRAINT CK_fc_limousine_job_cancellations_percent CHECK (charge_percent IN (0, 50, 100)),
        updated_by INT NULL,
        updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_job_cancellations_updated_at DEFAULT GETDATE()
      );
    END
  `);
  console.log('fc_limousine_job_cancellations table ready.');
  await pool.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
