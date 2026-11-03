// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TableViewManager from '@/components/table-views/TableViewManager';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import SlotTablePanel from './SlotTablePanel';
import { useSlotTableViews } from '../_lib/useSlotTableViews';
import type { DetailingJob } from '../_lib/types';

/**
 * Saved views on production's slot tables: columns, order and widths (plus
 * the Job PIC filter), shared by every panel. Standard stays production's
 * adaptive table; views never carry a sort, so the run order is untouched.
 */
const VIEW_ID = '22222222-2222-4222-8222-222222222222';
let prefCalls: Array<{ method: string; url: string }> = [];
let storedViews: unknown = null;

function stubFetch() {
  prefCalls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('/api/me/permissions')) {
      return new Response(JSON.stringify({ success: true, data: { mode: 'v2', editableFields: { detailing: [] }, modules: { detailing: { canView: true, canCreate: true, actions: null } } } }));
    }
    if (url.startsWith('/api/auth/me')) return new Response(JSON.stringify({ success: true, user: { id: 7 } }));
    if (url.startsWith('/api/user-preferences')) {
      prefCalls.push({ method: init?.method ?? 'GET', url });
      if (init?.method === 'PUT') return new Response(JSON.stringify({ success: true }));
      return new Response(JSON.stringify({ success: true, data: { key: 'x', value: storedViews } }));
    }
    return new Response(JSON.stringify({ success: true, data: [] }));
  }));
}

const JOB = {
  id: 'J1', jobPic: 'Alice', vehicleNumber: 'SGB1234A', vehicleModel: 'Toyota Hiace', company: 'Acme Logistics',
  address: '1 Kaki Bukit Road', jobTime: '09:30', jobScope: 'Polish', workshopScopes: [], remarks: '', vehReplRemarks: '',
  replacementVehicle: null, replacementDecision: null, status: 'PENDING', taskStatus: 'TO_DO', timeSlot: '0930',
} as unknown as DetailingJob;

function Harness() {
  const permissions = useModulePermissions('detailing');
  const [pic, setPic] = React.useState('');
  const slotViews = useSlotTableViews({ permissions, enabled: true, picFilter: pic, setPicFilter: setPic });
  return (
    <>
      <TableViewManager views={slotViews.views} label="Command Center table" />
      <output data-testid="pic">{pic}</output>
      <SlotTablePanel
        layout={slotViews.layout}
        slot={{ key: '0930', label: 'Morning' }} date="2026-09-11" jobs={[JOB]}
        ghosts={[{ id: 'old-job', slot: '0930', movedToDate: '2026-09-12', vehicleNumber: 'TEST123', vehicleModel: null, company: 'Example', jobScope: 'Service', jobPic: null }]}
        detail={{ pics: [] }} isLoading={false} isError={false} isFetching={false} refetch={vi.fn()}
        collapsed={false} onToggleCollapse={vi.fn()} expandedId={null} setExpandedId={vi.fn()}
        addingSlot={null} setAddingSlot={vi.fn()} setCreateModalSlot={vi.fn()} setShowCreateModal={vi.fn()}
        needsYouFilter={null} handleSave={vi.fn()} setSendTarget={vi.fn()} invalidateDetailing={vi.fn()}
      />
    </>
  );
}

function renderBoard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><Harness /></QueryClientProvider>);
}
const table = () => screen.getAllByRole('table').find((t) => t.hasAttribute('data-reorder-list'))!;
const headers = () => within(table()).getAllByRole('columnheader').map((th) => th.textContent?.trim());

beforeEach(() => {
  storedViews = null;
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  stubFetch();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('slot table saved views', () => {
  it('Standard keeps production\'s adaptive table, the Essential toggle and no style attributes', async () => {
    const { container } = renderBoard();
    await screen.findByRole('button', { name: 'Views: Standard' });
    await waitFor(() => expect(prefCalls).toHaveLength(1));
    expect(prefCalls[0].url).toBe('/api/user-preferences?key=table-views%3Acommand-center-table');
    expect(table().getAttribute('data-columns')).toBe('essential');
    expect(table().className).not.toMatch(/\bfc-rt\b/);
    expect(screen.getByRole('button', { name: 'Show all columns for Morning' })).toBeTruthy();
    expect(within(table()).getByRole('separator', { name: 'Resize Job PIC column' })).toBeTruthy();
    // Widths come from classes; the table itself never carries a style attribute.
    expect(container.querySelectorAll('table [style], table[style]')).toHaveLength(0);
  });

  it('restores a saved view: its columns, order and widths on every row; no Essential toggle', async () => {
    storedViews = {
      v: 1,
      activeViewId: VIEW_ID,
      views: [{
        id: VIEW_ID, name: 'Dispatch desk', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
        columns: [
          { key: 'vehicleNumber', visible: true, width: 160 }, { key: 'jobPic', visible: true },
          { key: 'address', visible: true }, { key: 'jobScope', visible: false },
        ],
        // A sort saved by the older slot views is not applied: the run order stays.
        sort: { key: 'company', dir: 'asc' },
        filters: { pic: 'Alice' },
      }],
    };
    renderBoard();
    expect(await screen.findByRole('button', { name: 'Views: Dispatch desk' })).toBeTruthy();
    expect(table().getAttribute('data-columns')).toBe('view');
    expect(table().className).toMatch(/\bfc-rt\b/);
    // After the run-order handle column, the view's order.
    expect(headers().slice(1, 4)).toEqual(['Vehicle', 'Job PIC', 'Address']);
    expect(headers()).not.toContain('Job scope');
    expect(screen.queryByRole('button', { name: /columns for Morning/ })).toBeNull();
    // Ghost rows carry one cell per rendered column.
    const ghost = within(table()).getByText('TEST123').closest('tr')!;
    expect(ghost.querySelectorAll('td')).toHaveLength(headers().length);
    expect(screen.getByTestId('pic').textContent).toBe('Alice');
    const cls = table().className.split(' ').find((c) => c.startsWith('csp-'))!;
    const rule = [...document.head.querySelectorAll('style')].map((el) => el.textContent ?? '').find((t) => t.startsWith(`.${cls}{`));
    expect(rule).toContain('--fc-cw-1:160px');
  });

  it('a keyboard resize switches to the fixed layout and saves nothing until asked', async () => {
    renderBoard();
    await screen.findByRole('button', { name: 'Views: Standard' });
    await waitFor(() => {
      fireEvent.keyDown(within(table()).getByRole('separator', { name: 'Resize Job PIC column' }), { key: 'ArrowRight' });
      expect(table().getAttribute('data-columns')).toBe('view');
    });
    expect(screen.getByRole('button', { name: 'Views: Standard, unsaved changes' })).toBeTruthy();
    expect(prefCalls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });
});
