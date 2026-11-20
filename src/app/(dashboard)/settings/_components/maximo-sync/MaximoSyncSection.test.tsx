// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MaximoSyncSummary } from '@/server/maximo/summary';
import MaximoSyncSection from './MaximoSyncSection';

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/components/ui/Toast', () => ({ toast: toastMock }));

const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const summary = (over: Partial<MaximoSyncSummary> = {}): MaximoSyncSummary => ({
  mode: 'live',
  startAt: '2026-11-01',
  siteIds: ['GBE'],
  pilotVendorCount: 0,
  counts: { SYNCED: 12, PENDING: 3, HELD: 1, FAILED: 2 },
  lastStatusRead: { at: ago(HOUR / 2), status: 'OK' },
  problems: [
    {
      workshopJobId: 'job-1', plate: 'SBA1234A', workshopName: 'Ace Garage', syncStatus: 'HELD',
      reason: 'The vehicle is not in Maximo yet', attempts: 2, since: ago(HOUR), wonum: null,
    },
  ],
  recent: [
    { id: 3, at: ago(HOUR), workshopJobId: 'job-1', plate: 'SBA1234A', action: 'REQUEUE', detail: null, wonum: 'WO-77' },
    { id: 2, at: ago(HOUR), workshopJobId: 'job-2', plate: null, action: 'HOLD', detail: 'The vehicle is not in Maximo yet', wonum: null },
    { id: 1, at: ago(HOUR), workshopJobId: 'job-3', plate: 'SBB1B', action: 'CREATE', detail: 'internal note', wonum: 'WO-5' },
  ],
  ...over,
});

type Reply = { status: number; body: unknown };
const ok = (data: unknown): Reply => ({ status: 200, body: { success: true, data } });

function mockFetch(get: () => Reply | Promise<Reply>, post: () => Reply | Promise<Reply> = () => ({ status: 200, body: { success: true } })) {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    const reply = await (init?.method === 'POST' ? post() : get());
    return { ok: reply.status < 400, status: reply.status, json: async () => reply.body };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const posts = (m: ReturnType<typeof mockFetch>) => m.mock.calls.filter(([, i]) => i?.method === 'POST');
const gets = (m: ReturnType<typeof mockFetch>) => m.mock.calls.filter(([, i]) => i?.method !== 'POST');

const renderSection = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MaximoSyncSection /></QueryClientProvider>);
};

