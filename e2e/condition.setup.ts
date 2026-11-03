// Global setup for the condition E2E flow: an E2E mobile user on the dev DB,
// then `next dev --webpack` from this worktree with condition capture on.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CONDITION_E2E_PORT } from './playwright.condition.config';
import * as fx from './db/conditionFixtures';
import { enabled, writeState } from './condition.state';

const ROOT = path.resolve(__dirname, '..');

async function waitForServer(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { redirect: 'manual' });
      if (res.status < 500) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 2_000));
  }
  throw new Error(`dev server did not answer ${url} within ${timeoutMs} ms`);
}

export default async function globalSetup(): Promise<void> {
  if (!enabled()) return;
  const started: { run?: string; pid?: number } = {};
  try {
    await setUp(started);
  } catch (error) {
    // Playwright skips globalTeardown when setup throws: clean up here.
    if (started.pid) {
      try { process.kill(-started.pid, 'SIGTERM'); } catch { /* already gone */ }
    }
    if (started.run) {
      await fx.purgeConditionRows(fx.condRunPrefix(started.run)).catch((e) => console.error('[condition-e2e] cleanup failed', e));
    }
    throw error;
  }
}

async function setUp(started: { run?: string; pid?: number }): Promise<void> {
  fx.assertDevDatabase();
  const run = fx.newRunId();
  started.run = run;
  const ccr = await fx.createMobileUser(run);
  const plate = await fx.freePlate();

  if (process.env.E2E_CONDITION_REUSE_SERVER === '1') {
    // Iterating on the spec: a dev server started by hand with the same env
    // (see docs/ops/vehicle-condition-rollout.md) is already on the port.
    writeState({ run, serverPid: null, serverLog: '', ccr, plate });
    await waitForServer(`http://localhost:${CONDITION_E2E_PORT}/m/login`, 30_000);
    return;
  }
  const serverLog = process.env.E2E_CONDITION_SERVER_LOG ?? path.join(ROOT, 'test-results', `condition-e2e-next-${run}.log`);
  fs.mkdirSync(path.dirname(serverLog), { recursive: true });
  fs.mkdirSync(fx.CONDITION_UPLOADS_ROOT, { recursive: true });
  const out = fs.openSync(serverLog, 'a');
  const child = spawn(path.join(ROOT, 'node_modules/.bin/next'), ['dev', '--webpack', '-p', String(CONDITION_E2E_PORT)], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', out, out],
    env: {
      ...process.env,
      VEHICLE_CONDITION_ENABLED: '1',
      NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED: '1', // inlined into the client bundle at dev-server start
      UPLOADS_ROOT: fx.CONDITION_UPLOADS_ROOT, // never public/uploads
      SHAREPOINT_ENABLED: '',
      SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '', // mailer off → "Email isn't set up"
      NEXT_TELEMETRY_DISABLED: '1',
    },
  });
  child.unref();
  started.pid = child.pid;
  writeState({ run, serverPid: child.pid ?? null, serverLog, ccr, plate });
  await waitForServer(`http://localhost:${CONDITION_E2E_PORT}/m/login`, 300_000);
  for (const p of ['/m/login', '/m/voucher-forms', '/m/voucher-forms/detail']) {
    await fetch(`http://localhost:${CONDITION_E2E_PORT}${p}`, { redirect: 'manual' }).catch(() => {});
  }
}
