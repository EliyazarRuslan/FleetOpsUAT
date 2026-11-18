/**
 * Idempotent: what a Farm-Out limousine job costs us — the subcon's price,
 * calculated from Rates → Subcon Rates when the job is created. One row per
 * cost line of a bookings row; SGD DECIMAL(12,2). Deleting the job deletes its
 * cost lines (DELETE /api/bookings/[id], same transaction).
 *
 * Run only with explicit approval against the configured database:
 *   DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-job-subcon-costs-table.ts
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
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const pool = await sql.connect(parseUrl(databaseUrl));
  try {
    await pool.request().query(`
      IF OBJECT_ID('dbo.fc_limousine_job_subcon_costs', 'U') IS NULL
      BEGIN
        CREATE TABLE dbo.fc_limousine_job_subcon_costs (
          id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_fc_limousine_job_subcon_costs PRIMARY KEY DEFAULT NEWID(),
          -- No FK: bookings.id is not guaranteed to carry a key constraint (as fc_limousine_job_charges).
          booking_id UNIQUEIDENTIFIER NOT NULL,
          line_no INT NOT NULL,
          -- The subcon priced against; the name is kept so the cost still reads if the subcon is deleted.
          subcon_id UNIQUEIDENTIFIER NULL,
          subcon_name NVARCHAR(200) NOT NULL,
          charge_type NVARCHAR(30) NOT NULL
            CONSTRAINT CK_fc_limousine_job_subcon_costs_type CHECK (charge_type IN (
              'BASE_FARE', 'CHAUFFEUR', 'ADDITIONAL_ITEM', 'ADDITIONAL_HOURS', 'WAITING_TIME', 'MIDNIGHT_SURCHARGE',
              'EXTRA_STOP', 'PARKING', 'ERP_TOLL', 'OTHER')),
          description NVARCHAR(2000) NULL,
          amount DECIMAL(12, 2) NOT NULL CONSTRAINT CK_fc_limousine_job_subcon_costs_amount CHECK (amount >= 0),
          created_by INT NULL,
          created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_job_subcon_costs_created_at DEFAULT GETDATE(),
          CONSTRAINT UQ_fc_limousine_job_subcon_costs_line UNIQUE (booking_id, line_no)
        );
      END
    `);
    console.log('fc_limousine_job_subcon_costs table ready.');
  } finally {
    await pool.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
