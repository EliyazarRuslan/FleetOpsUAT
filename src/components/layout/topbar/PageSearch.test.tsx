// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { OverlayProvider } from '@/components/providers/OverlayProvider';
import type { SearchGroup } from '@/lib/search/constants';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { PageSearch } from './PageSearch';
import { RECORD_SEARCH_DEBOUNCE_MS } from './useRecordSearch';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('../useVisibleNav', () => ({
  useVisibleNav: () => [
    { href: '/fleet', label: 'Fleet', icon: '' },
    { href: '/breakdown-roster', label: 'Breakdown Roster', icon: '' },
    { href: '/recoveries', label: 'Recovery & Breakdown', icon: '' },
  ],
}));

interface Pending { q: string | null; signal: AbortSignal; resolve: (body: unknown, status?: number) => void }
let pending: Pending[];
/** When set, fetches answer immediately with this body instead of waiting. */
let autoReply: ((q: string | null) => unknown) | null;
const fetchMock = vi.fn((url: string, init: RequestInit) => new Promise<Response>((res) => {
  const q = new URL(url, 'http://x').searchParams.get('q');
  const resolve = (body: unknown, status = 200) => res(new Response(JSON.stringify(body), { status }));
  if (autoReply) return resolve(autoReply(q));
  pending.push({ q, signal: init.signal as AbortSignal, resolve });
}));

const VEHICLES: SearchGroup = {
  entity: 'vehicle', label: 'Vehicles', truncated: false,
  hits: [
    { entity: 'vehicle', id: 'SBA1234X', primary: 'SBA1234X', secondary: ['Toyota Hiace', 'ACME Pte Ltd'], href: '/vehicle-history?vehicle=SBA1234X', match: 'prefix' },
    { entity: 'vehicle', id: 'SBA9999Z', primary: 'SBA9999Z', secondary: [], href: '/vehicle-history?vehicle=SBA9999Z', match: 'prefix' },
  ],
};
const JOBS: SearchGroup = {
  entity: 'job', label: 'Jobs', truncated: false,
  hits: [{ entity: 'job', id: 'j1', primary: 'CRSVC00001', secondary: ['SBA1234X'], status: { label: 'Pending', tone: 'neutral' }, href: '/command-center?date=2026-10-30&job=j1', match: 'prefix' }],
};
const ok = (q: string | null, groups: SearchGroup[] = [VEHICLES], failed: string[] = []) =>
  ({ success: true, data: { q, groups, failed } });

beforeEach(() => {
  pending = [];
  autoReply = null;
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'setTimeout', 'clearTimeout'] });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  push.mockReset();
  fetchMock.mockClear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Stand-in for any page with unsaved staged edits (it mounts the real guard). */
function DirtySurface() {
  useUnsavedGuard(true);
  return null;
}

const renderSearch = (dirty = false) => render(
  <OverlayProvider>{dirty && <DirtySurface />}<PageSearch userRoles={[]} /></OverlayProvider>,
);
const box = () => screen.getByRole('combobox', { name: 'Search pages and records' }) as HTMLInputElement;
const live = () => screen.getByRole('status');
const debounce = () => act(async () => { await vi.advanceTimersByTimeAsync(RECORD_SEARCH_DEBOUNCE_MS); });
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
async function reply(index: number, body: unknown, status = 200) {
  await act(async () => { pending[index].resolve(body, status); });
  await flush();
}
function type(value: string) {
  fireEvent.focus(box());
  fireEvent.change(box(), { target: { value } });
}
const optionTexts = () => screen.getAllByRole('option').map((o) => o.textContent);
const selected = () => screen.getAllByRole('option').find((o) => o.getAttribute('aria-selected') === 'true');

