// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const nav = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => '/fleet',
  useRouter: () => ({ replace: (url: string) => { nav.search = url.split('?')[1] ?? ''; } }),
}));
vi.mock('@/hooks/useModulePermissions', () => ({ useModulePermissions: () => ({ canCreate: true, canDo: () => true }) }));
vi.mock('@/hooks/useEditableFields', () => ({ useEditableFields: () => null }));

import GenericFleetTab from './GenericFleetTab';
import FleetListingTab from './FleetListingTab';
import { GENERIC_FLEET_TABS } from './genericFleetTabs';

type Replies = Record<string, unknown>;
function stubFetch(replies: Replies) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const key = Object.keys(replies).find((k) => String(url).startsWith(k));
    return new Response(JSON.stringify(key ? replies[key] : { success: true, data: [] }));
  }));
}

function renderTab(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => { nav.search = ''; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('generic fleet register', () => {
  it('explains where an empty register gets its data', async () => {
    stubFetch({ '/api/fleet/vep': { success: true, data: [] } });
    renderTab(<GenericFleetTab tabId="vep" {...GENERIC_FLEET_TABS.vep} />);
    await waitFor(() => expect(screen.getByText('No VEP records yet')).toBeTruthy());
    expect(screen.getByText(/imported from the ops workbook/)).toBeTruthy();
  });

  it('shows rows with sortable headers, an export and editable cells', async () => {
    stubFetch({ '/api/fleet/obu': { success: true, data: [{ id: 'o1', vehicleNumber: 'SBA1A', obuLabel: 'L1', sortStatus: 'Done' }] } });
    renderTab(<GenericFleetTab tabId="obu" {...GENERIC_FLEET_TABS.obu} />);
    await waitFor(() => expect(screen.getAllByText('SBA1A').length).toBeGreaterThan(0));
    expect(screen.getByRole('button', { name: 'Sort by OBU label' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Export/ }).getAttribute('href')).toBe('/api/fleet/export/obu');
    expect(screen.getAllByRole('button', { name: 'Edit OBU label' }).length).toBeGreaterThan(0);
  });
});

describe('fleet listing', () => {
  const vehicle = { id: 'SBA1A', vehicleNumber: 'SBA1A', customerName: 'IDLE', salesman: 'TOM', cceOwner: 'ALICE', servicingOverdue: '4.Overdue' };
  const facets = { success: true, data: { types: [{ value: 'PV', label: 'PV', count: 1 }], servicing: [{ value: '4.Overdue', count: 1 }], cces: [{ value: 'ALICE', count: 1 }] } };

  it('opens an old Active fleet listing link with "Assigned only" on', async () => {
    nav.search = 'tab=fleet-listing';
    stubFetch({ '/api/fleet/facets': facets, '/api/fleet?': { success: true, data: [vehicle], meta: { total: 1, page: 1, limit: 50, totalPages: 1 } } });
    renderTab(<FleetListingTab variant="cce" />);
    await waitFor(() => expect(screen.getAllByText('SBA1A').length).toBeGreaterThan(0));
    const listCall = vi.mocked(fetch).mock.calls.map(([u]) => String(u)).find((u) => u.startsWith('/api/fleet?'));
    expect(listCall).toContain('excludeCustomer=IDLE');
    expect((screen.getByRole('checkbox', { name: 'Assigned only' }) as HTMLInputElement).checked).toBe(true);
  });

  it('hides Customer and Salesperson on IDLE and offers Open rental', async () => {
    stubFetch({ '/api/fleet/facets': facets, '/api/fleet?': { success: true, data: [vehicle], meta: { total: 1, page: 1, limit: 50, totalPages: 1 } } });
    renderTab(<FleetListingTab variant="idle" />);
    await waitFor(() => expect(screen.getAllByText('SBA1A').length).toBeGreaterThan(0));
    expect(screen.queryByRole('columnheader', { name: /Customer/ })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: /Salesperson/ })).toBeNull();
    expect(screen.getAllByRole('button', { name: /Open rental/ }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('checkbox', { name: 'Assigned only' })).toBeNull();
  });
});
