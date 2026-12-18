/** Office (Command Center) steps a CCE takes on a job's ATTACHMENT section. */
import path from 'node:path';
import { expect, type Locator, type Page } from 'playwright/test';
import { dropFiles, shot, type Log } from './browser';
import { sgToday } from './seed';

export const SCANNED_ONLY = 'Only scanned PDFs can be signed on the phone for now.';
export const SIGN_LABEL = 'Customer signs this on the CCR phone';

export async function openJob(page: Page, jobId: string): Promise<void> {
  await page.goto(`/command-center?date=${sgToday()}&job=${encodeURIComponent(jobId)}`);
  await expect(page.getByRole('button', { name: 'Add attachments' })).toBeVisible({ timeout: 45_000 });
  await page.getByRole('button', { name: 'Add attachments' }).scrollIntoViewIfNeeded();
}

/** The job's attachment section (tiles + signing panel + add button). */
export function attachments(page: Page): Locator {
  return page.locator('section[aria-label="Attachments"]').filter({ has: page.getByRole('button', { name: 'Add attachments' }) });
}

/** Opens the drop panel, drops `files` through real drag events, ticks `signFile` (basename) if given. */
export async function dropAndPick(page: Page, files: string[], signFile: string | null, shotPrefix: string, log: Log): Promise<void> {
  const toggle = page.getByRole('button', { name: 'Add attachments' });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  const zone = page.locator('div[data-drag]');
  await expect(zone).toBeVisible();
  await dropFiles(page, zone, files, async () => {
    await expect(zone).toHaveAttribute('data-drag', 'true');
    await shot(page, `${shotPrefix}-drag-highlight`);
    log('drop zone highlighted during drag (data-drag=true)');
  });
  const list = page.getByRole('list', { name: 'Files to upload' });
  for (const f of files) await expect(list.getByText(path.basename(f))).toBeVisible();
  log(`picked: ${files.map(f => path.basename(f)).join(', ')}`);
  if (signFile) {
    const row = list.locator('li').filter({ hasText: signFile });
    await row.getByRole('checkbox', { name: SIGN_LABEL }).check();
    log(`ticked "${SIGN_LABEL}" on ${signFile}`);
  }
  await shot(page, `${shotPrefix}-picked`);
}

export async function upload(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Upload( \d+ files)?$/ }).click();
}

/** Tiles in the job's attachment grid: href, badge text (visible + the compact badge's full aria-label) and whether Remove shows. */
export async function tiles(page: Page): Promise<Array<{ href: string | null; badge: string; removable: boolean }>> {
  const items = attachments(page).locator('ul li');
  const out: Array<{ href: string | null; badge: string; removable: boolean }> = [];
  for (let i = 0; i < await items.count(); i++) {
    const li = items.nth(i);
    out.push({
      href: await li.locator('a').first().getAttribute('href').catch(() => null),
      badge: [await li.innerText(), ...(await li.locator('[role="img"][aria-label]').evaluateAll(
        els => els.map(el => el.getAttribute('aria-label') ?? ''),
      ))].join(' ').replace(/\s+/g, ' ').trim(),
      removable: (await li.locator('[title="Remove attachment"]').count()) > 0,
    });
  }
  return out;
}
