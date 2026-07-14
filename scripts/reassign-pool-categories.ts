/**
 * One-off (re-runnable) data fix: split the Replacement Pool's grouping into
 * two fields, sourced from the ops workbook "Replacement Pool" sheet:
 *
 *   allocation — vehicle-type code from column A (PV BMPV, CV BVan, EV PV, …),
 *                a plain display field.
 *   category   — the section band the vehicle sits under: one of the six
 *                customer-standby bands (Electric vehicle, BAT Standby or
 *                below 5 years, Aetos Standby, Apro Standby, Hilti Van
 *                Standby, City Fac Standby Van) or 'Permanent Replacement
 *                Pool' for the top/main fleet. The pool table groups by this.
 *
 * Adds the fc_replacement_pool.category column if missing, then restores
 * allocation and sets category per plate from
 * scripts/data/pool-category-map.json (plate → {allocation, category}),
 * parsed from the sheet with explicit band headers (no blank-row reset — the
 * commercial-vehicle rows below "City Fac Standby Van" belong to that band).
 * Old vehicle-type managed categories are removed so Move to… lists only the
 * seven real categories.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/reassign-pool-categories.ts
 */
import fs from 'node:fs';
import path from 'node:path';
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

const OLD_VEHICLE_TYPE_CATEGORIES = [
  'CV BVan', 'CV L200', 'CV Lorry', 'CV PC', 'CV SVan', 'EV PV',
  'PV 1.6L', 'PV 2L', 'PV BConti', 'PV BMPV', 'PV Conti', 'PV SMPV', 'PV SUV',
];

interface Entry { allocation: string | null; category: string }

async function run() {
  const map: Record<string, Entry> = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'data', 'pool-category-map.json'), 'utf8'),
  );
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));

  await pool.request().batch(
    "IF COL_LENGTH('fc_replacement_pool','category') IS NULL ALTER TABLE fc_replacement_pool ADD category NVARCHAR(60) NULL;",
  );

  const rows = (await pool.request().query('SELECT id, vehicle FROM fc_replacement_pool')).recordset as Array<{ id: string; vehicle: string | null }>;
  let updated = 0;
  for (const r of rows) {
    const plate = String(r.vehicle ?? '').trim().toUpperCase();
    const e = map[plate];
    await pool.request()
      .input('id', sql.NVarChar(100), r.id)
      .input('a', sql.NVarChar(60), e?.allocation ?? null)
      .input('c', sql.NVarChar(60), e?.category ?? 'Permanent Replacement Pool')
      .query('UPDATE fc_replacement_pool SET allocation = @a, category = @c, updated_at = GETDATE() WHERE id = @id');
    updated++;
  }
  console.log(`Reallocated ${updated} pool vehicles (allocation + category).`);

  for (const name of OLD_VEHICLE_TYPE_CATEGORIES) {
    await pool.request()
      .input('n', sql.NVarChar(60), name)
      .query("DELETE FROM fc_pool_categories WHERE scope='pool' AND name = @n");
  }
  console.log('Removed old vehicle-type categories.');

  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
