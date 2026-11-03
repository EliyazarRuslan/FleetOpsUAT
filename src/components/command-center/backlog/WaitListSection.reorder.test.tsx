// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { BacklogJob } from '../BacklogRow';
import WaitListSection from './WaitListSection';

vi.mock('@/hooks/useFreshJobs', () => ({ useFreshRegistry: () => () => false, glowClass: () => '' }));

const job = (id: string, plate: string, waitingSince: string, laneRank: number | null = null): BacklogJob => ({
  id, vehicleNumber: plate, company: 'Acme', jobScope: null, status: 'PENDING', jobPic: null, replacementVehicle: null, waitingSince, laneRank,
});

// Oldest first by default; B was ranked to the top by a CCE.
const JOBS = [job('A', 'AAA1A', '2026-10-01'), job('C', 'CCC3C', '2026-10-12'), job('B', 'BBB2B', '2026-10-10', 1)];

const fetchMock = vi.fn(async (url: string) => {
  if (url.startsWith('/api/detailing/reorder')) return { ok: true, json: async () => ({ success: true, data: {}, error: null }) } as Response;
  return { ok: true, json: async () => ({ success: false }) } as Response;
});

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); fetchMock.mockClear(); });

function renderList(runOrder = { date: '2026-10-13', boardFiltered: false, picFiltered: false }) {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><WaitListSection jobs={JOBS} runOrder={runOrder} /></QueryClientProvider>);
  return within(document.getElementById('backlog-wait-list')!);
}

const plates = (list: ReturnType<typeof within>) =>
  list.getAllByRole('button', { name: /^Reorder / }).map((b: HTMLElement) => b.getAttribute('aria-label')?.replace('Reorder ', ''));
const reorderCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/detailing/reorder'));

it('shows the run order (ranked first, then oldest) and saves a keyboard move', async () => {
  const list = renderList();
  expect(plates(list)).toEqual(['BBB2B', 'AAA1A', 'CCC3C']);
  const handle = list.getByRole('button', { name: 'Reorder CCC3C' });
  fireEvent.keyDown(handle, { key: ' ' });
  expect(screen.getByRole('status').textContent).toMatch(/Picked up CCC3C, position 3 of 3/);
  fireEvent.keyDown(handle, { key: 'ArrowUp' });
  expect(screen.getByRole('status').textContent).toBe('CCC3C moved to position 2 of 3');
  fireEvent.keyDown(handle, { key: 'Enter' });

  expect(plates(list)).toEqual(['BBB2B', 'CCC3C', 'AAA1A']);
  await waitFor(() => expect(reorderCalls()).toHaveLength(1));
  const [, init] = reorderCalls()[0] as unknown as [string, RequestInit];
  expect(JSON.parse(String(init.body))).toEqual({ section: 'WAITLIST', date: '2026-10-13', orderedIds: ['B', 'C', 'A'], movedId: 'C' });
});

it('pauses the grips (with the reason) while a search or another sort is on', () => {
  const list = renderList();
  fireEvent.change(list.getByLabelText('Search wait list'), { target: { value: 'Acme' } });
  expect(list.queryAllByRole('button', { name: /^Reorder / })).toHaveLength(0);
  expect(list.getAllByTitle('Clear the search to reorder')).toHaveLength(3);
});

it('pauses while the board’s Job PIC filter is on', () => {
  const list = renderList({ date: '2026-10-13', boardFiltered: true, picFiltered: true });
  expect(list.queryAllByRole('button', { name: /^Reorder / })).toHaveLength(0);
  expect(list.getAllByTitle('Clear the Job PIC filter to reorder')).toHaveLength(3);
});

it('offers no run order outside the planner', () => {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  render(<QueryClientProvider client={client}><WaitListSection jobs={JOBS} /></QueryClientProvider>);
  expect(screen.queryAllByRole('button', { name: /^Reorder / })).toHaveLength(0);
  expect(screen.queryByText(/Run order\. Press Space/)).toBeNull();
});
