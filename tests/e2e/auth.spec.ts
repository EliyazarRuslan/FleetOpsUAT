import { expect, test } from '@playwright/test';
import { authedTest, loginViaApi, skipWithoutCredentials } from './fixtures';

// Login attempts share one per-IP rate limit, so the tests that POST to
// /api/auth/login run serially and the schema check goes first: once the
// limiter trips it answers 429 before validation runs.
test.describe.configure({ mode: 'serial' });

test.describe('web auth (unauthenticated)', () => {
  test('login API rejects malformed payloads with 400', async ({ request }) => {
    const res = await request.post('/api/auth/login', { data: { email: 'not-an-email', password: '' } });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
  });

  test('protected pages redirect to login', async ({ page }) => {
    for (const path of ['/', '/command-center', '/fleet', '/settings']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test('login page renders the sign-in form', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: /sign in/i })).toBeVisible();
    await expect(page.locator('#login-email')).toBeVisible();
    await expect(page.locator('#login-password')).toBeVisible();
    await expect(page.locator('form button[type="submit"]')).toBeVisible();
  });

  test('wrong credentials stay on login and show a generic error', async ({ page }) => {
    await page.goto('/login');
    await page.locator('#login-email').fill('nobody@example.invalid');
    await page.locator('#login-password').fill('definitely-wrong');
    await page.locator('form button[type="submit"]').click();
    await expect(page).toHaveURL(/\/login/);
    // Repeated runs trip the login rate limit; both outcomes are a correct refusal.
    await expect(page.getByRole('alert').first()).toHaveText(/invalid email or password|too many login attempts/i);
  });

  test('protected APIs answer 401 without a session', async ({ request }) => {
    for (const path of ['/api/auth/me', '/api/export/fleet', '/api/fleet/upload/template']) {
      const res = await request.get(path);
      expect(res.status(), path).toBe(401);
    }
  });
});

authedTest.describe('web auth (authenticated)', () => {
  authedTest.beforeEach(({}, testInfo) => skipWithoutCredentials(testInfo));

  authedTest('shared session reaches an app page and /api/auth/me reflects it', async ({ page }) => {
    await page.goto('/command-center');
    await expect(page).not.toHaveURL(/\/login/);
    const me = await page.request.get('/api/auth/me');
    expect(me.status()).toBe(200);
    const body = await me.json();
    expect(body.success).toBe(true);
  });

  authedTest('logout clears the session and protected pages redirect again', async ({ browser }) => {
    // Own context: logging out of the shared worker session would break the
    // tests that run after this one.
    const context = await browser.newContext({
      ignoreHTTPSErrors: (process.env.E2E_BASE_URL ?? '').startsWith('https://'),
    });
    await loginViaApi(context);
    const page = await context.newPage();
    const out = await page.request.post('/api/auth/logout');
    expect(out.ok()).toBe(true);
    await page.goto('/command-center');
    await expect(page).toHaveURL(/\/login/);
    await context.close();
  });
});
