// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Rows stand-in: one button that stages an inline edit through the real
// useStagedEdits buffer, so the test can prove staged edits survive a reseed.
vi.mock('./FleetListingRows', () => ({
  FleetDesktopTable: ({ handleSave }: { handleSave: (id: string, f: string, v: string) => void }) => (
    <button type="button" onClick={() => handleSave('v1', 'model', 'Hiace')}>stage edit</button>
  ),
  FleetMobileCards: () => null,
}));
vi.mock('@/hooks/useEditableFields', () => ({ useEditableFields: () => null }));
vi.mock('@/hooks/useModulePermissions', () => ({
  useModulePermissions: () => ({ canView: true, canCreate: false, canDo: () => false }),
}));

import FleetListingTab from './FleetListingTab';

const EMPTY = { success: true, data: [], meta: { total: 0, page: 1, limit: 200, totalPages: 0 } };

const ONE_ROW = { ...EMPTY, data: [{ id: 'v1', vehicleNo: 'SBA1234X' }], meta: { ...EMPTY.meta, total: 1, totalPages: 1 } };

function renderTab(props: React.ComponentProps<typeof FleetListingTab>, body: unknown = EMPTY) {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => ({
    ok: true, status: 200, json: async () => (init?.method === 'PATCH' ? { success: true } : body),
  }));
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (p: typeof props) => <QueryClientProvider client={client}><FleetListingTab {...p} /></QueryClientProvider>;
  const view = render(tree(props));
  return Object.assign(fetchMock, { rerenderWith: (p: typeof props) => view.rerender(tree(p)) });
}

const fleetCalls = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith('/api/fleet?'));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('FleetListingTab initialSearch (top-bar search deep link)', () => {
  it('seeds the search box and the first request’s q=', async () => {
    const fetchMock = renderTab({ excludeCustomer: 'IDLE', initialSearch: 'SBA1234X' });
    await waitFor(() => expect(fleetCalls(fetchMock).length).toBeGreaterThan(0));
    const url = new URL(fleetCalls(fetchMock)[0], 'http://x');
    expect(url.searchParams.get('q')).toBe('SBA1234X');
    expect(url.searchParams.get('excludeCustomer')).toBe('IDLE');
    expect(document.querySelector<HTMLInputElement>('input[value="SBA1234X"]')).toBeTruthy();
  });

  it('without a seed, requests the unfiltered listing', async () => {
    const fetchMock = renderTab({ excludeCustomer: 'IDLE' });
    await waitFor(() => expect(fleetCalls(fetchMock).length).toBeGreaterThan(0));
    expect(new URL(fleetCalls(fetchMock)[0], 'http://x').searchParams.has('q')).toBe(false);
  });
});

describe('FleetListingTab reseed (no remount)', () => {
  it('a new initialSearch reseeds the box and the query while staged edits and the save bar survive', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const fetchMock = renderTab({ excludeCustomer: 'IDLE', initialSearch: 'SBA1' }, ONE_ROW);
      for (let i = 0; i < 5; i++) await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      fireEvent.click(screen.getByRole('button', { name: 'stage edit' }));
      expect(screen.getByText('Auto-saving…')).toBeTruthy();
      const { hasUnsavedStagedEdits } = await import('@/hooks/useStagedEdits');
      expect(hasUnsavedStagedEdits()).toBe(true);

      fetchMock.rerenderWith({ excludeCustomer: 'IDLE', initialSearch: 'SBA2' });
      expect(document.querySelector<HTMLInputElement>('input[value="SBA2"]')).toBeTruthy();
      // Same instance: the staged edit and its save bar are still there.
      expect(screen.getByText('Auto-saving…')).toBeTruthy();
      expect(hasUnsavedStagedEdits()).toBe(true);
      expect(fetchMock.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === 'PATCH')).toBe(false);

      await act(async () => { await vi.advanceTimersByTimeAsync(400); });
      const urls = fleetCalls(fetchMock).map((u) => new URL(u, 'http://x').searchParams.get('q'));
      expect(urls).toContain('SBA2');
    } finally {
      vi.useRealTimers();
    }
  });
});
