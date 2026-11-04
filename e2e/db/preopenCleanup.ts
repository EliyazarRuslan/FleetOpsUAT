// Standalone, idempotent cleanup of every pre-open E2E row (users and vehicles
// `e2e-poc-…` and everything created as them or on their plates: vouchers,
// conditions, pre-open checks / actions / events, workshop jobs, rental events,
// register rows, audit rows) plus the E2E upload folders — for runs
// interrupted before their own teardown (machine slept, Ctrl-C).
// It does NOT restore `preopen.enforcement`: check Settings → Pre-open QC after
// an interrupted run (the teardown restores it from the run's state file).
// Run from the worktree root:  node_modules/.bin/tsx e2e/db/preopenCleanup.ts
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });

async function main() {
  const { assertDevDatabase, countPreopenRows, purgePreopenRows, POC_PREFIX } = await import('./preopenFixtures');
  assertDevDatabase();
  console.info('before:', await countPreopenRows(POC_PREFIX));
  console.info('after: ', await purgePreopenRows(POC_PREFIX));
  const { getPool, getReadPool } = await import('../../src/lib/db');
  await Promise.all([(await getPool()).close(), (await getReadPool()).close()]);
}
main().catch((e) => { console.error(e); process.exit(1); });
