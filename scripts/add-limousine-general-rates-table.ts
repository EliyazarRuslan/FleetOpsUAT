/**
 * Idempotent migration: the Limousine "General rates" table (Rates → General
 * rates) — one row per rate key, DECIMAL(12,2) (SGD, or hours for *_MIN_HOURS).
 * Seeds the Chauffeur-Only Service hourly rates and the Malaysia Disposal
 * table; an existing amount is never overwritten on re-run.
 *
 *   CHAUFFEUR_DAY          0700 – 2259hrs (weekdays)          S$45 / hour
 *   CHAUFFEUR_NIGHT        2300 – 0659hrs (weekdays)          S$55 / hour
 *   CHAUFFEUR_WEEKEND_PH   Weekends & Public Holidays (all day) S$80 / hour
 *
 * Public holidays come from fc_public_holidays (Admin → Public Holidays).
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-general-rates-table.ts
 */
import sql from 'mssql';

const RATES: [key: string, amount: number][] = [
  ['CHAUFFEUR_DAY', 45],
  ['CHAUFFEUR_NIGHT', 55],
  ['CHAUFFEUR_WEEKEND_PH', 80],
  // Malaysia Disposal: minimum booking (hours) + S$ per hour, per destination.
  // "Others" has no fixed minimum (blank → the standard 3-hour Disposal minimum).
  ['MY_JOHOR_BAHRU_MIN_HOURS', 6], ['MY_JOHOR_BAHRU_RATE', 105],
  ['MY_MALACCA_MIN_HOURS', 10], ['MY_MALACCA_RATE', 105],
  ['MY_KUALA_LUMPUR_MIN_HOURS', 16], ['MY_KUALA_LUMPUR_RATE', 105],
  ['MY_OTHERS_RATE', 105],
];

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
    IF OBJECT_ID('dbo.fc_limousine_general_rates', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.fc_limousine_general_rates (
        rate_key NVARCHAR(40) NOT NULL CONSTRAINT PK_fc_limousine_general_rates PRIMARY KEY,
        amount DECIMAL(12, 2) NULL CONSTRAINT CK_fc_limousine_general_rates_amount CHECK (amount IS NULL OR amount >= 0),
        updated_by INT NULL,
        updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_general_rates_updated_at DEFAULT GETDATE()
      );
    END
  `);
  for (const [key, amount] of RATES) {
    await pool.request()
      .input('key', sql.NVarChar(40), key)
      .input('amount', sql.Decimal(12, 2), amount)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.fc_limousine_general_rates WHERE rate_key = @key)
          INSERT INTO dbo.fc_limousine_general_rates (rate_key, amount) VALUES (@key, @amount);
        ELSE
          UPDATE dbo.fc_limousine_general_rates SET amount = @amount WHERE rate_key = @key AND amount IS NULL;
      `);
    console.log(`  ${key.padEnd(26)} ${key.endsWith('_MIN_HOURS') ? `${amount} hours` : `S$${amount}/hour`}`);
  }
  console.log('fc_limousine_general_rates table ready.');
  await pool.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
