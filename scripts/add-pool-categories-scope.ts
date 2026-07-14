/**
 * Idempotent migration: make fc_pool_categories scope-aware and (re)seed.
 *
 * Adds a `scope` column so the same managed-category machinery serves the
 * Replacement Pool (scope 'pool', grouped by allocation) AND the availability
 * tabs (scope AVAILABLE / LOUST / CLOSE_RENTAL, grouped by category). PK
 * becomes (scope, name). Seeds:
 *   - pool: the 7 user-requested categories first, then existing allocations
 *   - each availability tab: its existing category values
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-pool-categories-scope.ts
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

// The 7 pool categories the user wants leading the default order.
const POOL_LEAD = [
  'Permanent Replacement Pool',
  'Electric vehicle',
  'BAT Standby or below 5 years',
  'Aetos Standby',
  'Apro Standby',
  'Hilti Van Standby',
  'City Fac Standby Van',
];

async function run() {
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));

  // 1. Add scope column + composite PK (scope, name).
  await pool.request().batch(`
    IF COL_LENGTH('fc_pool_categories', 'scope') IS NULL
    BEGIN
      ALTER TABLE fc_pool_categories ADD scope NVARCHAR(20) NOT NULL CONSTRAINT DF_fc_pool_categories_scope DEFAULT 'pool';
    END
  `);
  await pool.request().batch(`
    IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'PK__fc_pool_' OR parent_object_id = OBJECT_ID('fc_pool_categories') AND type = 'PK')
    BEGIN
      DECLARE @pk NVARCHAR(200) = (SELECT name FROM sys.key_constraints WHERE parent_object_id = OBJECT_ID('fc_pool_categories') AND type = 'PK');
      IF @pk IS NOT NULL EXEC('ALTER TABLE fc_pool_categories DROP CONSTRAINT [' + @pk + ']');
    END
    IF NOT EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'PK_fc_pool_categories_scope_name')
      ALTER TABLE fc_pool_categories ADD CONSTRAINT PK_fc_pool_categories_scope_name PRIMARY KEY (scope, name);
  `);
  console.log('scope column + composite PK ready.');

  // 2. Seed pool lead categories (create missing, reorder all so the 7 lead).
  for (const name of POOL_LEAD) {
    await pool.request()
      .input('name', sql.NVarChar(60), name)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM fc_pool_categories WHERE scope='pool' AND LOWER(name)=LOWER(@name))
          INSERT INTO fc_pool_categories (scope, name, sort_order) VALUES ('pool', @name, 0);
      `);
  }
  // Reorder pool: lead 7 first (0..6), everything else after by name.
  const poolRows = await pool.request().query("SELECT name FROM fc_pool_categories WHERE scope='pool'");
  const lead = POOL_LEAD.map((n) => n.toLowerCase());
  const names = (poolRows.recordset as Array<{ name: string }>).map((r) => r.name);
  const rest = names.filter((n) => !lead.includes(n.toLowerCase())).sort((a, b) => a.localeCompare(b));
  const ordered = [...POOL_LEAD.filter((n) => names.some((x) => x.toLowerCase() === n.toLowerCase())), ...rest];
  let o = 0;
  for (const name of ordered) {
    await pool.request()
      .input('name', sql.NVarChar(60), name)
      .input('o', sql.Int, o++)
      .query("UPDATE fc_pool_categories SET sort_order=@o WHERE scope='pool' AND name=@name");
  }
  console.log(`pool: ${ordered.length} categories ordered (7 requested leading).`);

  // 3. Seed availability scopes from existing category values.
  const avail = await pool.request().query(`
    SELECT source_tab, category FROM fc_vehicle_availability
    WHERE category IS NOT NULL AND category <> '' AND source_tab IN ('AVAILABLE','LOUST','CLOSE_RENTAL')
    GROUP BY source_tab, category
  `);
  const byScope = new Map<string, string[]>();
  for (const r of avail.recordset as Array<{ source_tab: string; category: string }>) {
    const list = byScope.get(r.source_tab) ?? [];
    list.push(r.category);
    byScope.set(r.source_tab, list);
  }
  for (const [scope, cats] of byScope) {
    let so = 0;
    for (const name of cats.sort((a, b) => a.localeCompare(b))) {
      await pool.request()
        .input('scope', sql.NVarChar(20), scope)
        .input('name', sql.NVarChar(60), name)
        .input('o', sql.Int, so++)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM fc_pool_categories WHERE scope=@scope AND LOWER(name)=LOWER(@name))
            INSERT INTO fc_pool_categories (scope, name, sort_order) VALUES (@scope, @name, @o);
        `);
    }
    console.log(`${scope}: seeded ${cats.length} categories.`);
  }

  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
