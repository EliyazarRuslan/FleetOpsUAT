// @vitest-environment jsdom
import React, { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/**
 * Saved views on the CCE fleet listing (shared FleetDataTable). The URL owns
 * search / sort / filters (useTableUrl); a view saves and restores exactly that
 * plus column visibility, order and widths.
 */
const nav = vi.hoisted(() => {
  let qs = '';
  const subs = new Set<() => void>();
  return {
    get qs() { return qs; },
    set(next: string) {
      qs = next;
      window.history.replaceState(null, '', `/fleet${next ? `?${next}` : ''}`);
      subs.forEach((fn) => fn());
    },
    subscribe(fn: () => void) { subs.add(fn); return () => subs.delete(fn); },
    replace: vi.fn(),
  };
});
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(useSyncExternalStore(nav.subscribe, () => nav.qs, () => nav.qs)),
  usePathname: () => '/fleet',
  useRouter: () => ({
    replace: (href: string) => { nav.replace(href); nav.set(href.split('?')[1] ?? ''); },
    push: vi.fn(),
  }),
}));

import FleetListingTab from './FleetListingTab';
import { fleetListingViewsConfig } from './fleetListing.columns';
import { FLEET_LISTING_SORTABLE } from '@/lib/fleetListingSort';

const VIEW_ID = '11111111-1111-4111-8111-111111111111';
const VEHICLES = [
  { id: 'v1', vehicleNumber: 'SBA1234A', vehicleType: 'PV', customerName: 'Acme Pte Ltd', model: 'Corolla', cceOwner: 'Alice', backupCce: 'Bob', salesman: 'Carol', servicingOverdue: '' },
  { id: 'v2', vehicleNumber: 'SBB5678B', vehicleType: 'CV', customerName: 'Beta Logistics', model: 'Hiace', cceOwner: 'Dan', backupCce: 'Eve', salesman: 'Fay', servicingOverdue: '' },
];

let fleetUrls: string[] = [];
let prefCalls: Array<{ method: string; url: string }> = [];
let storedViews: unknown = null;

function stubFetch(total = VEHICLES.length) {
  fleetUrls = [];
  prefCalls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('/api/fleet?')) {
      fleetUrls.push(url);
      return new Response(JSON.stringify({ success: true, data: VEHICLES, meta: { total, page: 1, limit: 50, totalPages: Math.ceil(total / 50) } }));
    }
    if (url.startsWith('/api/me/permissions')) {
      return new Response(JSON.stringify({ success: true, data: { mode: 'v2', editableFields: { 'fleet-listing': [] }, modules: { 'fleet-listing': { canView: true, canCreate: true, actions: null } } } }));
    }
    if (url.startsWith('/api/auth/me')) return new Response(JSON.stringify({ success: true, user: { id: 7 } }));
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

function renderTab(variant: 'cce' | 'idle' = 'cce') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><FleetListingTab variant={variant} /></QueryClientProvider>);
}
const desktopTable = () => screen.getByRole('table', { name: 'Vehicles' });
const headerLabels = () => within(desktopTable()).getAllByRole('columnheader').map((th) => th.textContent?.replace(/[▲▼⇅]/g, '').trim());

