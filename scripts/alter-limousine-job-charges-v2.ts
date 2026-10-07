/**
 * Idempotent migration (v2) of dbo.fc_limousine_job_charges:
 *   - description NVARCHAR(200) → NVARCHAR(2000), so a charge line can carry a
 *     multi-line description (one chauffeur time span per line);
 *   - charge_type CHECK gains 'CHAUFFEUR' (Chauffeur-Only Service lines, kept
 *     apart from the Disposal base fare).
 * Existing rows are untouched. Each step only runs when still needed.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/alter-limousine-job-charges-v2.ts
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
      SELECT 1 FROM sys.columns
      WHERE object_id = OBJECT_ID('dbo.fc_limousine_job_charges') AND name = 'description' AND max_length <> -1 AND max_length < 4000
    )
      ALTER TABLE dbo.fc_limousine_job_charges ALTER COLUMN description NVARCHAR(2000) NULL;
  `);
  await pool.request().query(`
    IF EXISTS (
      SELECT 1 FROM sys.check_constraints
      WHERE name = 'CK_fc_limousine_job_charges_type'
        AND parent_object_id = OBJECT_ID('dbo.fc_limousine_job_charges')
        AND definition NOT LIKE '%CHAUFFEUR%'
    )
    BEGIN
      ALTER TABLE dbo.fc_limousine_job_charges DROP CONSTRAINT CK_fc_limousine_job_charges_type;
      ALTER TABLE dbo.fc_limousine_job_charges ADD CONSTRAINT CK_fc_limousine_job_charges_type CHECK (charge_type IN (
        'BASE_FARE', 'CHAUFFEUR', 'ADDITIONAL_HOURS', 'WAITING_TIME', 'MIDNIGHT_SURCHARGE',
        'EXTRA_STOP', 'PARKING', 'ERP_TOLL', 'OTHER'));
    END
  `);
  console.log('fc_limousine_job_charges v2 ready (description NVARCHAR(2000), CHAUFFEUR charge type).');
  await pool.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