beforeEach(() => { toastMock.success.mockClear(); toastMock.error.mockClear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('MaximoSyncSection', () => {
  it('shows the mock-mode notice only in mock mode', async () => {
    mockFetch(() => ok(summary({ mode: 'mock' })));
    renderSection();
    expect(await screen.findByText(/Mock mode — nothing is sent to Maximo\. Work-order numbers starting MOCK- are not real\./)).toBeInTheDocument();
    cleanup();
    mockFetch(() => ok(summary({ mode: 'live' })));
    renderSection();
    expect(await screen.findByText('Live')).toBeInTheDocument();
    expect(screen.queryByText(/Mock mode/)).toBeNull();
  });

  it('shows the start date, scope, and the four counts in plain words', async () => {
    mockFetch(() => ok(summary({ pilotVendorCount: 2 })));
    renderSection();
    expect(await screen.findByText(/Pilot: 2 workshops/)).toBeInTheDocument();
    expect(screen.getByText(/GBE/)).toBeInTheDocument();
    expect(screen.getByText(/2026-11-01/)).toBeInTheDocument();
    for (const [label, n] of [['In step', '12'], ['Waiting', '3'], ['Held', '1'], ['Failed', '2']]) {
      expect(screen.getByText(`${label}: ${n}`)).toBeInTheDocument();
    }
    const order = screen.getAllByText(/^(In step|Waiting|Held|Failed): \d+$/).map((e) => e.textContent?.split(':')[0]);
    expect(order).toEqual(['In step', 'Waiting', 'Held', 'Failed']);
  });

  it.each([[1, 'Pilot: 1 workshop'], [3, 'Pilot: 3 workshops']])('pilot count %i reads %s', async (n, text) => {
    mockFetch(() => ok(summary({ pilotVendorCount: n })));
    renderSection();
    expect(await screen.findByText(new RegExp(`${text}(?!s)`))).toBeInTheDocument();
  });

  it('says "All workshops" when there is no pilot list', async () => {
    mockFetch(() => ok(summary()));
    renderSection();
    expect(await screen.findByText(/All workshops/)).toBeInTheDocument();
  });

  it('shows a held row with its plain reason and no identifiers', async () => {
    mockFetch(() => ok(summary()));
    renderSection();
    const table = await screen.findByRole('table', { name: 'Work orders that need attention' });
    expect(within(table).getByText('SBA1234A')).toBeInTheDocument();
    expect(within(table).getByText('Ace Garage')).toBeInTheDocument();
    expect(within(table).getByText('The vehicle is not in Maximo yet')).toBeInTheDocument();
    expect(within(table).getByText('Held')).toBeInTheDocument();
    expect(table.textContent).not.toMatch(/HELD|ASSET_NOT_FOUND|PENDING|FAILED/);
    expect(screen.queryByText('REQUEUE')).toBeNull();
    expect(screen.getByText('Queued again by a person')).toBeInTheDocument();
    expect(screen.getByText('WO-77')).toBeInTheDocument();
  });

  it('recent activity names the vehicle, shows the reason for holds only, and no raw ids', async () => {
    mockFetch(() => ok(summary()));
    renderSection();
    const recent = await screen.findByRole('table', { name: 'Recent Maximo sync activity' });
    expect(within(recent).getByRole('columnheader', { name: 'Vehicle' })).toBeInTheDocument();
    expect(within(recent).getByText('SBA1234A')).toBeInTheDocument();
    expect(within(recent).getByText('No plate')).toBeInTheDocument();
    expect(within(recent).getByText('Put on hold')).toBeInTheDocument();
    expect(within(recent).getByText('The vehicle is not in Maximo yet')).toBeInTheDocument();
    expect(within(recent).queryByText('internal note')).toBeNull();
    expect(recent.textContent).not.toMatch(/job-\d/);
  });

  it('shows "No plate" and a dash when the vehicle or workshop is missing', async () => {
    mockFetch(() => ok(summary({
      problems: [{ workshopJobId: 'job-9', plate: null, workshopName: null, syncStatus: 'FAILED', reason: 'x', attempts: 1, since: ago(HOUR), wonum: null }],
    })));
    renderSection();
    const table = await screen.findByRole('table', { name: 'Work orders that need attention' });
    expect(within(table).getByText('No plate')).toBeInTheDocument();
    expect(within(table).getByText('—')).toBeInTheDocument();
  });

  it('shows the empty state when nothing needs attention', async () => {
    mockFetch(() => ok(summary({ problems: [] })));
    renderSection();
    expect(await screen.findByText('Nothing needs attention.')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Work orders that need attention' })).toBeNull();
  });

  it('flags a status read that is older than two hours, or never', async () => {
    mockFetch(() => ok(summary({ lastStatusRead: { at: ago(3 * HOUR), status: 'OK' } })));
    renderSection();
    const line = await screen.findByText(/Status last read from Maximo:/);
    expect(line).toHaveAttribute('data-stale', 'true');
    cleanup();
    mockFetch(() => ok(summary({ lastStatusRead: { at: null, status: null } })));
    renderSection();
    expect(await screen.findByText(/Status last read from Maximo: never/)).toHaveAttribute('data-stale', 'true');
    cleanup();
    mockFetch(() => ok(summary()));
    renderSection();
    expect(await screen.findByText(/Status last read from Maximo:/)).toHaveAttribute('data-stale', 'false');
  });

  it('a failed last status read is a warning whatever its time, and says so', async () => {
    mockFetch(() => ok(summary({ lastStatusRead: { at: ago(60_000), status: 'ERROR' } })));
    renderSection();
    const line = await screen.findByText(/Status last read from Maximo:/);
    expect(line).toHaveAttribute('data-stale', 'true');
    expect(line).toHaveTextContent('last attempt failed');
    cleanup();
    mockFetch(() => ok(summary()));
    renderSection();
    expect(await screen.findByText(/Status last read from Maximo:/)).not.toHaveTextContent('last attempt failed');
  });

  it('Retry posts the job id, toasts, and refetches', async () => {
    const m = mockFetch(() => ok(summary()));
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry SBA1234A' }));
    await waitFor(() => expect(posts(m)).toHaveLength(1));
    expect(posts(m)[0][0]).toBe('/api/settings/maximo-sync/retry');
    expect(JSON.parse(String(posts(m)[0][1]?.body))).toEqual({ workshopJobId: 'job-1' });
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Queued again'));
    await waitFor(() => expect(gets(m).length).toBeGreaterThanOrEqual(2));
  });

  it('disables Retry while its request runs', async () => {
    let release: (r: Reply) => void = () => {};
    mockFetch(() => ok(summary()), () => new Promise<Reply>((r) => { release = r; }));
    renderSection();
    const btn = await screen.findByRole('button', { name: 'Retry SBA1234A' });
    fireEvent.click(btn);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry SBA1234A' })).toBeDisabled());
    release({ status: 200, body: { success: true } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry SBA1234A' })).toBeEnabled());
  });

  it('while one retry runs, every Retry button is disabled', async () => {
    let release: (r: Reply) => void = () => {};
    const two = summary({
      problems: [
        ...summary().problems,
        { workshopJobId: 'job-2', plate: 'SBB2B', workshopName: null, syncStatus: 'FAILED', reason: 'x', attempts: 1, since: ago(HOUR), wonum: null },
      ],
    });
    mockFetch(() => ok(two), () => new Promise<Reply>((r) => { release = r; }));
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry SBA1234A' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry SBB2B' })).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Retry SBA1234A' })).toBeDisabled();
    release({ status: 200, body: { success: true } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry SBB2B' })).toBeEnabled());
  });

  it('toasts the server words when a retry fails', async () => {
    mockFetch(() => ok(summary()), () => ({ status: 404, body: { success: false, error: 'No such workshop job' } }));
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry SBA1234A' }));
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith('No such workshop job'));
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it('404 shows the switched-off sentence, with no Try again and no retry of the request', async () => {
    const m = mockFetch(() => ({ status: 404, body: { success: false, error: 'Not found' } }));
    renderSection();
    expect(await screen.findByText('Maximo sync is switched off on this server.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(m).toHaveBeenCalledTimes(1);
  });

  it('a failed load shows the message and Try again, which refetches', async () => {
    let fail = true;
    const m = mockFetch(() => (fail ? { status: 503, body: { success: false, error: 'Maximo summary unavailable' } } : ok(summary())));
    renderSection();
    expect(await screen.findByText('Maximo summary unavailable')).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Live')).toBeInTheDocument();
    expect(m).toHaveBeenCalledTimes(2);
  });

  it('a network failure reads as unavailable, not the browser message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    renderSection();
    expect(await screen.findByText('Maximo sync status is unavailable.')).toBeInTheDocument();
    expect(screen.queryByText(/Failed to fetch/)).toBeNull();
  });

  it('shows a loading state before the data arrives', () => {
    mockFetch(() => new Promise<Reply>(() => {}));
    renderSection();
    expect(screen.getByRole('status')).toHaveTextContent('Loading Maximo sync status');
  });
});
