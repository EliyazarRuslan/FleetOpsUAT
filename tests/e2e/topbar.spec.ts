import { authedTest, expect, skipWithoutCredentials } from './fixtures';

authedTest.describe('top bar', () => {
  authedTest.beforeEach(({}, testInfo) => skipWithoutCredentials(testInfo));

  authedTest('look persists across reload, then resets', async ({ page }) => {
    await page.goto('/command-center');
    await page.getByRole('button', { name: /^Theme:/ }).click();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/user-preferences') && r.request().method() === 'PUT'),
      page.getByRole('radio', { name: 'Mineral teal' }).click(),
    ]);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'mineral');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'mineral');
    await page.getByRole('button', { name: 'Theme: Mineral teal' }).click();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/user-preferences') && r.request().method() === 'PUT'),
      page.getByRole('radio', { name: 'Goldbell charcoal' }).click(),
    ]);
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);
  });

  authedTest('Cmd/Ctrl+K jumps to a page', async ({ page }) => {
    await page.goto('/command-center');
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('brea');
    await page.keyboard.press('Enter');
    // filterPages ranks prefix matches first: "Breakdown Roster" (/breakdown-roster)
    // precedes "Recovery & Breakdown" (/recoveries), which only contains "brea".
    await expect(page).toHaveURL(/\/breakdown-roster/);
  });

  for (const width of [320, 768, 1024, 1440]) {
    authedTest(`screenshot at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/command-center');
      const banner = page.getByRole('banner');
      await expect(banner).toBeVisible();
      await banner.screenshot({ path: testInfo.outputPath(`topbar-${width}-charcoal.png`) });

      try {
        await page.getByRole('button', { name: /^Theme:/ }).click();
        await Promise.all([
          page.waitForResponse((r) => r.url().includes('/api/user-preferences') && r.request().method() === 'PUT'),
          page.getByRole('radio', { name: 'Mineral teal' }).click(),
        ]);
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'mineral');
        await page.keyboard.press('Escape');
        await banner.screenshot({ path: testInfo.outputPath(`topbar-${width}-mineral.png`) });
      } finally {
        // Leave the shared test account on the default look.
        if (await page.locator('html').getAttribute('data-theme')) {
          if (!(await page.getByRole('dialog', { name: 'Theme' }).isVisible())) {
            await page.getByRole('button', { name: /^Theme:/ }).click();
          }
          await Promise.all([
            page.waitForResponse((r) => r.url().includes('/api/user-preferences') && r.request().method() === 'PUT'),
            page.getByRole('radio', { name: 'Goldbell charcoal' }).click(),
          ]);
        }
      }
    });
  }
});