describe('PageSearch — pages (existing behaviour)', () => {
  it('focuses on Cmd/Ctrl+K', () => {
    renderSearch();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).toBe(box());
  });
  it('also focuses on Ctrl+K', () => {
    renderSearch();
    fireEvent.keyDown(window, { key: 'K', ctrlKey: true });
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).toBe(box());
  });
  it('ignores Shift+Cmd+K and Alt+Cmd+K', () => {
    renderSearch();
    fireEvent.keyDown(window, { key: 'k', metaKey: true, shiftKey: true });
    fireEvent.keyDown(window, { key: 'k', metaKey: true, altKey: true });
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).not.toBe(box());
  });
  it('does not throw on a keydown without a key', () => {
    renderSearch();
    expect(() => {
      const event = new KeyboardEvent('keydown', { metaKey: true });
      Object.defineProperty(event, 'key', { value: undefined });
      window.dispatchEvent(event);
    }).not.toThrow();
  });
  it('closes the listbox on blur but keeps the query', () => {
    renderSearch();
    type('brea');
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.blur(box());
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(box().value).toBe('brea');
  });
  it('shows only visible pages and navigates on Enter', () => {
    renderSearch();
    type('brea');
    expect(optionTexts()).toEqual(['Breakdown Roster', 'Recovery & Breakdown']);
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/recoveries');
  });
  it('shows a page-only empty state below the record minimum', () => {
    renderSearch();
    type('z');
    expect(screen.getByText('No matching pages')).toBeTruthy();
    expect(live().textContent).toBe('No matching pages.');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('shows an empty state after records settle and clears on Escape', async () => {
    renderSearch();
    type('zzz');
    expect(screen.getByText('Searching vehicles, jobs, customers…')).toBeTruthy();
    await debounce();
    await reply(0, ok('zzz', []));
    expect(live().textContent).toBe('No pages or records match.');
    expect(screen.getByText('No pages or records match “zzz”')).toBeTruthy();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(box().getAttribute('aria-expanded')).toBe('false');
    expect(box().getAttribute('aria-controls')).toBeNull();
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(box().value).toBe('');
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('PageSearch — never searches on focus', () => {
  it('focus and ⌘K fetch nothing; type, blur, re-focus → still exactly one fetch', async () => {
    autoReply = (q) => ok(q);
    renderSearch();
    fireEvent.focus(box());
    await debounce();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    vi.advanceTimersToNextFrame();
    await debounce();
    expect(fetchMock).toHaveBeenCalledTimes(0);

    fireEvent.change(box(), { target: { value: 'brea' } });
    await debounce();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.blur(box());
    fireEvent.focus(box());
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    vi.advanceTimersToNextFrame();
    await debounce();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // The retained query shows its cached records again.
    expect(screen.getByRole('group', { name: 'Vehicles' })).toBeTruthy();
  });
});

describe('PageSearch — grouped records', () => {
  async function withRecords(groups: SearchGroup[] = [VEHICLES]) {
    renderSearch();
    type('brea');
    await debounce();
    await reply(0, ok('brea', groups));
  }

  it('renders role=group per entity with a label, and activedescendant tracks aria-selected', async () => {
    await withRecords([VEHICLES, JOBS]);
    expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-labelledby') && document.getElementById(g.getAttribute('aria-labelledby')!)?.textContent))
      .toEqual(['Pages', 'Vehicles', 'Jobs']);
    const vehicles = screen.getByRole('group', { name: 'Vehicles' });
    expect(within(vehicles).getAllByRole('option')[0].textContent).toBe('SBA1234X Toyota Hiace · ACME Pte Ltd');
    expect(within(screen.getByRole('group', { name: 'Jobs' })).getByText('Pending')).toBeTruthy();
    expect(box().getAttribute('aria-controls')).toBe(screen.getByRole('listbox').id);
    expect(box().getAttribute('aria-activedescendant')).toBe(selected()!.id);
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(box().getAttribute('aria-activedescendant')).toBe(selected()!.id);
  });

  it('ArrowDown crosses from the last page into the first vehicle; Home/End jump; wraps', async () => {
    await withRecords();
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(selected()!.textContent).toBe('Recovery & Breakdown');
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(selected()!.textContent).toContain('SBA1234X');
    fireEvent.keyDown(box(), { key: 'End' });
    expect(selected()!.textContent).toBe('SBA9999Z');
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(selected()!.textContent).toBe('Breakdown Roster');
    fireEvent.keyDown(box(), { key: 'ArrowUp' });
    expect(selected()!.textContent).toBe('SBA9999Z');
    fireEvent.keyDown(box(), { key: 'Home' });
    expect(selected()!.textContent).toBe('Breakdown Roster');
  });

  it('Enter on a vehicle opens its href', async () => {
    await withRecords();
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/vehicle-history?vehicle=SBA1234X');
    expect(box().value).toBe('');
  });

  it('records arriving later keep the highlighted page active (key-based)', async () => {
    renderSearch();
    type('brea');
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(selected()!.textContent).toBe('Recovery & Breakdown');
    await debounce();
    await reply(0, ok('brea'));
    expect(screen.getByRole('group', { name: 'Vehicles' })).toBeTruthy();
    expect(selected()!.textContent).toBe('Recovery & Breakdown');
  });

  it('Escape aborts the in-flight request and clears', async () => {
    renderSearch();
    type('brea');
    await debounce();
    expect(pending).toHaveLength(1);
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(pending[0].signal.aborted).toBe(true);
    expect(box().value).toBe('');
  });
});

describe('PageSearch — live region and errors', () => {
  it('announces settled counts only, never while loading', async () => {
    renderSearch();
    type('brea');
    await debounce();
    expect(live().textContent).toBe('');
    await reply(0, ok('brea', [VEHICLES, JOBS]));
    expect(live().textContent).toBe('5 results: 2 pages, 2 vehicles, 1 job.');

    fireEvent.change(box(), { target: { value: 'break' } });
    await debounce();
    // Loading the new query: the previous announcement stands.
    expect(live().textContent).toBe('5 results: 2 pages, 2 vehicles, 1 job.');
    await reply(1, ok('break', []));
    expect(live().textContent).toBe('2 results: 2 pages.');
  });

  it('error → Retry is keyboard-reachable and Enter refetches', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderSearch();
    type('zzz');
    await debounce();
    await reply(0, { success: false, error: 'boom' }, 500);
    expect(live().textContent).toBe('Record search failed. Retry is available.');
    expect(optionTexts()).toEqual(['Couldn’t search records — Retry']);
    expect(screen.getByRole('group', { name: 'Records' })).toBeTruthy();
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(box().value).toBe('zzz');
    await debounce();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await reply(1, ok('zzz'));
    expect(screen.getByRole('group', { name: 'Vehicles' })).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it('partial failure shows records and a Retry option', async () => {
    renderSearch();
    type('brea');
    await debounce();
    await reply(0, ok('brea', [VEHICLES], ['job']));
    expect(optionTexts().at(-1)).toBe('Couldn’t search records — Retry');
    expect(live().textContent).toContain('Retry is available.');
  });
});

describe('PageSearch — unsaved-edit guard', () => {
  const MESSAGE = 'You have unsaved changes. Leave without saving?';

  it('a page jump asks first and stays put when the user cancels', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderSearch(true);
    type('brea');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(confirm).toHaveBeenCalledWith(MESSAGE);
    expect(push).not.toHaveBeenCalled();
    expect(box().value).toBe('brea');
    confirm.mockRestore();
  });

  it('a page jump proceeds when the user confirms', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderSearch(true);
    type('brea');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/breakdown-roster');
    confirm.mockRestore();
  });

  it('a record jump asks first; cancel keeps the edits, confirm navigates', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderSearch(true);
    type('brea');
    await debounce();
    await reply(0, ok('brea'));
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.mouseDown(screen.getAllByRole('option').find((o) => o.textContent?.startsWith('SBA9999Z'))!);
    expect(push).toHaveBeenCalledWith('/vehicle-history?vehicle=SBA9999Z');
    confirm.mockRestore();
  });

  it('does not ask when nothing is unsaved', () => {
    const confirm = vi.spyOn(window, 'confirm');
    renderSearch(false);
    type('brea');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(confirm).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith('/breakdown-roster');
    confirm.mockRestore();
  });

  it('refuses an unsafe record href even if the server sent one', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderSearch();
    type('zzz');
    await debounce();
    const evil = { ...VEHICLES, hits: [{ ...VEHICLES.hits[0], href: '/\t/evil.com' }] };
    await reply(0, ok('zzz', [evil]));
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).not.toHaveBeenCalled();
    err.mockRestore();
  });
});
