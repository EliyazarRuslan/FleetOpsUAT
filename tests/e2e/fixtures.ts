import { expect, test as base, type BrowserContext, type Page, type TestInfo } from '@playwright/test';

/**
 * Authenticated flows need a real web account. Supply E2E_EMAIL and
 * E2E_PASSWORD (a super_admin on the target environment); when they are
 * absent those tests skip instead of failing, so the unauthenticated
 * suite still runs anywhere.
 */
export const credentials = {
  email: process.env.E2E_EMAIL ?? '',
  password: process.env.E2E_PASSWORD ?? '',
};

export const hasCredentials = credentials.email.length > 0 && credentials.password.length > 0;

/** Set once per worker when the shared login fails; every test then fails fast without logging in again. */
let workerLoginError: Error | null = null;

export function skipWithoutCredentials(testInfo: Pick<TestInfo, 'skip'>): void {
  testInfo.skip(!hasCredentials, 'E2E_EMAIL / E2E_PASSWORD not set');
  if (workerLoginError) throw workerLoginError;
}

export async function loginViaForm(page: Page): Promise<void> {
  await page.goto('/login');
  await page.locator('#login-email').fill(credentials.email);
  await page.locator('#login-password').fill(credentials.password);
  await page.locator('form button[type="submit"]').click();
  // Surface the server's reason (wrong password, rate limit, must-change-password)
  // instead of a bare "still on /login".
  const alert = page.getByRole('alert').first();
  await Promise.race([
    page.waitForURL((url) => !/\/login/.test(url.pathname), { timeout: 15_000 }).catch(() => undefined),
    alert.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined),
  ]);
  if (/\/login/.test(new URL(page.url()).pathname)) {
    const reason = (await alert.textContent().catch(() => null))?.trim() || 'no alert shown';
    throw new Error(`login as ${credentials.email} failed: ${reason}`);
  }
}

/**
 * Log in through the JSON API on a browser context; the session cookie lands
 * on the context so pages opened from it are signed in. One request, no UI
 * timing, and a clear error carrying the server's reason on failure.
 */
export async function loginViaApi(context: BrowserContext): Promise<void> {
  const res = await context.request.post('/api/auth/login', {
    data: { email: credentials.email, password: credentials.password },
  });
  if (!res.ok()) {
    const body = await res.text().catch(() => '');
    throw new Error(`login as ${credentials.email} failed: HTTP ${res.status()} ${body.slice(0, 200)}`);
  }
}

type StorageState = Awaited<ReturnType<BrowserContext['storageState']>>;
const EMPTY_STATE: StorageState = { cookies: [], origins: [] };

type WorkerFixtures = {
  /** Cookies for one signed-in session, created once per worker. */
  authState: StorageState;
};

/**
 * `test` variant for signed-in flows. The login happens ONCE per worker and
 * its cookies are reused by every test in that worker, so a run makes one
 * login call per worker instead of one per test and stays well under the
 * per-IP login rate limit (5 attempts / 15 min). Tests must still call
 * skipWithoutCredentials() in a beforeEach so they skip cleanly without creds.
 */
export const authedTest = base.extend<Record<never, never>, WorkerFixtures>({
  authState: [
    // Playwright names this callback `use`; the React hooks lint rule reads
    // that as a hook, so it is called `provide` here.
    async ({ browser }, provide, workerInfo) => {
      if (!hasCredentials) {
        await provide(EMPTY_STATE);
        return;
      }
      const context = await browser.newContext({
        baseURL: workerInfo.project.use.baseURL,
        ignoreHTTPSErrors: workerInfo.project.use.ignoreHTTPSErrors,
      });
      // A throw here would make Playwright respawn the worker for every test,
      // repeating the login and tripping the per-IP limiter. Record and move on.
      try {
        await loginViaApi(context);
      } catch (err) {
        workerLoginError = err instanceof Error ? err : new Error(String(err));
      }
      const state = workerLoginError ? EMPTY_STATE : await context.storageState();
      await context.close();
      await provide(state);
    },
    { scope: 'worker' },
  ],
  storageState: async ({ authState }, provide) => {
    await provide(authState);
  },
});

export { expect };
