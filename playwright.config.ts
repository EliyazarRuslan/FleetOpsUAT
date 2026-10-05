import { defineConfig } from '@playwright/test';

// E2E_BASE_URL points the suite at an already-running server (CI, a second
// worktree on another port). Without it Playwright starts `next dev` on
// E2E_PORT (default 4010) and reuses a server that is already listening.
const port = Number(process.env.E2E_PORT ?? 4010);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${port}`;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    headless: true,
    // UAT serves a self-signed certificate on :4010.
    ignoreHTTPSErrors: baseURL.startsWith('https://'),
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `npx next dev -p ${port} --turbopack`,
        url: baseURL,
        reuseExistingServer: true,
        timeout: 120_000,
      },
});
