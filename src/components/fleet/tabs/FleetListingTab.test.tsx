// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import FleetListingTab from './FleetListingTab';
import { FLEET_LISTING_TABLE_ID, fleetListingViewsConfig } from './fleetListing.columns';
import { FLEET_LISTING_SORTABLE } from '@/lib/fleetListingSort';

const VIEW_ID = '11111111-1111-4111-8111-111111111111';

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
let prefCalls: Array<{ method: string; url: string }> = [];
let storedViews: unknown = null;

function stubFetch() {
  fleetUrls = [];
  prefCalls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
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
      prefCalls.push({ method: init?.method ?? 'GET', url });
      if (init?.method === 'PUT') {
        storedViews = JSON.parse(String(init.body)).value;
        return new Response(JSON.stringify({ success: true }));
      }
      return new Response(JSON.stringify({ success: true, data: { key: 'x', value: storedViews } }));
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

beforeEach(() => { storedViews = null; stubFetch(); });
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
    expect(prefCalls).toHaveLength(0);
  });
});

describe('FleetListingTab with saved views (CCE tab)', () => {
  const cce = () => renderTab({ viewsTableId: FLEET_LISTING_TABLE_ID });
  const headerLabels = () => within(desktopTable()).getAllByRole('columnheader').map((th) => th.textContent?.replace(/[▲▼⇅]/g, '').trim());

  it('only offers sorting on keys the API whitelists', () => {
    const sortable = fleetListingViewsConfig(FLEET_LISTING_TABLE_ID).columns.filter((c) => c.sortable).map((c) => c.key);
    expect(sortable.every((k) => Object.hasOwn(FLEET_LISTING_SORTABLE, k))).toBe(true);
  });

  it('Standard layout keeps today\'s columns, rows, cards and actions, with no style attributes', async () => {
    const { container } = cce();
    await screen.findAllByText('SBA1234A');
    await waitFor(() => expect(prefCalls).toHaveLength(1));
    expect(prefCalls[0].url).toBe('/api/user-preferences?key=table-views%3Afleet-cce-listing');
    expect(headerLabels()).toEqual(['Vehicle', 'Customer', 'Model', 'CCE', 'Backup', 'Salesperson', 'Servicing', 'Dispatch']);
    expect(within(desktopTable()).getAllByRole('row')).toHaveLength(3);
    expect(within(desktopTable()).getAllByText('Dispatch').length).toBeGreaterThan(1);
    expect(screen.getAllByRole('button', { expanded: false }).filter((el) => el.tagName === 'DIV')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Views: Standard' })).toBeTruthy();
    // Widths through classes + a generated rule, never style attributes.
    const th = within(desktopTable()).getAllByRole('columnheader');
    expect(th[0].className).toContain('fc-cw-0');
    expect(th[7].className).toContain('fc-cw-7');
    expect(desktopTable().className).toMatch(/\bfc-rt\b/);
    expect(container.querySelectorAll('[style]')).toHaveLength(0);
    const cls = desktopTable().className.split(' ').find((c) => c.startsWith('csp-'))!;
    const rule = [...document.head.querySelectorAll('style')].map((el) => el.textContent ?? '').find((t) => t.startsWith(`.${cls}{`));
    expect(rule).toContain('--fc-cw-0:176px');
    expect(rule).toContain('--fc-rt-w:1312px');
    // Sort headers now expose aria-sort.
    expect(th[1].getAttribute('aria-sort')).toBe('none');
  });

  it('restores the last view: filters go to the server on page 1 and hidden columns leave the table', async () => {
    storedViews = {
      v: 1,
      activeViewId: VIEW_ID,
      views: [{
        id: VIEW_ID, name: 'PV only', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
        columns: [{ key: 'customerName', visible: false }, { key: 'model', visible: true, width: 260 }],
        sort: { key: 'model', dir: 'desc' }, filters: { type: 'PV' },
      }],
    };
    cce();
    await waitFor(() => expect(fleetUrls.at(-1)).toContain('type=PV'));
    expect(fleetUrls.at(-1)).toContain('sort=model&dir=desc');
    expect(fleetUrls.at(-1)).toContain('page=1');
    await screen.findAllByText('SBA1234A');
    expect(await screen.findByRole('button', { name: 'Views: PV only' })).toBeTruthy();
    expect(headerLabels()).toEqual(['Vehicle', 'Model', 'CCE', 'Backup', 'Salesperson', 'Servicing', 'Dispatch']);
    fireEvent.click(within(desktopTable()).getAllByRole('row')[1]);
    expect(within(desktopTable()).getAllByRole('row')[2].querySelector('td')?.getAttribute('colspan')).toBe('7');
    // Mobile cards are independent of desktop columns.
    const cards = screen.getAllByRole('button').filter((el) => el.tagName === 'DIV' && el.hasAttribute('aria-expanded'));
    expect(within(cards[0]).getByText('Acme Pte Ltd')).toBeTruthy();
  });

  it('keeps Dispatch and Vehicle locked in the column manager', async () => {
    cce();
    await screen.findAllByText('SBA1234A');
    fireEvent.click(await screen.findByRole('button', { name: 'Views: Standard' }));
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByRole('checkbox', { name: /Dispatch/ }) as HTMLInputElement).disabled).toBe(true);
    expect((within(dialog).getByRole('checkbox', { name: /Vehicle/ }) as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Customer' }));
    expect(screen.getByRole('button', { name: 'Views: Standard, unsaved changes' })).toBeTruthy();
    expect(prefCalls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });

  it('a column resize by keyboard does not sort or refetch', async () => {
    cce();
    await screen.findAllByText('SBA1234A');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Views: Standard' })).toBeTruthy());
    const before = fleetUrls.length;
    const handle = within(desktopTable()).getByRole('separator', { name: 'Resize Customer column' });
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(within(desktopTable()).getByRole('separator', { name: 'Resize Customer column' }).getAttribute('aria-valuenow')).toBe('230');
    expect(fleetUrls.length).toBe(before);
  });
});
