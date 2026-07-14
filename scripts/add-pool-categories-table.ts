/**
 * Idempotent migration: create fc_pool_categories and seed it.
 *
 * Managed list of Replacement Pool category (allocation) names — the bands the
 * pool table groups by. Seeded from the vehicle-type allocations already in
 * fc_replacement_pool PLUS the customer-standby bands from the ops workbook
 * (Electric vehicle, BAT Standby or below 5 years, Aetos Standby, ...).
 * Having a managed list lets users create an empty category before assigning
 * vehicles, and delete ones they no longer use.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-pool-categories-table.ts
 */
import sql from 'mssql';

function parseUrl(url: string): sql.config {
  const m = url.match(/^sqlserver:\/\/([^:]+):(\d+);(.+)$/);
  if (!m) throw new Error('Bad DATABASE_URL');
  const [, server, portStr, paramStr] = m;
  const params = Object.fromEntries(
    paramStr.split(';').filter(Boolean).map((kv) => {
      const i = kv.indexOf('=');
      return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
    }),
  );
  return {
    server, port: Number(portStr), database: params.database,
    user: params.user, password: params.password,
    options: {
      encrypt: params.encrypt !== 'false',
      trustServerCertificate: params.trustServerCertificate === 'true',
      enableArithAbort: true,
    },
    requestTimeout: 120_000,
  } satisfies sql.config;
}

// Customer-standby bands from the workbook (kept verbatim as canonical names).
const WORKBOOK_STANDBY_BANDS = [
  'Electric vehicle',
  'BAT Standby or below 5 years',
  'Aetos Standby',
  'Apro Standby',
  'Hilti Van Standby',
  'City Fac Standby Van',
];

async function run() {
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));

  await pool.request().query(`
    IF OBJECT_ID('fc_pool_categories', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_pool_categories (
        name NVARCHAR(60) NOT NULL PRIMARY KEY,
        sort_order INT NOT NULL DEFAULT 0,
        created_at DATETIME2 DEFAULT SYSUTCDATETIME()
      );
    END
  `);
  console.log('fc_pool_categories table ready.');

  // Seed: existing allocation values first, then the workbook standby bands.
  const existing = await pool.request()
    .query("SELECT DISTINCT allocation FROM fc_replacement_pool WHERE allocation IS NOT NULL AND allocation <> ''");
  const seed = [
    ...(existing.recordset as Array<{ allocation: string }>).map((r) => r.allocation),
    ...WORKBOOK_STANDBY_BANDS,
  ];
  // Preserve first-seen order for sort_order; dedupe case-insensitively.
  const seen = new Set<string>();
  let order = 0;
  for (const name of seed) {
    const key = name.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    await pool.request()
      .input('name', sql.NVarChar(60), name.trim())
      .input('order', sql.Int, order++)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM fc_pool_categories WHERE LOWER(name) = LOWER(@name))
          INSERT INTO fc_pool_categories (name, sort_order) VALUES (@name, @order);
      `);
  }
  console.log(`Seeded ${seen.size} categories.`);

  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
