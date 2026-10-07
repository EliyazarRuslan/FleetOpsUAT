/**
 * Idempotent migration (v3) of dbo.fc_limousine_job_charges: the charge_type
 * CHECK gains 'ADDITIONAL_ITEM' (booster / baby seats, outside-city-area lines,
 * calculated from Rates → General rates → Additional charges). Existing rows
 * are untouched; only runs while the constraint lacks the new type.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/alter-limousine-job-charges-v3.ts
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
    IF EXISTS (
      SELECT 1 FROM sys.check_constraints
      WHERE name = 'CK_fc_limousine_job_charges_type'
        AND parent_object_id = OBJECT_ID('dbo.fc_limousine_job_charges')
        AND definition NOT LIKE '%ADDITIONAL[_]ITEM%'
    )
    BEGIN
      ALTER TABLE dbo.fc_limousine_job_charges DROP CONSTRAINT CK_fc_limousine_job_charges_type;
      ALTER TABLE dbo.fc_limousine_job_charges ADD CONSTRAINT CK_fc_limousine_job_charges_type CHECK (charge_type IN (
        'BASE_FARE', 'CHAUFFEUR', 'ADDITIONAL_ITEM', 'ADDITIONAL_HOURS', 'WAITING_TIME', 'MIDNIGHT_SURCHARGE',
        'EXTRA_STOP', 'PARKING', 'ERP_TOLL', 'OTHER'));
    END
  `);
  console.log('fc_limousine_job_charges v3 ready (ADDITIONAL_ITEM charge type).');
  await pool.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
