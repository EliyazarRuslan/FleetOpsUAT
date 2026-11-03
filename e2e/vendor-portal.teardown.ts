// Global teardown for the vendor E2E flow: stop the dev server, purge fixtures.
import { getPool, getReadPool } from '../src/lib/db';
import * as fx from './db/fixtures';
import { enabled, readState } from './vendor-portal.state';

export default async function globalTeardown(): Promise<void> {
  if (!enabled()) return;
  const state = readState();
  if (!state) return;
  if (state.serverPid) {
    try {
      process.kill(-state.serverPid, 'SIGTERM'); // whole process group (next spawns workers)
    } catch (e) {
      console.error('[vendor-e2e] could not stop dev server', state.serverPid, e);
    }
  }
  const left = await fx.purge(fx.runPrefix(state.run));
  console.info('[vendor-e2e] leftovers after purge:', JSON.stringify(left));
  await Promise.all([(await getPool()).close(), (await getReadPool()).close()]).catch(() => {});
}
