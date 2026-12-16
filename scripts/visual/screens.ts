import type { Page } from 'playwright';
import { NAV_ITEMS } from '@/components/layout/nav-config';
import { loadFixture } from '../guide/shoot';
import type { Scene } from '../guide/scene';

export const sidebar = NAV_ITEMS.map(item => item.href);
export const names = [...sidebar.map(href => href.slice(1)), 'picker', 'job-form', 'empty', 'error'];

export async function openPicker(page: Page) {
  await page.getByRole('button', { name: /^Theme:/ }).click();
  await page.getByRole('dialog', { name: 'Theme' }).waitFor();
}

async function jobForm(page: Page) {
  await page.getByRole('button', { name: /^Add job$/i }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[readonly]:visible').first().waitFor();
  await dialog.locator('button:disabled:visible').first().waitFor();
}

export async function screen(id: string): Promise<Scene> {
  const base = { id, kind: 'desktop' as const, marks: [], path: '/' + id };
  if (['public-holidays', 'empty', 'error'].includes(id)) {
    const data = id === 'empty' ? [] : [{ id: 1, date: '2026-12-25', name: 'Christmas Day' }];
    const body = id === 'error' ? { success: false, error: 'Fixture service unavailable' } : { success: true, data };
    const title = { error: 'Could not load public holidays', empty: 'No public holidays in 2026' }[id] ?? 'Christmas Day';
    return { ...base, path: '/public-holidays', api: [{ match: '/api/public-holidays', body }],
      prepare: page => page.getByText(title, { exact: true }).first().waitFor() };
  }
  if (id === 'pre-open') {
    const data = { rows: [], page: 1, pageSize: 50, total: 0, counts: { prep: 0, qc: 0 }, unlogged: [] };
    return { ...base, api: [{ match: '/api/pre-open', body: { success: true, data } }],
      prepare: page => page.getByText('Nothing in prep').waitFor() };
  }
  if (id === 'limousine') {
    const paths = ['/api/bookings', '/api/chauffeur-jobs', '/api/limousine/rate-tabs', '/api/limousine/accounts'];
    return { ...base, api: paths.map(match => ({ match, body: { success: true, data: [] } })) };
  }
  // Keep the guide's default data and URL, without desktop-only scrolling or annotations.
  const fixture = ['picker', 'job-form'].includes(id) ? 'command-center' : id;
  const { scenes } = await loadFixture(fixture);
  const first = scenes.find(s => s.path.split('?')[0] === '/' + fixture);
  if (!first) throw Error('Missing sidebar fixture: ' + id);
  const prepare = id === 'picker' ? openPicker : id === 'job-form' ? jobForm : undefined;
  return { ...base, path: first.path, api: first.api, prepare };
}
