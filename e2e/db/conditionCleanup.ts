// Standalone, idempotent cleanup of every vehicle-condition E2E row (mobile
// users `e2e-cond-…` and everything created as them: vouchers, conditions,
// marks, photos, audit rows) plus the E2E uploads folder — for runs
// interrupted before their own teardown (machine slept, Ctrl-C).
// Run from the worktree root:  node_modules/.bin/tsx e2e/db/conditionCleanup.ts
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });

async function main() {
  const { assertDevDatabase, countConditionRows, purgeConditionRows, COND_PREFIX } = await import('./conditionFixtures');
  assertDevDatabase();
  console.log('before:', await countConditionRows(COND_PREFIX));
  console.log('after: ', await purgeConditionRows(COND_PREFIX));
  const { getPool, getReadPool } = await import('../../src/lib/db');
  await Promise.all([(await getPool()).close(), (await getReadPool()).close()]);
}
main().catch((e) => { console.error(e); process.exit(1); });
