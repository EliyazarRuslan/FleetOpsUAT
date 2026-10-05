import { devices, expect, test } from '@playwright/test';

// `defaultBrowserType` is a project-level option; test.use() rejects it.
const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
void defaultBrowserType;

test.describe('public runner page (/r/[token])', () => {
  test('desktop visitors are told the link is mobile-only', async ({ page }) => {
    await page.goto('/r/not-a-real-token');
    await expect(page.getByRole('heading', { name: /open on your phone/i })).toBeVisible();
    await expect(page.getByText(/application error/i)).toHaveCount(0);
  });

  test.describe('on a phone', () => {
    test.use(iphone);

    test('an unknown token lands on the PIN gate, never a crash page', async ({ page }) => {
      // The API answers 401 until a PIN is verified, so the page shows the
      // locked card; the token itself is only validated after the PIN.
      await page.goto('/r/not-a-real-token');
      await expect(page.getByText(/pin/i).first()).toBeVisible();
      await expect(page.getByText(/application error/i)).toHaveCount(0);
    });
  });

  test('runner task API answers 401 before PIN verification', async ({ request }) => {
    const res = await request.get('/api/runner/not-a-real-token');
    expect(res.status()).toBe(401);
    const body = await res.json();
    expect(body.success).toBe(false);
  });

  test('runner upload API refuses an unknown token', async ({ request }) => {
    const res = await request.get('/api/runner/not-a-real-token/upload');
    expect([401, 403, 404, 405]).toContain(res.status());
  });
});
