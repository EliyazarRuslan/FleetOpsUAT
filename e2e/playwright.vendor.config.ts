import { defineConfig } from '@playwright/test';
import dotenv from 'dotenv';

// Vendor portal end-to-end flow (plan Task 5.4). Opt-in only:
//   E2E_VENDOR=1 node_modules/.bin/playwright test -c e2e/playwright.vendor.config.ts
// Global setup creates E2E-prefixed fixtures on the dev DB (.env.local, GBWH03V)
// and starts `next dev --webpack` from this worktree on E2E_VENDOR_PORT (4019);
// global teardown stops the server and purges the fixtures.
dotenv.config({ path: '.env.local', quiet: true });

export const VENDOR_E2E_PORT = Number(process.env.E2E_VENDOR_PORT ?? 4019);

export default defineConfig({
  testDir: '.',
  testMatch: 'vendor-portal.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 240_000,
  expect: { timeout: 30_000 },
  reporter: 'list',
  globalSetup: './vendor-portal.setup.ts',
  globalTeardown: './vendor-portal.teardown.ts',
  use: {
    baseURL: `http://localhost:${VENDOR_E2E_PORT}`,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
