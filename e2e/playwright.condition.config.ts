import { defineConfig } from '@playwright/test';
import dotenv from 'dotenv';

// Vehicle-condition end-to-end flow (plan Task 5.3). Opt-in only:
//   E2E_CONDITION=1 node_modules/.bin/playwright test -c e2e/playwright.condition.config.ts
// Global setup creates an E2E mobile user on the dev DB (.env.local, GBWH03V)
// and starts `next dev --webpack` from this worktree on E2E_CONDITION_PORT
// (4021) with the condition flag on (server + client) and the mailer off;
// global teardown stops the server and purges everything the run created.
dotenv.config({ path: '.env.local', quiet: true });

export const CONDITION_E2E_PORT = Number(process.env.E2E_CONDITION_PORT ?? 4021);

export default defineConfig({
  testDir: '.',
  testMatch: 'condition.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 300_000,
  expect: { timeout: 30_000 },
  reporter: 'list',
  // Not test-results/ itself: Playwright empties its outputDir, which also holds
  // the server log, the run state and the E2E uploads root.
  outputDir: '../test-results/playwright-condition',
  globalSetup: './condition.setup.ts',
  globalTeardown: './condition.teardown.ts',
  use: {
    baseURL: `http://localhost:${CONDITION_E2E_PORT}`,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 375, height: 812 },
    permissions: [],
  },
});
