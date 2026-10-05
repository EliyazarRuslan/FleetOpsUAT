import { expect, test as base, type Page } from '@playwright/test';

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

export async function loginViaForm(page: Page): Promise<void> {
  await page.goto('/login');
  await page.locator('#login-email').fill(credentials.email);
  await page.locator('#login-password').fill(credentials.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

/**
 * `test` variant that skips itself when no credentials are configured. The
 * skip lives in the `page` fixture so it only affects tests declared with
 * `authedTest`, never plain `test` in the same file.
 */
export const authedTest = base.extend({
  // Playwright names this callback `use`; the React hooks lint rule reads
  // that as a hook, so it is called `provide` here.
  page: async ({ page }, provide, testInfo) => {
    testInfo.skip(!hasCredentials, 'E2E_EMAIL / E2E_PASSWORD not set');
    await provide(page);
  },
});

export { expect };
