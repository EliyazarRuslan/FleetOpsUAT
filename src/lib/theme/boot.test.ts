// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installLocalStorageStub } from '@/lib/offline/testing/localStorageStub';
import { THEME_BOOT_SOURCE } from './boot';
import { THEME_IDS, themeChrome } from './recipes';
import { clearLook } from './dom';

const run = () => new Function(THEME_BOOT_SOURCE)();
const html = document.documentElement;

beforeEach(() => { installLocalStorageStub(); });
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  clearLook();
});

it.each(THEME_IDS)('stamps the cached %s look before paint in both modes', (theme) => {
  for (const mode of ['dark', 'light'] as const) {
    localStorage.setItem('fleetops:theme', JSON.stringify({ theme, mode, festive: 'on' }));
    run();
    expect(html.dataset.theme).toBe(theme === 'charcoal' ? undefined : theme);
    expect(html.dataset.mode).toBe(mode === 'dark' ? mode : undefined);
    expect(html.dataset.chrome).toBe(themeChrome(theme, mode));
  }
});

it('resolves system mode from the OS', () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(prefers-color-scheme: dark)' }));
  localStorage.setItem('fleetops:theme', JSON.stringify({ theme: 'mineral', mode: 'system', userId: 7 }));
  run();
  expect(html.dataset).toMatchObject({ theme: 'mineral', mode: 'dark', chrome: 'dark' });
});

it('does nothing visible for the default look in light', () => {
  run();
  expect(html.dataset.theme).toBeUndefined();
  expect(html.dataset.mode).toBeUndefined();
  expect(html.dataset.chrome).toBe('dark');
});

it.each(['', 'not json', '{"theme":"nope","mode":"light"}', '[]', 'null',
  '{"theme":"vault","mode":"dark","userId":"7"}', '{"theme":"vault","mode":"dark","userId":0}',
  '{"theme":"vault","mode":"bad"}', '{"theme":"vault","mode":"dark","extra":true}',
  '{"theme":"vault","mode":"dark","festive":false}'])('ignores junk %j even with a legacy hint', (value) => {
  localStorage.setItem('fleetops:theme-mode', 'dark');
  html.dataset.theme = 'pink';
  html.dataset.mode = 'dark';
  localStorage.setItem('fleetops:theme', value);
  expect(run).not.toThrow();
  expect(html.dataset.theme).toBeUndefined();
  expect(html.dataset.mode).toBeUndefined();
  expect(html.dataset.chrome).toBe('dark');
});

it('survives blocked storage', () => {
  vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new DOMException('denied', 'SecurityError'); });
  expect(run).not.toThrow();
  expect(html.dataset.chrome).toBe('dark');
});

it('honours the old dark-mode hint only in the absence of a full preference', () => {
  localStorage.setItem('fleetops:theme-mode', 'dark');
  run();
  expect(html.dataset.mode).toBe('dark');
  localStorage.setItem('fleetops:theme', JSON.stringify({ theme: 'pink', mode: 'light' }));
  run();
  expect(html.dataset.mode).toBeUndefined();
  expect(html.dataset.theme).toBe('pink');
});

it('is ES5 and self-contained', () => {
  expect(THEME_BOOT_SOURCE).not.toMatch(/=>|\bconst\b|\blet\b|import|require/);
});
