import { devices, expect, test } from '@playwright/test';

// `defaultBrowserType` is a project-level option; test.use() rejects it.
const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
void defaultBrowserType;

test.describe('mobile shell (/m)', () => {
  test.use(iphone);

  test('unauthenticated /m lands on the mobile login', async ({ page }) => {
    await page.goto('/m');
    await expect(page).toHaveURL(/\/m\/login/);
    await expect(page.getByRole('heading', { name: /fleetops mobile/i })).toBeVisible();
  });

  test('mobile login form has email + password and a disabled submit until filled', async ({ page }) => {
    await page.goto('/m/login');
    const email = page.locator('input[type="email"]');
    const password = page.locator('input[type="password"]');
    await expect(email).toBeVisible();
    await expect(password).toBeVisible();
    const submit = page.locator('form button[type="submit"]');
    await expect(submit).toBeDisabled();
    await email.fill('driver@example.invalid');
    await password.fill('x');
    await expect(submit).toBeEnabled();
  });

  test('mobile login API rejects bad credentials with a generic 401', async ({ request }) => {
    const res = await request.post('/api/mobile/auth/login', {
      data: { email: 'driver@example.invalid', password: 'wrong' },
    });
    expect(res.status()).toBe(401);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(String(body.error)).not.toMatch(/not found|no such user/i);
  });

  test('mobile APIs answer 401 without a bearer token', async ({ request }) => {
    for (const path of ['/api/mobile/assignments', '/api/mobile/recoveries', '/api/mobile/vouchers']) {
      const res = await request.get(path);
      expect(res.status(), path).toBe(401);
    }
  });

  test('no horizontal overflow on the mobile login at 390px', async ({ page }) => {
    await page.goto('/m/login');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });
});
