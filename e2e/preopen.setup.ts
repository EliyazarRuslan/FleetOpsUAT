// Global setup for the pre-open E2E flow: E2E users, vehicles and one register
// row on the dev DB, a snapshot of `preopen.enforcement` (then `warn`), and a
// `next dev --webpack` from this worktree with pre-open + condition capture on.
// Every DB call happens inside globalSetup, never at import time.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { PREOPEN_E2E_BASE } from './playwright.preopen.config';
import * as fx from './db/preopenFixtures';
import { enabled, writeState, type PreopenE2EPlates, type PreopenE2EState } from './preopen.state';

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

interface Started { run?: string; pid?: number; prior?: fx.SettingSnapshot | null }

export default async function globalSetup(): Promise<void> {
  if (!enabled()) return;
  const started: Started = {};
  try {
    await setUp(started);
  } catch (error) {
    // Playwright skips globalTeardown when setup throws: clean up here.
    if (started.pid) {
      try { process.kill(-started.pid, 'SIGTERM'); } catch { /* already gone */ }
    }
    if (started.prior !== undefined) {
      await fx.restoreEnforcement(started.prior).catch((e) => console.error('[preopen-e2e] setting restore failed', e));
    }
    if (started.run) {
      await fx.purgePreopenRows(fx.pocRunPrefix(started.run)).catch((e) => console.error('[preopen-e2e] cleanup failed', e));
    }
    throw error;
  }
}

async function fixtures(run: string): Promise<Omit<PreopenE2EState, 'serverPid' | 'serverLog' | 'priorEnforcement'>> {
  const ccr = await fx.createMobileUser(run);
  const cce = await fx.createStaffUser(run, 'cce', ['cce'], 'CCE');
  const qcLead = await fx.createStaffUser(run, 'qc', ['qc_lead'], 'QC Lead');
  // manager holds the override and waive grants; cce lets them book the check-out.
  const manager = await fx.createStaffUser(run, 'mgr', ['manager', 'cce'], 'Manager');
  const [test, warn, block, lapse] = await fx.freePlates(4);
  const plates: PreopenE2EPlates = { test, warn, block, lapse };
  for (const [i, plate] of [test, warn, block, lapse].entries()) await fx.createVehicle(run, i + 1, plate);
  await fx.createRegisterRow(test);
  return { run, ccr, cce, qcLead, manager, plates };
}

function startServer(run: string): { pid: number | null; serverLog: string } {
  const serverLog = process.env.E2E_PREOPEN_SERVER_LOG ?? path.join(ROOT, 'test-results', `preopen-e2e-next-${run}.log`);
  fs.mkdirSync(path.dirname(serverLog), { recursive: true });
  fs.mkdirSync(fx.PREOPEN_UPLOADS_ROOT, { recursive: true });
  fs.mkdirSync(fx.PREOPEN_PRIVATE_ROOT, { recursive: true });
  const out = fs.openSync(serverLog, 'a');
  const port = new URL(PREOPEN_E2E_BASE).port;
  const child = spawn(path.join(ROOT, 'node_modules/.bin/next'), ['dev', '--webpack', '-p', port], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', out, out],
    env: {
      ...process.env,
      PREOPEN_QC_ENABLED: '1',
      NEXT_PUBLIC_PREOPEN_QC_ENABLED: '1', // inlined into the client bundle at dev-server start
      VEHICLE_CONDITION_ENABLED: '1',
      NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED: '1',
      UPLOADS_ROOT: fx.PREOPEN_UPLOADS_ROOT, // never public/uploads
      PRIVATE_UPLOADS_ROOT: fx.PREOPEN_PRIVATE_ROOT, // the QC Log PDFs
      SHAREPOINT_ENABLED: '',
      SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '', // mailer off
      NEXT_TELEMETRY_DISABLED: '1',
    },
  });
  child.unref();
  return { pid: child.pid ?? null, serverLog };
}

async function setUp(started: Started): Promise<void> {
  fx.assertDevDatabase();
  await fx.assertPreopenSchema();
  const run = fx.newRunId();
  started.run = run;
  const base = await fixtures(run);
  const priorEnforcement = await fx.readEnforcement();
  started.prior = priorEnforcement;
  await fx.setEnforcement('warn', base.manager.id); // the flow starts in warn (decision E2 default)

  if (process.env.E2E_PREOPEN_REUSE_SERVER === '1') {
    // Iterating on the spec: a dev server started by hand with the same env is already on the port.
    writeState({ ...base, serverPid: null, serverLog: '', priorEnforcement });
    await waitForServer(`${PREOPEN_E2E_BASE}/m/login`, 30_000);
    return;
  }
  const { pid, serverLog } = startServer(run);
  started.pid = pid ?? undefined;
  writeState({ ...base, serverPid: pid, serverLog, priorEnforcement });
  await waitForServer(`${PREOPEN_E2E_BASE}/m/login`, 300_000);
  for (const p of ['/m/login', '/m/voucher-forms', '/m/voucher-forms/detail', '/login', '/pre-open']) {
    await fetch(`${PREOPEN_E2E_BASE}${p}`, { redirect: 'manual' }).catch(() => {});
  }
}
