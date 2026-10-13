// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { DetailingJob } from '../_lib/types';
import SlotTablePanel from './SlotTablePanel';

const job = (id: string, plate: string): DetailingJob => ({
  id, sn: 0, jobType: null, pitstopOrderId: null, jobPic: null, username: null, contactNumber: null,
  vehicleNumber: plate, vehicleModel: null, replacementVehicle: null, replacementVehicleModel: null,
  backToBack: null, company: 'Acme', address: null, jobTime: null, jobScope: null, sendToWorkshop: null,
  pickUpBy: null, retBy: null, remarks: null, rplVehLocation: null, userEmail: null, detailId: null,
  detailLink: null, jobTiming: null, jobCreationDate: null, dateOfActualDetail: null, status: 'PENDING', taskStatus: null,
});

const JOBS = [job('A', 'AAA1A'), job('B', 'BBB2B'), job('C', 'CCC3C')];

let reorderResponse: { ok: boolean; body: unknown };
const fetchMock = vi.fn(async (url: string) => {
  if (url.startsWith('/api/detailing/reorder')) {
    return { ok: reorderResponse.ok, json: async () => reorderResponse.body } as Response;
  }
  return { ok: true, json: async () => ({ success: true, data: { chains: {} } }) } as Response;
});

beforeEach(() => {
  reorderResponse = { ok: true, body: { success: true, data: {}, error: null } };
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); fetchMock.mockClear(); });

function renderPanel(slotKey = '0930', opts: { jobs?: DetailingJob[]; listFiltered?: boolean } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><SlotTablePanel
    slot={{ key: slotKey, label: 'Morning' }} date="2026-10-13" jobs={opts.jobs ?? JOBS} listFiltered={opts.listFiltered}
    detail={{ pics: [] }} isLoading={false} isError={false} isFetching={false} refetch={vi.fn()}
    collapsed={false} onToggleCollapse={vi.fn()} expandedId={null} setExpandedId={vi.fn()}
    addingSlot={null} setAddingSlot={vi.fn()} setCreateModalSlot={vi.fn()} setShowCreateModal={vi.fn()}
    needsYouFilter={null} handleSave={vi.fn()} setSendTarget={vi.fn()} invalidateDetailing={vi.fn()}
  /></QueryClientProvider>);
  return within(screen.getByRole('table'));
}

/** Plates of the desktop body rows, top to bottom. */
const plates = (table: ReturnType<typeof within>) =>
  table.getAllByRole('button', { name: /^Reorder / }).map((b: HTMLElement) => b.getAttribute('aria-label')?.replace('Reorder ', ''));

const reorderCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/detailing/reorder'));

it('moves a job with the keyboard, announces it and saves the new run order', async () => {
  const table = renderPanel();
  expect(plates(table)).toEqual(['AAA1A', 'BBB2B', 'CCC3C']);
  const handle = table.getByRole('button', { name: 'Reorder AAA1A' });
  handle.focus();
  fireEvent.keyDown(handle, { key: ' ' });
  expect(handle.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('status').textContent).toMatch(/Picked up AAA1A, position 1 of 3/);
  fireEvent.keyDown(handle, { key: 'ArrowDown' });
  expect(screen.getByRole('status').textContent).toBe('AAA1A moved to position 2 of 3');
  fireEvent.keyDown(handle, { key: 'Enter' });

  expect(plates(table)).toEqual(['BBB2B', 'AAA1A', 'CCC3C']);
  await waitFor(() => expect(reorderCalls()).toHaveLength(1));
  const [, init] = reorderCalls()[0] as unknown as [string, RequestInit];
  expect(init.method).toBe('PATCH');
  expect(JSON.parse(String(init.body))).toEqual({ date: '2026-10-13', slot: '0930', orderedIds: ['B', 'A', 'C'], movedId: 'A' });
});

it('Escape cancels without saving', () => {
  const table = renderPanel();
  const handle = table.getByRole('button', { name: 'Reorder BBB2B' });
  fireEvent.keyDown(handle, { key: 'Enter' });
  fireEvent.keyDown(handle, { key: 'ArrowUp' });
  fireEvent.keyDown(handle, { key: 'Escape' });
  expect(handle.getAttribute('aria-pressed')).toBe('false');
  expect(screen.getByRole('status').textContent).toMatch(/Reorder cancelled\. BBB2B stays at position 2 of 3/);
  expect(plates(table)).toEqual(['AAA1A', 'BBB2B', 'CCC3C']);
  expect(reorderCalls()).toHaveLength(0);
});

it('rolls back to the server order when the save fails', async () => {
  reorderResponse = { ok: false, body: { success: false, error: 'One of these jobs is no longer in this slot' } };
  const table = renderPanel();
  const handle = table.getByRole('button', { name: 'Reorder CCC3C' });
  fireEvent.keyDown(handle, { key: ' ' });
  fireEvent.keyDown(handle, { key: 'Home' });
  fireEvent.keyDown(handle, { key: ' ' });
  expect(plates(table)).toEqual(['CCC3C', 'AAA1A', 'BBB2B']);
  await waitFor(() => expect(plates(table)).toEqual(['AAA1A', 'BBB2B', 'CCC3C']));
});

it('disables the grips while a column sort is active', () => {
  const table = renderPanel();
  fireEvent.click(table.getByRole('button', { name: 'Vehicle' }));
  expect(table.queryAllByRole('button', { name: /^Reorder / })).toHaveLength(0);
  expect(table.getAllByTitle('Clear the column sort to reorder')).toHaveLength(3);
});

it('offers no run order on lanes without one', () => {
  const table = renderPanel('WAITLIST');
  expect(table.queryAllByRole('button', { name: /^Reorder / })).toHaveLength(0);
  expect(table.queryByText('Run order')).toBeNull();
});

it('Breakdown jobs: ranked jobs first, and a move saves the cross-day section order', async () => {
  const ranked = [JOBS[0], JOBS[1], { ...JOBS[2], laneRank: 1 }];
  const table = renderPanel('BREAKDOWN', { jobs: ranked });
  expect(plates(table)).toEqual(['CCC3C', 'AAA1A', 'BBB2B']);
  const handle = table.getByRole('button', { name: 'Reorder BBB2B' });
  fireEvent.keyDown(handle, { key: 'Enter' });
  fireEvent.keyDown(handle, { key: 'Home' });
  fireEvent.keyDown(handle, { key: 'Enter' });
  expect(plates(table)).toEqual(['BBB2B', 'CCC3C', 'AAA1A']);
  await waitFor(() => expect(reorderCalls()).toHaveLength(1));
  const [, init] = reorderCalls()[0] as unknown as [string, RequestInit];
  expect(JSON.parse(String(init.body))).toEqual({ section: 'BREAKDOWN', date: '2026-10-13', orderedIds: ['B', 'C', 'A'], movedId: 'B' });
});

it('Breakdown jobs: pauses the run order while the board is filtered', () => {
  const table = renderPanel('BREAKDOWN', { listFiltered: true });
  expect(table.queryAllByRole('button', { name: /^Reorder / })).toHaveLength(0);
  expect(table.getAllByTitle('Clear the Job PIC filter and search to reorder')).toHaveLength(3);
});
