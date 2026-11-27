/**
 * Idempotent migration (v3) of dbo.fc_chauffeur_jobs — In-House / Farm-Out:
 *   job_type    NVARCHAR(20)      'IN_HOUSE' | 'OUTSOURCE' (NULL = In-House, as before)
 *   subcon_id   UNIQUEIDENTIFIER  the Farm-Out subcon (dbo.fc_limousine_subcons.id)
 *   subcon_name NVARCHAR(200)     its name when chosen
 * All NULLable (existing rows have none). Each column is only added if missing.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/alter-chauffeur-jobs-v3.ts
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

const COLUMNS: [name: string, type: string][] = [
  ['job_type', 'NVARCHAR(20)'],
  ['subcon_id', 'UNIQUEIDENTIFIER'],
  ['subcon_name', 'NVARCHAR(200)'],
];

async function run() {
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));
  for (const [name, type] of COLUMNS) {
    // Names and types come from the constant above — never from input.
    await pool.request().query(`
      IF COL_LENGTH('dbo.fc_chauffeur_jobs', '${name}') IS NULL
        ALTER TABLE dbo.fc_chauffeur_jobs ADD ${name} ${type} NULL;
    `);
    console.log(`  ${name} ${type}`);
  }
  await pool.request().query(`
    IF OBJECT_ID('dbo.CK_fc_chauffeur_jobs_job_type', 'C') IS NULL
      ALTER TABLE dbo.fc_chauffeur_jobs ADD CONSTRAINT CK_fc_chauffeur_jobs_job_type CHECK (job_type IS NULL OR job_type IN ('IN_HOUSE', 'OUTSOURCE'));
  `);
  console.log('fc_chauffeur_jobs v3 ready (In-House / Farm-Out).');
  await pool.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
