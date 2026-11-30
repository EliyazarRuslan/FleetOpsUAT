/**
 * DESTRUCTIVE — deletes every detailing job created before a day, with all its
 * records, the breakdown cases raised from those jobs, and their uploaded
 * files (SharePoint files go to the site recycle bin). Vehicle status,
 * replacement events, call intakes and accident cases are only unlinked.
 * Logic + table list: src/server/maintenance/detailingPurge.ts.
 *
 * 1) Take a full database backup first.
 * 2) Dry run (default) — does the deletes inside a transaction, prints the
 *    counts, then ROLLS BACK. Nothing changes:
 *      npx tsx -r dotenv/config scripts/purge-detailing-jobs.ts --before 2026-11-30
 * 3) Real run — needs every flag; --confirm-db must equal the database name
 *    the dry run printed:
 *      npx tsx -r dotenv/config scripts/purge-detailing-jobs.ts --before 2026-11-30 \
 *        --execute --i-have-a-backup --confirm-db GBCR_Platform
 *
 * Uses the app's write connection (DB_* settings) and SharePoint settings
 * from the same .env the server runs with. Writes a JSON report next to it.
 */
import { writeFileSync } from 'node:fs';
import { getPool, sql } from '@/lib/db';
import { runDetailingPurge, type PurgeExecutor, type PurgeReport } from '@/server/maintenance/detailingPurge';
import { removeUpload } from '@/server/sharepoint/store';

function arg(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] ?? null : null;
}
const flag = (name: string) => process.argv.includes(name);

function printReport(report: PurgeReport, db: string): void {
  console.log(`\n[purge] database ${db} — jobs created before ${report.before}: ${report.jobs}`);
  for (const s of report.steps) {
    const rows = s.rows === null ? 'no such table' : String(s.rows);
    console.log(`  ${s.kind === 'unlink' ? 'unlink' : 'delete'}  ${s.table.padEnd(30)} ${rows}`);
  }
  const f = report.files;
  console.log(`  files   found ${f.found}, still used elsewhere ${f.keptInUse}, removed ${f.removed}, failed ${f.failed.length}`);
  console.log(report.committed ? '[purge] COMMITTED.' : '[purge] DRY RUN — rolled back, nothing changed.');
}

async function main(): Promise<void> {
  const before = arg('--before');
  if (!before) throw new Error('--before YYYY-MM-DD is required (jobs created before that day are deleted)');
  const execute = flag('--execute');

  const pool = await getPool();
  const db = String((await pool.request().query('SELECT DB_NAME() AS db')).recordset[0]?.db ?? '');
  if (execute) {
    if (!flag('--i-have-a-backup')) throw new Error('--execute needs --i-have-a-backup (take a full database backup first)');
    if (arg('--confirm-db') !== db) throw new Error(`--execute needs --confirm-db ${db} (the database this run is connected to)`);
  }

  const tx = new sql.Transaction(pool);
  await tx.begin();
  const exec: PurgeExecutor = {
    query: async (text, params) => {
      const request = new sql.Request(tx);
      if (params?.before) request.input('before', sql.NVarChar(10), params.before);
      return request.query(text);
    },
  };
  let finished = false;
  try {
    const report = await runDetailingPurge(exec, {
      before,
      execute,
      finish: async (how) => {
        finished = true;
        if (how === 'commit') await tx.commit();
        else await tx.rollback();
      },
      removeFile: removeUpload,
    });
    printReport(report, db);
    const out = `purge-detailing-jobs-${execute ? 'run' : 'dry'}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    writeFileSync(out, JSON.stringify({ db, ...report }, null, 2));
    console.log(`[purge] report written to ${out}`);
  } catch (error) {
    if (!finished) await tx.rollback().catch(() => undefined);
    throw error;
  } finally {
    await pool.close();
  }
}

main().catch((error: unknown) => {
  console.error('[purge] FAILED — nothing was committed unless "COMMITTED" was printed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
