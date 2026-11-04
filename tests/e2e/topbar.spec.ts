import { authedTest, expect, skipWithoutCredentials } from './fixtures';

authedTest.describe('top bar', () => {
  authedTest.beforeEach(({}, testInfo) => skipWithoutCredentials(testInfo));

  authedTest('palette persists across reload, then resets', async ({ page }) => {
    await page.goto('/command-center');
    await page.getByRole('button', { name: /^Theme:/ }).click();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/user-preferences') && r.request().method() === 'PUT'),
      page.getByRole('radio', { name: 'Teal slate' }).click(),
    ]);
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'teal-slate');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'teal-slate');
    await page.getByRole('button', { name: 'Theme: Teal slate' }).click();
    await page.getByRole('button', { name: 'Reset to Paper gold' }).click();
    await expect(page.locator('html')).not.toHaveAttribute('data-palette', /.+/);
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
      await banner.screenshot({ path: testInfo.outputPath(`topbar-${width}-paper-gold.png`) });

      try {
        await page.getByRole('button', { name: /^Theme:/ }).click();
        await Promise.all([
          page.waitForResponse((r) => r.url().includes('/api/user-preferences') && r.request().method() === 'PUT'),
          page.getByRole('radio', { name: 'Teal slate' }).click(),
        ]);
        await expect(page.locator('html')).toHaveAttribute('data-palette', 'teal-slate');
        await page.keyboard.press('Escape');
        await banner.screenshot({ path: testInfo.outputPath(`topbar-${width}-teal-slate.png`) });
      } finally {
        // Leave the shared test account on the default palette.
        if (await page.locator('html').getAttribute('data-palette')) {
          if (!(await page.getByRole('dialog', { name: 'Theme' }).isVisible())) {
            await page.getByRole('button', { name: /^Theme:/ }).click();
          }
          await Promise.all([
            page.waitForResponse((r) => r.url().includes('/api/user-preferences') && r.request().method() === 'PUT'),
            page.getByRole('button', { name: 'Reset to Paper gold' }).click(),
          ]);
        }
      }
    });
  }
});
