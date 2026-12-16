import type { Page } from 'playwright';
import { DESKTOP_QUERY } from '@/components/assistant/useIsDesktop';
import { NAV_ITEMS } from '@/components/layout/nav-config';
import { FAKE } from '../guide/fixtures/fake';
import { loadFixture } from '../guide/shoot';
import type { Scene } from '../guide/scene';

export const sidebar = NAV_ITEMS.map(item => item.href);
export const names = [...sidebar.map(href => href.slice(1)), 'picker', 'job-form', 'empty', 'error', 'assistant-open', 'loading', 'record'];

export async function openPicker(page: Page) {
  await page.getByRole('button', { name: /^Theme:/ }).click();
  await page.getByRole('dialog', { name: 'Appearance and theme', exact: true }).waitFor();
}

async function openAssistant(page: Page) {
  await page.getByRole('button', { name: 'Ask FleetOps Assistant' }).click();
  if (await page.evaluate(query => matchMedia(query).matches, DESKTOP_QUERY)) {
    await page.getByRole('button', { name: 'Collapse sidebar' }).waitFor();
    await page.locator('[data-assistant=docked] aside [role=tabpanel]').waitFor();
  } else {
    await page.locator('dialog[open] [role=tabpanel]').waitFor();
  }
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
  // Reuse guide data without its desktop-only scrolling or annotations.
  const extras: Record<string, string> = {
    picker: 'command-center', 'job-form': 'command-center', 'assistant-open': 'command-center',
    loading: 'reports', record: 'settings',
  };
  const fixture = extras[id] ?? id;
  const { scenes } = await loadFixture(fixture);
  const first = scenes.find(s => s.path.split('?')[0] === '/' + fixture);
  if (!first) throw Error('Missing sidebar fixture: ' + id);
  const prepare: Record<string, Scene['prepare']> = {
    picker: openPicker, 'job-form': jobForm, 'assistant-open': openAssistant,
    loading: page => page.locator('main output[aria-busy=true]').waitFor(),
    record: page => page.locator('main h1').filter({ hasText: FAKE.people[0] }).waitFor(),
  };
  const path = id === 'record' ? '/settings/users/100' : first.path;
  return { ...base, path, api: first.api, prepare: prepare[id] };
}
