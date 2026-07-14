/**
 * One-off (re-runnable) data fix: re-categorise the Replacement Pool from the
 * ops workbook. Every pool vehicle's allocation is set to its workbook band —
 * one of the six customer-standby bands (Electric vehicle, BAT Standby or
 * below 5 years, Aetos Standby, Apro Standby, Hilti Van Standby, City Fac
 * Standby Van) or, for the main pool, 'Permanent Replacement Pool'. The old
 * vehicle-type allocation bands (CV BVan, PV 2L, …) are then removed from the
 * managed category list.
 *
 * Plate→band map: scripts/data/pool-category-map.json (parsed from the
 * "Replacement Pool" sheet with blank-row band reset).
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

async function run() {
  const map: Record<string, string> = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'data', 'pool-category-map.json'), 'utf8'),
  );
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));

  const rows = (await pool.request().query('SELECT id, vehicle FROM fc_replacement_pool')).recordset as Array<{ id: string; vehicle: string | null }>;
  let updated = 0;
  for (const r of rows) {
    const plate = String(r.vehicle ?? '').trim().toUpperCase();
    const target = map[plate] ?? 'Permanent Replacement Pool';
    await pool.request()
      .input('id', sql.NVarChar(100), r.id)
      .input('a', sql.NVarChar(60), target)
      .query('UPDATE fc_replacement_pool SET allocation = @a, updated_at = GETDATE() WHERE id = @id');
    updated++;
  }
  console.log(`Reallocated ${updated} pool vehicles.`);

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
