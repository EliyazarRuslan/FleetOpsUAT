import { defineConfig } from '@playwright/test';
import dotenv from 'dotenv';

// Pre-open QC end-to-end flow (plan Task 5.6). Opt-in only, and only once the
// pre-open DDL and permission seed are applied to the dev DB (the user's step):
//   E2E_PREOPEN=1 node_modules/.bin/playwright test -c e2e/playwright.preopen.config.ts
// Global setup creates E2E users, vehicles and one register row on the dev DB
// (.env.local, GBWH03V), snapshots `preopen.enforcement`, and starts
// `next dev --webpack` from this worktree on E2E_PREOPEN_PORT (4022) with the
// pre-open and condition flags on (server + client) and the mailer off; global
// teardown stops the server, restores the setting and purges the run.
// Without E2E_PREOPEN=1 every test is skipped and setup/teardown do nothing,
// so `--list` opens no DB connection.
dotenv.config({ path: '.env.local', quiet: true });

export const PREOPEN_E2E_PORT = Number(process.env.E2E_PREOPEN_PORT ?? 4022);
export const PREOPEN_E2E_BASE = `http://localhost:${PREOPEN_E2E_PORT}`;

export default defineConfig({
  testDir: '.',
  testMatch: 'preopen.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 420_000,
  expect: { timeout: 30_000 },
  reporter: 'list',
  // Not test-results/ itself: Playwright empties its outputDir, which also holds
  // the server log, the run state and the E2E upload roots.
  outputDir: '../test-results/playwright-preopen',
  globalSetup: './preopen.setup.ts',
  globalTeardown: './preopen.teardown.ts',
  use: {
    baseURL: PREOPEN_E2E_BASE,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 375, height: 812 },
    permissions: [],
  },
});