beforeEach(() => { storedViews = null; nav.set(''); nav.replace.mockClear(); stubFetch(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('FleetListingTab saved views (CCE listing)', () => {
  it('keeps the filtered fleet export independent of the loaded page', async () => {
    nav.set('type=PV');
    stubFetch(4210);
    renderTab();
    await screen.findAllByText('SBA1234A');
    const link = screen.getByRole('link', { name: /Export \(\.xlsx\).*Current filters/ });
    expect(link.getAttribute('href')).toMatch(/^\/api\/fleet\/export\/cce-fleet-listing/);
  });

  it('only offers sorting on keys the API whitelists, under the URL sort keys', () => {
    const sortable = fleetListingViewsConfig.columns.filter((c) => c.sortable).map((c) => c.key);
    expect(sortable.length).toBeGreaterThan(0);
    expect(sortable.every((k) => Object.hasOwn(FLEET_LISTING_SORTABLE, k))).toBe(true);
  });

  it('Standard keeps the adaptive DataTable with resize handles and no style attributes', async () => {
    const { container } = renderTab();
    await screen.findAllByText('SBA1234A');
    const toolbar = container.querySelector('[data-toolbar]');
    expect(toolbar?.querySelector(':scope > [data-toolbar-search] input')).toBeTruthy();
    expect(toolbar?.classList).toContain('items-stretch');
    expect(toolbar?.classList).toContain('sm:items-center');
    await waitFor(() => expect(prefCalls).toHaveLength(1));
    expect(prefCalls[0].url).toBe('/api/user-preferences?key=table-views%3Afleet-cce-listing');
    expect(await screen.findByRole('button', { name: 'Views: Standard' })).toBeTruthy();
    expect(headerLabels()).toEqual(['Vehicle', 'Customer', 'Model', 'CCE', 'Backup CCE', 'Salesperson', 'Servicing', 'Dispatch']);
    // Adaptive: no fixed-layout class, production's responsive column classes stay.
    expect(desktopTable().className).not.toMatch(/\bfc-rt\b/);
    expect(within(desktopTable()).getAllByRole('columnheader')[2].className).toContain('2xl:table-cell');
    expect(within(desktopTable()).getByRole('separator', { name: 'Resize Customer column' })).toBeTruthy();
    expect(container.querySelectorAll('[style]')).toHaveLength(0);
  });

  it('restores the last view through the URL: filters and sort, hidden columns, fixed widths', async () => {
    storedViews = {
      v: 1,
      activeViewId: VIEW_ID,
      views: [{
        id: VIEW_ID, name: 'PV only', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
        columns: [{ key: 'customerName', visible: false }, { key: 'model', visible: true, width: 260 }],
        sort: { key: 'model', dir: 'desc' },
        // Saved on the old listing: overdue=servicing is today's "Due or overdue" servicing filter.
        filters: { type: 'PV', overdue: 'servicing' },
      }],
    };
    renderTab();
    await waitFor(() => expect(fleetUrls.at(-1)).toContain('type=PV'));
    expect(nav.qs).toContain('sort=model');
    expect(nav.qs).toContain('dir=desc');
    expect(nav.qs).toContain('svc=due-or-overdue');
    expect(fleetUrls.at(-1)).toContain('due-or-overdue');
    expect(await screen.findByRole('button', { name: 'Views: PV only' })).toBeTruthy();
    // The migrated filter matches the view, so restoring it is not an unsaved change.
    expect(screen.queryByRole('button', { name: 'Views: PV only, unsaved changes' })).toBeNull();
    await screen.findAllByText('SBA1234A');
    expect(headerLabels()).toEqual(['Vehicle', 'Model', 'CCE', 'Backup CCE', 'Salesperson', 'Servicing', 'Dispatch']);
    // A saved view uses fixed widths: one nonced width class, never style attributes.
    expect(desktopTable().className).toMatch(/\bfc-rt\b/);
    const cls = desktopTable().className.split(' ').find((c) => c.startsWith('csp-'))!;
    const rule = [...document.head.querySelectorAll('style')].map((el) => el.textContent ?? '').find((t) => t.startsWith(`.${cls}{`));
    expect(rule).toContain('--fc-cw-2:260px');
  });

  it('the toolbar Columns chooser drives the view (one visibility system)', async () => {
    renderTab();
    await screen.findAllByText('SBA1234A');
    await screen.findByRole('button', { name: 'Views: Standard' });
    fireEvent.click(screen.getByRole('button', { name: /^Columns/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Customer' }));
    expect(headerLabels()).not.toContain('Customer');
    expect(screen.getByRole('button', { name: 'Views: Standard, unsaved changes' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Columns · 1 hidden/ })).toBeTruthy();
    expect(prefCalls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });

  it('keeps Dispatch and Vehicle locked in the view manager', async () => {
    renderTab();
    await screen.findAllByText('SBA1234A');
    fireEvent.click(await screen.findByRole('button', { name: 'Views: Standard' }));
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByRole('checkbox', { name: /Dispatch/ }) as HTMLInputElement).disabled).toBe(true);
    expect((within(dialog).getByRole('checkbox', { name: /Vehicle/ }) as HTMLInputElement).disabled).toBe(true);
  });

  it('a keyboard resize switches to fixed widths without sorting or refetching', async () => {
    renderTab();
    await screen.findAllByText('SBA1234A');
    await screen.findByRole('button', { name: 'Views: Standard' });
    const before = fleetUrls.length;
    fireEvent.keyDown(within(desktopTable()).getByRole('separator', { name: 'Resize Customer column' }), { key: 'ArrowRight' });
    expect(within(desktopTable()).getByRole('separator', { name: 'Resize Customer column' }).getAttribute('aria-valuenow')).toBe('230');
    expect(desktopTable().className).toMatch(/\bfc-rt\b/);
    expect(fleetUrls.length).toBe(before);
  });

  it('the Idle tab has no saved views: production picker, no preference reads', async () => {
    renderTab('idle');
    await screen.findAllByText('SBA1234A');
    expect(screen.queryByRole('button', { name: /^Views:/ })).toBeNull();
    expect(prefCalls).toHaveLength(0);
    expect(within(desktopTable()).queryByRole('separator')).toBeNull();
  });
});
