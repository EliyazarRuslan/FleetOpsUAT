// Global teardown for the condition E2E flow: stop the dev server, purge the run.
import { getPool, getReadPool } from '../src/lib/db';
import * as fx from './db/conditionFixtures';
import { enabled, readState } from './condition.state';

export default async function globalTeardown(): Promise<void> {
  if (!enabled()) return;
  const state = readState();
  if (!state) return;
  if (state.serverPid) {
    try {
      process.kill(-state.serverPid, 'SIGTERM'); // whole process group (next spawns workers)
    } catch (e) {
      console.error('[condition-e2e] could not stop dev server', state.serverPid, e);
    }
  }
  await new Promise((r) => setTimeout(r, 1_500)); // fire-and-forget audit rows
  const left = await fx.purgeConditionRows(fx.condRunPrefix(state.run));
  console.info('[condition-e2e] leftovers after purge:', JSON.stringify(left));
  await Promise.all([(await getPool()).close(), (await getReadPool()).close()]).catch(() => {});
}
