// Global setup for the vendor E2E flow: fixtures on the dev DB, then a
// `next dev --webpack` from this worktree with the portal switched on.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { VENDOR_E2E_PORT } from './playwright.vendor.config';
import * as fx from './db/fixtures';
import { enabled, writeState } from './vendor-portal.state';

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
      await fx.purge(fx.runPrefix(started.run)).catch((e) => console.error('[vendor-e2e] cleanup failed', e));
    }
    throw error;
  }
}

async function setUp(started: { run?: string; pid?: number }): Promise<void> {
  fx.assertDevDatabase();
  const run = fx.newRunId();
  started.run = run;
  const staffUserId = await fx.lookupStaffUserId();
  const vendorA = await fx.createVendor(run, 'Motor');
  const vendorB = await fx.createVendor(run, 'Rival');
  const vendorLock = await fx.createVendor(run, 'Lockout');
  const job = await fx.createReleasedJob(run, vendorA, staffUserId);

  const serverLog = process.env.E2E_VENDOR_SERVER_LOG ?? path.join(ROOT, 'test-results', `vendor-e2e-next-${run}.log`);
  fs.mkdirSync(path.dirname(serverLog), { recursive: true });
  const out = fs.openSync(serverLog, 'a');
  const child = spawn(path.join(ROOT, 'node_modules/.bin/next'), ['dev', '--webpack', '-p', String(VENDOR_E2E_PORT)], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', out, out],
    env: {
      ...process.env,
      VENDOR_PORTAL_ENABLED: '1',
      VENDOR_JWT_SECRET: randomBytes(36).toString('base64url'), // 48 chars, this run only
      VENDOR_PORTAL_SYSTEM_USER_ID: String(staffUserId),
      PORTAL_PUBLIC_URL: `http://localhost:${VENDOR_E2E_PORT}`,
      SMTP_HOST: '', // mailer off
      NEXT_TELEMETRY_DISABLED: '1',
    },
  });
  child.unref();
  started.pid = child.pid;
  writeState({ run, staffUserId, serverPid: child.pid ?? null, serverLog, vendorA, vendorB, vendorLock, job });
  await waitForServer(`http://localhost:${VENDOR_E2E_PORT}/v/login`, 300_000);
  // Warm the routes the flow uses so the first assertions don't race compilation.
  for (const p of ['/v/login', '/v/password', '/v', `/v/jobs/${job.workshopJobId}`]) {
    await fetch(`http://localhost:${VENDOR_E2E_PORT}${p}`, { redirect: 'manual' }).catch(() => {});
  }
}
