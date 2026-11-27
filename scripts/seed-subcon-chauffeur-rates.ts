/**
 * Sets every subcon's Chauffeur Hourly Rates (Rates → Subcon Rates → Chauffeur
 * Hourly Rates): 0700 – 2259hrs S$35, 2300 – 0659hrs S$40, Weekends & Public
 * Holidays S$45 per hour. The rest of each sheet is kept; each change is
 * written to the Rate Log. Dry run by default — pass --apply to save.
 * Refuses to run unless connected to GBCR_Platform on GBWH03V.
 *
 *   $env:DOTENV_CONFIG_PATH='.env.local'; npx tsx -r dotenv/config scripts/seed-subcon-chauffeur-rates.ts [--apply]
 */
import { getPool, sql } from '../src/lib/db';
import type { ChauffeurRates } from '../src/lib/limousineRates';
import { CHAUFFEUR_LOG_FIELDS, diffCells } from '../src/lib/limousineRateLog';
import { readSubconRateValues, replaceSubconRateValues } from '../src/server/limousineAccountMasterRates';
import { writeRateChanges } from '../src/server/limousineRateLog';

const RATES: ChauffeurRates = { CHAUFFEUR_DAY: '35.00', CHAUFFEUR_NIGHT: '40.00', CHAUFFEUR_WEEKEND_PH: '45.00' };
const APPLY = process.argv.includes('--apply');
const ACTOR = { userId: null, email: '', fullName: 'Setup script (subcon chauffeur rates)' };

async function run() {
  const pool = await getPool();
  const target = await pool.request().query<{ db: string; server: string }>(`SELECT DB_NAME() AS db, CAST(SERVERPROPERTY('MachineName') AS NVARCHAR(128)) AS server`);
  const { db, server } = target.recordset[0] ?? {};
  if (db !== 'GBCR_Platform' || !server?.toUpperCase().startsWith('GBWH03V')) throw new Error(`Refusing to run on ${server ?? '?'}/${db ?? '?'}`);

  const subcons = await pool.request().query<{ id: string; name: string }>('SELECT CAST(id AS VARCHAR(36)) AS id, name FROM dbo.fc_limousine_subcons ORDER BY name');
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    for (const subcon of subcons.recordset) {
      const before = await readSubconRateValues(new sql.Request(tx), subcon.id);
      const changes = diffCells(['Subcon Rates', subcon.name, 'Chauffeur Hourly Rates'], before.chauffeur, RATES, CHAUFFEUR_LOG_FIELDS);
      console.log(`${subcon.name}: ${changes.length ? changes.map((c) => `${c.path.split(' - ').pop()} ${c.oldValue || 'not set'} → ${c.newValue}`).join('; ') : 'already set'}`);
      if (!changes.length) continue;
      await replaceSubconRateValues(tx, subcon.id, { ...before, chauffeur: RATES });
      await writeRateChanges(tx, ACTOR, 'SUBCON', changes);
    }
    if (APPLY) { await tx.commit(); console.log('Saved.'); }
    else { await tx.rollback(); console.log('Dry run — nothing saved. Pass --apply to save.'); }
  } catch (error) {
    await tx.rollback().catch(() => undefined);
    throw error;
  } finally {
    await pool.close();
  }
}

run().then(() => process.exit(0)).catch((error) => { console.error(error); process.exit(1); });
