import { authedTest, expect, skipWithoutCredentials } from './fixtures';

// Every core module page must render for a signed-in super_admin: no redirect
// back to /login, no Next.js error overlay, a <main> landmark on screen.
const PAGES = [
  '/command-center',
  '/fleet',
  '/workshop',
  '/recoveries',
  '/replacements',
  '/traffic',
  '/customer-charges',
  '/customer-bills',
  '/incentives',
  '/accidents',
  '/vehicle-availability',
  '/management-dashboard',
  '/reports',
  '/settings',
];

authedTest.describe('core pages render for a signed-in admin', () => {
  authedTest.beforeEach(({}, testInfo) => skipWithoutCredentials(testInfo));

  for (const path of PAGES) {
    authedTest(`${path} renders`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`${path.replace(/\//g, '\\/')}(\\?|$)`));
      await expect(page.locator('main').first()).toBeVisible();
      await expect(page.getByText(/application error|unhandled runtime error/i)).toHaveCount(0);
      expect(errors, `console errors on ${path}`).toEqual([]);
    });
  }
});
