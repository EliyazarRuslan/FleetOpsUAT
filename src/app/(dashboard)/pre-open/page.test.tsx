// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const nav = vi.hoisted(() => ({ search: '', push: vi.fn() }));
const perms = vi.hoisted(() => ({ loaded: true, canView: true, actions: [] as string[] }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push, replace: nav.push }),
}));
vi.mock('@/hooks/useModulePermissions', () => ({
  useModulePermissions: () => ({
    loaded: perms.loaded,
    canView: perms.canView,
    canCreate: true,
    canEdit: () => true,
    canDo: (a: string) => perms.actions.includes(a),
  }),
}));

import PreopenPage from './page';

const LIST = { rows: [], total: 0, page: 1, pageSize: 25, counts: { prep: 4, qc: 2 }, unlogged: [] };
const fetchMock = vi.fn();

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PreopenPage />
    </QueryClientProvider>,
  );

const tabNames = () => screen.getAllByRole('tab').map((t) => t.textContent);

beforeEach(() => {
  nav.search = '';
  nav.push.mockReset();
  perms.loaded = true;
  perms.canView = true;
  perms.actions = [];
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: LIST }) }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('/pre-open page shell', () => {
  it("shows the no-access state and loads nothing when the user can't view the module", () => {
    perms.canView = false;
    renderPage();
    expect(screen.getByRole('heading', { name: 'Pre-Open QC' })).toBeTruthy();
    expect(screen.getByText("You can't view pre-open checks")).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows Prep / QC / All with the badge counts for a QC Lead', async () => {
    perms.actions = ['preopen:qc-sign'];
    renderPage();
    expect(screen.getByRole('heading', { name: 'Pre-Open QC' })).toBeTruthy();
    await waitFor(() => expect(tabNames()).toEqual(['Prep4', 'QC2', 'All']));
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/pre-open?tab=prep');
    expect(screen.getByRole('tab', { name: /Prep/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('keeps the QC tab visible, read-only, to viewers without preopen:qc-sign', async () => {
    renderPage();
    await waitFor(() => expect(tabNames()).toEqual(['Prep4', 'QC2', 'All']));
  });

  it('selects the tab in the URL and loads that queue', async () => {
    nav.search = 'tab=qc';
    renderPage();
    await waitFor(() => expect(screen.getByRole('tab', { name: /QC/ }).getAttribute('aria-selected')).toBe('true'));
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/pre-open?tab=qc');
  });

  it('switching tabs pushes the new tab and drops the page, status and open check', async () => {
    nav.search = 'tab=all&status=IN_PREP&page=3&check=7d0c2a4e-1b2c-4d3e-8f9a-0b1c2d3e4f5a';
    renderPage();
    await screen.findByRole('tab', { name: /Prep/ });
    fireEvent.click(screen.getByRole('tab', { name: /Prep/ }));
    expect(nav.push).toHaveBeenCalledWith('/pre-open', { scroll: false });
    fireEvent.click(screen.getByRole('tab', { name: /QC/ }));
    expect(nav.push).toHaveBeenLastCalledWith('/pre-open?tab=qc', { scroll: false });
  });
});
