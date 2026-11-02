import { authedTest, expect, skipWithoutCredentials } from './fixtures';

authedTest.describe('top bar', () => {
  authedTest.beforeEach(({}, testInfo) => skipWithoutCredentials(testInfo));

  authedTest('palette persists across reload, then resets', async ({ page }) => {
    await page.goto('/command-center');
    await page.getByRole('button', { name: /^Theme:/ }).click();
    await page.getByRole('radio', { name: 'Teal slate' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'teal-slate');
    await page.waitForResponse((r) => r.url().includes('/api/user-preferences') && r.request().method() === 'PUT');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'teal-slate');
    await page.getByRole('button', { name: 'Theme: Teal slate' }).click();
    await page.getByRole('button', { name: 'Reset to Paper gold' }).click();
    await expect(page.locator('html')).not.toHaveAttribute('data-palette', /.+/);
  });

  authedTest('Cmd/Ctrl+K jumps to a page', async ({ page }) => {
    await page.goto('/command-center');
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('fleet');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/fleet/);
  });

  for (const width of [320, 768, 1024, 1440]) {
    authedTest(`screenshot at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/command-center');
      await expect(page.getByRole('banner')).toBeVisible();
      await page.getByRole('banner').screenshot({ path: testInfo.outputPath(`topbar-${width}.png`) });
    });
  }
});
