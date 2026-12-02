// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackToBackOfficeRow } from '@/lib/backToBack/office';

const m = vi.hoisted(() => ({ actions: ['back-to-back-close', 'back-to-back-undo'] as string[], toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/hooks/useModulePermissions', () => ({
  useModulePermissions: () => ({ canDo: (a: string) => m.actions.includes(a) }),
}));
vi.mock('@/components/ui/Toast', () => ({ toast: m.toast }));

import BackToBackPanel from './BackToBackPanel';

const row = (over: Partial<BackToBackOfficeRow> = {}): BackToBackOfficeRow => ({
  id: 77, sourceJobId: 'job-r', sourcePairSeq: 2, bJobId: 'job-b', customerVehicle: 'SNB1234A', plannedVehicle: 'SKA5678B',
  actualVehicle: 'SKC9012C', customerCode: null, company: 'Acme Pte Ltd', reason: 'OTHER', reasonText: 'Gate locked', remark: 'Called the PIC',
  photoUrl: '/uploads/b2b/1.jpg', gpsLat: null, gpsLng: null, createdByMobileUserId: 'mu', createdByName: 'Ravi Kumar',
  createdAt: '2026-12-01T10:00:00.000+08:00', status: 'OPEN', closedHow: null, closedAt: null, closedBy: null, chainRootId: null,
  undoneAt: null, undoneBy: null, undoReason: null, daysPending: 3, sourceJobStatus: 'COMPLETED', sourceJobRef: null,
  bJobStatus: 'WORKSHOP', bJobRef: null, bJobClosed: false, ...over,
});

let rows: BackToBackOfficeRow[];
const fetchMock = vi.fn();

function renderPanel(jobId = 'job-r') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const spy = vi.spyOn(client, 'invalidateQueries');
  render(<QueryClientProvider client={client}><BackToBackPanel jobId={jobId} /></QueryClientProvider>);
  return spy;
}

beforeEach(() => {
  m.actions = ['back-to-back-close', 'back-to-back-undo'];
  rows = [row()];
  fetchMock.mockReset().mockImplementation(async (url: string, init?: RequestInit) => {
    if (!init) return { ok: true, status: 200, json: async () => ({ success: true, data: rows }) };
    return { ok: true, status: 200, json: async () => ({ success: true, data: { id: 77 } }) };
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(cleanup);

describe('BackToBackPanel', () => {
  it('shows R, A, B, the reason, remark, photo, who/when and days pending', async () => {
    renderPanel();
    expect(await screen.findByText('SNB1234A')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith('/api/back-to-back?jobId=job-r');
    expect(screen.getByText('SKA5678B')).toBeTruthy();
    expect(screen.getByText('SKC9012C')).toBeTruthy();
    expect(screen.getByText('Other: Gate locked')).toBeTruthy();
    expect(screen.getByText('Called the PIC')).toBeTruthy();
    expect(screen.getByText('3 days')).toBeTruthy();
    expect(screen.getByText(/^Ravi Kumar · /)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'View photo' }).getAttribute('href')).toBe('/uploads/b2b/1.jpg');
    expect(screen.getByText('This job handed back SNB1234A.')).toBeTruthy();
    expect(screen.getByText('Pending reschedule')).toBeTruthy();
  });

  it('renders nothing for a job with no Back-To-Back (or before the migration)', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, status: 503, json: async () => ({}) }));
    renderPanel();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByRole('region', { name: 'Back-To-Back' })).toBeNull();
  });

  // M5: once the API said "not set up" (503), later job expansions in the
  // same session do not ask again.
  it('after a 503, expanding another job does not refetch', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, status: 503, json: async () => ({ code: 'BACK_TO_BACK_NOT_SET_UP' }) }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const first = render(<QueryClientProvider client={client}><BackToBackPanel jobId="job-r" /></QueryClientProvider>);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    first.unmount();
    render(<QueryClientProvider client={client}><BackToBackPanel jobId="job-b" /></QueryClientProvider>);
    render(<QueryClientProvider client={client}><BackToBackPanel jobId="job-r" /></QueryClientProvider>);
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('region', { name: 'Back-To-Back' })).toBeNull();
  });

  it('a normal answer keeps fetching per job (only 503 is remembered)', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><BackToBackPanel jobId="job-r" /></QueryClientProvider>);
    await screen.findByText('SNB1234A');
    render(<QueryClientProvider client={client}><BackToBackPanel jobId="job-b" /></QueryClientProvider>);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock).toHaveBeenLastCalledWith('/api/back-to-back?jobId=job-b');
  });

  it('never links a photo that is not ours', async () => {
    rows = [row({ photoUrl: 'javascript:alert(1)' })];
    renderPanel();
    await screen.findByText('SNB1234A');
    expect(screen.queryByRole('link', { name: 'View photo' })).toBeNull();
    expect(screen.getByText('No photo')).toBeTruthy();
  });

  it('flags an OPEN row whose B job already closed', async () => {
    rows = [row({ bJobClosed: true, bJobStatus: 'COMPLETED' })];
    renderPanel('job-b');
    expect(await screen.findByText('B job closed — confirm A')).toBeTruthy();
    expect(screen.getByText('This job is for SKC9012C, collected instead.')).toBeTruthy();
  });

  it('shows each action only with its permission', async () => {
    m.actions = ['back-to-back-close'];
    renderPanel();
    expect(await screen.findByRole('button', { name: 'SKA5678B collected separately' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Undo Back-To-Back' })).toBeNull();
    cleanup();
    m.actions = [];
    renderPanel();
    await screen.findByText('SNB1234A');
    expect(screen.queryByRole('button', { name: /collected separately|Undo/ })).toBeNull();
  });

  it('hides the actions once the row is closed or undone', async () => {
    rows = [row({ status: 'UNDONE', undoneBy: 'Office Mei', undoneAt: '2026-12-02T10:00:00.000+08:00', undoReason: 'Wrong car' })];
    renderPanel();
    expect((await screen.findAllByText('Undone')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Undo Back-To-Back' })).toBeNull();
  });

  it('Undo asks for a reason, posts it and refreshes', async () => {
    const spy = renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Undo Back-To-Back' }));
    const confirm = screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Reason for undoing/), { target: { value: 'Wrong car collected' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/back-to-back/77/undo', expect.objectContaining({ method: 'POST' })));
    const body = JSON.parse(String(fetchMock.mock.calls.find(([u]) => u === '/api/back-to-back/77/undo')?.[1]?.body));
    expect(body).toEqual({ reason: 'Wrong car collected' });
    await waitFor(() => expect(m.toast.success).toHaveBeenCalledWith('Back-To-Back undone.'));
    expect(spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey))).toContain(JSON.stringify(['back-to-back']));
  });

  it('A collected separately posts the optional note; a refusal shows its message', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (!init) return { ok: true, status: 200, json: async () => ({ success: true, data: rows }) };
      return { ok: false, status: 409, json: async () => ({ success: false, error: 'This Back-To-Back is no longer open. Refresh and try again.' }) };
    });
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'SKA5678B collected separately' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark collected' }));
    await waitFor(() => expect(m.toast.error).toHaveBeenCalledWith('This Back-To-Back is no longer open. Refresh and try again.'));
    const call = fetchMock.mock.calls.find(([u]) => u === '/api/back-to-back/77/collected-separately');
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({});
  });
});
