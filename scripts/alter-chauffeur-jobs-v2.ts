/**
 * Idempotent migration (v2) of dbo.fc_chauffeur_jobs — the account and the
 * customer on a chauffeur job:
 *   account_id     NVARCHAR(50)   the Limousine account (dbo.Limousine.id)
 *   account_name   NVARCHAR(200)  its display name when chosen ("Jane Tan (Acme)")
 *   customer_name  NVARCHAR(200)  the customer on the day
 *   customer_phone NVARCHAR(30)
 * All NULLable (existing rows have none). Each column is only added if missing.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/alter-chauffeur-jobs-v2.ts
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
  ['account_id', 'NVARCHAR(50)'],
  ['account_name', 'NVARCHAR(200)'],
  ['customer_name', 'NVARCHAR(200)'],
  ['customer_phone', 'NVARCHAR(30)'],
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
  console.log('fc_chauffeur_jobs v2 ready (account + customer).');
  await pool.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
