// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/hooks/useEditableFields', () => ({ useEditableFields: () => null }));
vi.mock('@/hooks/useModulePermissions', () => ({
  useModulePermissions: () => ({ canView: true, canCreate: false, canDo: () => false }),
}));

import FleetListingTab from './FleetListingTab';

const EMPTY = { success: true, data: [], meta: { total: 0, page: 1, limit: 200, totalPages: 0 } };

function renderTab(props: React.ComponentProps<typeof FleetListingTab>) {
  const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => EMPTY }));
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><FleetListingTab {...props} /></QueryClientProvider>);
  return fetchMock;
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
