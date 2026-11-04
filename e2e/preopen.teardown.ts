// Global teardown for the pre-open E2E flow: stop the dev server, put
// `preopen.enforcement` back (before the purge, so no setting row still names
// an E2E user), purge the run. DB calls happen only inside the function.
import { getPool, getReadPool } from '../src/lib/db';
import * as fx from './db/preopenFixtures';
import { enabled, readState } from './preopen.state';

export default async function globalTeardown(): Promise<void> {
  if (!enabled()) return;
  const state = readState();
  if (!state) return;
  if (state.serverPid) {
    try {
      process.kill(-state.serverPid, 'SIGTERM'); // whole process group (next spawns workers)
    } catch (e) {
      console.error('[preopen-e2e] could not stop dev server', state.serverPid, e);
    }
  }
  await new Promise((r) => setTimeout(r, 1_500)); // fire-and-forget audit rows
  try {
    await fx.restoreEnforcement(state.priorEnforcement);
  } catch (e) {
    console.error('[preopen-e2e] could not restore preopen.enforcement — set it back in Settings', e);
  }
  const left = await fx.purgePreopenRows(fx.pocRunPrefix(state.run));
  console.info('[preopen-e2e] leftovers after purge:', JSON.stringify(left));
  await Promise.all([(await getPool()).close(), (await getReadPool()).close()]).catch(() => {});
}
