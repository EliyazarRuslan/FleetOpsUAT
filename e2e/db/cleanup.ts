// Standalone, idempotent cleanup of every vendor-portal E2E row (prefix
// `e2e-vp-`), for runs interrupted before their own teardown.
// Run from the worktree root:  node_modules/.bin/tsx e2e/db/cleanup.ts
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });

async function main() {
  const { assertDevDatabase, countRows, purge, ID_PREFIX } = await import('./fixtures');
  assertDevDatabase();
  console.log('before:', await countRows(ID_PREFIX));
  console.log('after: ', await purge(ID_PREFIX));
  const { getPool, getReadPool } = await import('../../src/lib/db');
  await Promise.all([(await getPool()).close(), (await getReadPool()).close()]);
}
main().catch((e) => { console.error(e); process.exit(1); });
