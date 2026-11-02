// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import FleetListingTab from './FleetListingTab';

/**
 * Characterization of the fleet listing tab (all three fleet tabs share it).
 * Written before saved views landed so the listing's existing behaviour —
 * server-side filters/sort/pagination, desktop table, mobile cards and row
 * actions — is pinned down independently of the views feature.
 */

const VEHICLES = [
  { id: 'v1', vehicleNumber: 'SBA1234A', vehicleType: 'PV', customerName: 'Acme Pte Ltd', model: 'Corolla', cceOwner: 'Alice', backupCce: 'Bob', salesman: 'Carol', servicingOverdue: '' },
  { id: 'v2', vehicleNumber: 'SBB5678B', vehicleType: 'CV', customerName: 'Beta Logistics', model: 'Hiace', cceOwner: 'Dan', backupCce: '', salesman: '', servicingOverdue: '' },
];

let fleetUrls: string[] = [];

function stubFetch() {
  fleetUrls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/fleet?')) {
      fleetUrls.push(url);
      return new Response(JSON.stringify({ success: true, data: VEHICLES, meta: { total: 2, page: 1, limit: 200, totalPages: 1 } }));
    }
    if (url.startsWith('/api/me/permissions')) {
      return new Response(JSON.stringify({ success: true, data: { mode: 'v2', editableFields: { 'fleet-listing': [] }, modules: { 'fleet-listing': { canView: true, canCreate: true, actions: null } } } }));
    }
    if (url.startsWith('/api/auth/me')) {
      return new Response(JSON.stringify({ success: true, user: { id: 7 } }));
    }
    if (url.startsWith('/api/user-preferences')) {
      return new Response(JSON.stringify({ success: true, data: { key: 'x', value: null } }));
    }
    return new Response(JSON.stringify({ success: true, data: [] }));
  }));
}

function renderTab(props: React.ComponentProps<typeof FleetListingTab> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><FleetListingTab {...props} /></QueryClientProvider>);
}

function desktopTable() {
  return screen.getAllByRole('table')[0];
}

beforeEach(stubFetch);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('FleetListingTab (characterization)', () => {
  it('renders the 8 desktop columns in order and every row', async () => {
    renderTab();
    await screen.findAllByText('SBA1234A');
    const headers = within(desktopTable()).getAllByRole('columnheader').map((th) => th.textContent?.replace(/[▲▼⇅]/g, '').trim());
    expect(headers).toEqual(['Vehicle', 'Customer', 'Model', 'CCE', 'Backup', 'Salesperson', 'Servicing', 'Dispatch']);
    const bodyRows = within(desktopTable()).getAllByRole('row').slice(1);
    expect(bodyRows).toHaveLength(2);
    expect(within(bodyRows[0]).getByText('Acme Pte Ltd')).toBeTruthy();
    expect(within(bodyRows[0]).getByText('Corolla')).toBeTruthy();
    expect(within(bodyRows[1]).getByText('Beta Logistics')).toBeTruthy();
  });

  it('requests page 1 with the page size and no sort by default', async () => {
    renderTab({ excludeCustomer: 'IDLE' });
    await screen.findAllByText('SBA1234A');
    expect(fleetUrls[0]).toBe('/api/fleet?excludeCustomer=IDLE&page=1&limit=200');
  });

  it('sorts server-side and toggles direction on a second click', async () => {
    renderTab();
    await screen.findAllByText('SBA1234A');
    fireEvent.click(within(desktopTable()).getByRole('button', { name: 'Sort by Customer' }));
    await waitFor(() => expect(fleetUrls.at(-1)).toContain('sort=customerName&dir=asc'));
    await screen.findAllByText('SBA1234A');
    fireEvent.click(within(desktopTable()).getByRole('button', { name: 'Sort by Customer' }));
    await waitFor(() => expect(fleetUrls.at(-1)).toContain('sort=customerName&dir=desc'));
  });

  it('applies the CCE filter server-side (debounced) and resets to page 1', async () => {
    renderTab();
    await screen.findAllByText('SBA1234A');
    fireEvent.change(screen.getByLabelText('Filter by CCE'), { target: { value: 'Alice' } });
    await waitFor(() => expect(fleetUrls.at(-1)).toContain('cce=Alice'), { timeout: 2000 });
    expect(fleetUrls.at(-1)).toContain('page=1');
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeTruthy();
  });

  it('expands a row into the detail body spanning every column', async () => {
    renderTab();
    await screen.findAllByText('SBA1234A');
    const row = within(desktopTable()).getAllByRole('row')[1];
    fireEvent.click(row);
    const detailCell = within(desktopTable()).getAllByRole('row')[2].querySelector('td');
    expect(detailCell?.getAttribute('colspan')).toBe('8');
  });

  it('keeps the dispatch action per row and does not expand when it is clicked', async () => {
    renderTab();
    await screen.findAllByText('SBA1234A');
    const rows = within(desktopTable()).getAllByRole('row').slice(1);
    const dispatch = within(rows[0]).getByText('Dispatch');
    fireEvent.click(dispatch);
    expect(within(desktopTable()).getAllByRole('row')).toHaveLength(3);
  });

  it('renders mobile cards independent of the desktop table', async () => {
    renderTab();
    await screen.findAllByText('SBA1234A');
    const cards = screen.getAllByRole('button', { expanded: false }).filter((el) => el.tagName === 'DIV');
    expect(cards).toHaveLength(2);
    expect(within(cards[0]).getByText('Model: Corolla')).toBeTruthy();
    expect(within(cards[0]).getByText('Dispatch')).toBeTruthy();
  });

  it('shows + New Vehicle when the module allows create', async () => {
    renderTab();
    await screen.findAllByText('SBA1234A');
    expect(await screen.findByRole('button', { name: '+ New Vehicle' })).toBeTruthy();
  });

  it('renders no saved-views control and no inline style attributes without viewsTableId', async () => {
    const { container } = renderTab();
    await screen.findAllByText('SBA1234A');
    expect(screen.queryByRole('button', { name: /^Views/ })).toBeNull();
    expect(container.querySelectorAll('[style]')).toHaveLength(0);
    expect(fleetUrls.some((u) => u.includes('user-preferences'))).toBe(false);
  });
});
