/**
 * Read-only probe for the Maximo work-order sync. Writes nothing anywhere.
 * Reads Fabric (asset table) and the FleetOps read pool (fc_fleet_listing).
 *
 *   npx tsx scripts/maximo-asset-probe.ts --plate SXX1234A   resolution, or the hold reason
 *   npx tsx scripts/maximo-asset-probe.ts --summary          counts of one / none / several matches,
 *                                                            plus the first 20 plates of "none" and "several"
 */
const SAMPLE = 20;

function argValue(flag: string): string | null {
  const i = process.argv.indexOf(flag);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : null;
}

async function probePlate(plate: string) {
  const { resolveFabricAsset } = await import('../src/server/maximo/fabric');
  const { HeldError } = await import('../src/lib/maximo/errors');
  try {
    console.log(JSON.stringify(await resolveFabricAsset(plate), null, 2));
  } catch (e) {
    if (e instanceof HeldError) console.log(`HELD ${e.code}: ${e.message}`);
    else throw e;
  }
}

async function summary() {
  const { getReadPool } = await import('../src/lib/db');
  const { resolveFabricAsset } = await import('../src/server/maximo/fabric');
  const { HeldError } = await import('../src/lib/maximo/errors');
  const pool = await getReadPool();
  const rows = (await pool.request().query(
    `SELECT DISTINCT vehicle_no FROM fc_fleet_listing WHERE vehicle_no IS NOT NULL AND LTRIM(RTRIM(vehicle_no)) <> ''`,
  )).recordset as Array<{ vehicle_no: string }>;
  let one = 0;
  const none: string[] = [];
  const several: string[] = [];
  for (const { vehicle_no } of rows) {
    try {
      await resolveFabricAsset(vehicle_no);
      one += 1;
    } catch (e) {
      if (!(e instanceof HeldError)) throw e;
      if (e.code === 'ASSET_AMBIGUOUS') several.push(vehicle_no);
      else if (e.code === 'ASSET_NOT_FOUND') none.push(vehicle_no);
    }
  }
  console.log(`plates: ${rows.length}  one: ${one}  none: ${none.length}  several: ${several.length}`);
  console.log(`none (first ${SAMPLE}): ${none.slice(0, SAMPLE).join(', ')}`);
  console.log(`several (first ${SAMPLE}): ${several.slice(0, SAMPLE).join(', ')}`);
}

async function main() {
  const dotenv = (await import('dotenv')).default;
  dotenv.config({ path: '.env.local' });
  dotenv.config({ path: '.env' });
  const plate = argValue('--plate');
  if (plate) return probePlate(plate);
  if (process.argv.includes('--summary')) return summary();
  console.log('Usage: --plate SXX1234A | --summary');
}
main().then(() => process.exit(0)).catch((e) => { console.error('[probe] failed:', e); process.exit(1); });
