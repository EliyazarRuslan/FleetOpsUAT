/**
 * Idempotent migration: indexes for the top-bar global record search
 * (GET /api/search). Exact and prefix matches on job refs, Pitstop order
 * numbers and customer code/name become index seeks. The feature works
 * without them (every query is TOP-capped) — they only matter for speed.
 *
 * Every CREATE is guarded, so re-running is a no-op:
 *   - missing table                          → reported, skipped
 *   - index name already present             → reported, skipped
 *   - a key column missing or (N)VARCHAR(MAX) → reported, skipped (MAX can't be a key)
 *   - key columns wider than 1700 bytes      → reported, skipped (inserts could fail)
 * Failures are reported, never fatal.
 *
 * Already present and NOT re-declared: vehicles.vehicle_number (Prisma
 * @unique) and fc_runner_tokens.ix_runner_tokens_job_ref.
 *
 * All indexes are plain (no filtered indexes). A filtered index makes every
 * INSERT/UPDATE/DELETE on its table fail unless the session has the required
 * SET options (QUOTED_IDENTIFIER, ANSI_NULLS, …) on — too risky for tables
 * written by many code paths and imports.
 *
 * Operational notes:
 *   - NEEDS EXPLICIT SIGN-OFF before it is run anywhere (AGENTS.md "Migrations").
 *   - Run OFF-HOURS: an offline CREATE INDEX locks the table against writes
 *     for the duration of the build.
 *   - `WITH (ONLINE = ON)` avoids that lock but is Enterprise-edition only
 *     (SERVERPROPERTY('EngineEdition') = 3). This script does not add it; on
 *     Enterprise, add it by hand after confirming the edition.
 *
 *   DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-global-search-indexes.ts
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
    requestTimeout: 300_000,
  } satisfies sql.config;
}

interface IndexSpec {
  table: string;
  name: string;
  /** Key columns — checked for existence, MAX type and the 1700-byte limit. */
  keys: string[];
  /** INCLUDE tail, appended verbatim (constants only). No WHERE filters. */
  tail?: string;
}

const INDEXES: IndexSpec[] = [
  { table: 'fc_detailing_jobs', name: 'IX_fc_detailing_jobs_detail_id', keys: ['detail_id'],
    tail: 'INCLUDE (job_date, status, time_slot, vehicle_number)' },
  { table: 'fc_detailing_jobs', name: 'IX_fc_detailing_jobs_pitstop_order', keys: ['pitstop_order_id'] },
  { table: 'fc_customers', name: 'IX_fc_customers_customer_code', keys: ['customer_code'],
    tail: 'INCLUDE (customer_name, agreement_count)' },
  { table: 'fc_customers', name: 'IX_fc_customers_customer_name', keys: ['customer_name'],
    tail: 'INCLUDE (customer_code, agreement_count)' },
  // Re-declared: a no-op where add-vehicle-history-indexes.ts already ran.
  { table: 'fc_fleet_listing', name: 'IX_fc_fleet_listing_vehicle_no', keys: ['vehicle_no'] },
  { table: 'fc_detailing_jobs', name: 'IX_fc_detailing_jobs_vehicle', keys: ['vehicle_number'] },
];

/** SQL Server's nonclustered index key limit, in bytes. */
const MAX_KEY_BYTES = 1700;

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

async function ensureIndex(pool: sql.ConnectionPool, spec: IndexSpec): Promise<string> {
  const { table, name, keys, tail = '' } = spec;
  for (const id of [table, name, ...keys]) {
    if (!IDENT.test(id)) throw new Error(`bad identifier ${id}`);
  }

  const tableCheck = await pool.request()
    .input('table', sql.NVarChar(128), table)
    .input('name', sql.NVarChar(128), name)
    .query<{ has_table: number; has_index: number }>(`
      SELECT CASE WHEN OBJECT_ID(@table, 'U') IS NULL THEN 0 ELSE 1 END AS has_table,
             CASE WHEN EXISTS (SELECT 1 FROM sys.indexes WHERE name = @name AND object_id = OBJECT_ID(@table))
                  THEN 1 ELSE 0 END AS has_index
    `);
  const { has_table, has_index } = tableCheck.recordset[0] ?? { has_table: 0, has_index: 0 };
  if (!has_table) return 'missing-table';
  if (has_index) return 'exists';

  const cols = await pool.request()
    .input('table', sql.NVarChar(128), table)
    .query<{ name: string; max_length: number }>(
      'SELECT name, max_length FROM sys.columns WHERE object_id = OBJECT_ID(@table)',
    );
  const byName = new Map(cols.recordset.map((c) => [c.name.toLowerCase(), c.max_length]));
  let bytes = 0;
  for (const key of keys) {
    const len = byName.get(key.toLowerCase());
    if (len === undefined) return `missing-column ${key}`;
    if (len === -1) return `skipped: ${key} is (N)VARCHAR(MAX)`;
    bytes += len;
  }
  if (bytes > MAX_KEY_BYTES) return `skipped: key is ${bytes} bytes (> ${MAX_KEY_BYTES})`;

  await pool.request().query(`CREATE INDEX ${name} ON ${table} (${keys.join(', ')}) ${tail};`);
  return 'created';
}

async function run() {
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));

  for (const spec of INDEXES) {
    try {
      const outcome = await ensureIndex(pool, spec);
      const mark = outcome === 'created' ? '+' : outcome === 'exists' ? '=' : '!';
      console.log(`${mark} ${spec.table}.${spec.name} — ${outcome}`);
    } catch (err) {
      console.error(`! ${spec.table}.${spec.name} — failed:`, err instanceof Error ? err.message : err);
    }
  }

  await pool.close();
  console.log('Done. (+ created, = already existed, ! skipped/failed)');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
