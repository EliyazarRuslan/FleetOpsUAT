// Standalone, idempotent cleanup of every pre-open E2E row (users and vehicles
// `e2e-poc-…` and everything created as them or on their plates: vouchers,
// conditions, pre-open checks / actions / events, workshop jobs, rental events,
// register rows, audit rows) plus the E2E upload folders — for runs
// interrupted before their own teardown (machine slept, hard kill).
// `preopen.enforcement` (global, shared with UAT): put back from the last run's
// state file, before the purge, but only when that run was its last writer
// (enforcementCleanup); otherwise it is left as is and printed — check
// Settings → Pre-Open QC.
// Run from the worktree root:  node_modules/.bin/tsx e2e/db/preopenCleanup.ts
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });

async function restoreEnforcement(): Promise<void> {
  const fx = await import('./preopenFixtures');
  const { enforcementCleanup, readState } = await import('../preopen.state');
  const current = await fx.readEnforcement();
  const plan = enforcementCleanup(readState(), current);
  if (plan.kind === 'restore') {
    await fx.restoreEnforcement(plan.prior);
    console.info('preopen.enforcement restored to:', plan.prior?.value ?? '(no row — reads as warn)');
    return;
  }
  console.info(`preopen.enforcement left at ${current?.value ?? '(no row — warn)'} (${plan.reason}); check Settings → Pre-Open QC`);
}

async function main() {
  const { assertDevDatabase, countPreopenRows, purgePreopenRows, POC_PREFIX } = await import('./preopenFixtures');
  assertDevDatabase();
  await restoreEnforcement();
  console.info('before:', await countPreopenRows(POC_PREFIX));
  console.info('after: ', await purgePreopenRows(POC_PREFIX));
  const { getPool, getReadPool } = await import('../../src/lib/db');
  await Promise.all([(await getPool()).close(), (await getReadPool()).close()]);
}
main().catch((e) => { console.error(e); process.exit(1); });
