// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EarlyJobView } from '@/lib/claims/earlyStart';

const m = vi.hoisted(() => ({ departOrQueue: vi.fn(), get: vi.fn(), items: [] as Array<{ id: string; failed?: boolean }> }));
vi.mock('@/lib/offline/jobDepart', () => ({
  departOrQueue: m.departOrQueue,
  departQueueId: (id: string, visit?: string) => `unowned:${id}:depart${visit ? `:${visit}` : ''}`,
}));
vi.mock('@/lib/offline/useOfflineQueue', () => ({ useOfflineQueue: () => ({ items: m.items }) }));
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<typeof import('@/lib/mobile/client')>()),
  mobileApi: { get: m.get },
}));

import { useEarlyJobDepart } from './useEarlyJobDepart';
import { useClaimEligibility } from './claimEligibility';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);
const VIEW: EarlyJobView = { state: 'SCHEDULED', departedAt: null, cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false };
const sgt = (hhmm: string) => () => new Date(`2026-10-14T${hhmm}:00+08:00`);

beforeEach(() => {
  vi.clearAllMocks();
  m.items = [];
});

describe('useEarlyJobDepart', () => {
  it('holds auto-start until the CCR departs, then shows the server verdict', async () => {
    m.departOrQueue.mockResolvedValue({ status: 'sent', data: { departedAt: 'T', state: 'ON_TIME', outcome: 'ON_TIME', capReached: false } });
    const { result } = renderHook(() => useEarlyJobDepart({ assignmentId: 'job-1', visitKey: '1', view: VIEW, now: sgt('08:10') }), { wrapper });
    expect(result.current.holdsStart).toBe(true);
    expect(result.current.manualStart).toBe(true);
    expect(result.current.departOpen).toBe(true);
    await act(async () => { result.current.depart(); });
    expect(m.departOrQueue).toHaveBeenCalledWith('job-1', { visitKey: '1' });
    expect(result.current.view).toMatchObject({ state: 'ON_TIME', departedAt: 'T' });
    expect(result.current.holdsStart).toBe(false);
    // Start stays a manual tap once the hold applied — no surprise sheet.
    expect(result.current.manualStart).toBe(true);
  });

  it('is closed before 07:00 and never calls the server', async () => {
    const { result } = renderHook(() => useEarlyJobDepart({ assignmentId: 'job-1', view: VIEW, now: sgt('06:59') }), { wrapper });
    expect(result.current.departOpen).toBe(false);
    await act(async () => { result.current.depart(); });
    expect(m.departOrQueue).not.toHaveBeenCalled();
  });

  it('keeps a queued tap locally, then shows the server outcome once it replays', async () => {
    m.departOrQueue.mockResolvedValue({ status: 'queued', tappedAt: 'Q' });
    const { result, rerender } = renderHook(
      ({ view }: { view: EarlyJobView }) => useEarlyJobDepart({ assignmentId: 'job-1', view, now: sgt('08:10') }),
      { wrapper, initialProps: { view: VIEW } },
    );
    await act(async () => { result.current.depart(); });
    expect(result.current).toMatchObject({ queued: true, view: { departedAt: 'Q' }, holdsStart: false });
    // The replay settled on the server clock: LATE, server time.
    rerender({ view: { ...VIEW, state: 'LATE', departedAt: 'S' } });
    expect(result.current).toMatchObject({ queued: false, view: { state: 'LATE', departedAt: 'S' } });
  });

  it('surfaces the server message', async () => {
    const { MobileApiError } = await import('@/lib/mobile/client');
    m.departOrQueue.mockRejectedValue(new MobileApiError('This visit has already started — Depart comes before Start', 409));
    const { result } = renderHook(() => useEarlyJobDepart({ assignmentId: 'job-1', view: VIEW, now: sgt('08:10') }), { wrapper });
    await act(async () => { result.current.depart(); });
    expect(result.current.error).toBe('This visit has already started — Depart comes before Start');
  });

  it('does not hold Start on untagged jobs', () => {
    const { result } = renderHook(() => useEarlyJobDepart({ assignmentId: 'job-1', view: { ...VIEW, state: 'UNTAGGED' } }), { wrapper });
    expect(result.current.holdsStart).toBe(false);
    expect(result.current.manualStart).toBe(false);
  });

  it('is inert without a view', () => {
    const { result } = renderHook(() => useEarlyJobDepart({ assignmentId: 'job-1', view: null }), { wrapper });
    expect(result.current).toMatchObject({ view: null, holdsStart: false, manualStart: false });
  });

  it('stale untagged card: waits for the server, then shows SCHEDULED and holds auto-start', async () => {
    const stale: EarlyJobView = { ...VIEW, state: 'UNTAGGED' };
    m.get.mockResolvedValue({ allowedTier: null, ordinal: 1, startedAt: null, reason: null, earlyJob: VIEW });
    const { result } = renderHook(() => {
      const e = useClaimEligibility({ assignmentId: 'job-1', loading: false, locked: true, unstarted: true, reviewMode: false, fallbackEarlyJob: stale });
      return useEarlyJobDepart({ assignmentId: 'job-1', view: e.earlyJob ?? null, awaitingServer: e.status === 'loading', now: sgt('08:00') });
    }, { wrapper });
    expect(result.current.startPending).toBe(true);
    expect(result.current.holdsStart).toBe(false);
    await waitFor(() => expect(result.current.view?.state).toBe('SCHEDULED'));
    expect(result.current.startPending).toBe(false);
    expect(result.current.holdsStart).toBe(true);
  });

  it('offline: no wait — the cached card decides at once', () => {
    const { result } = renderHook(
      () => useEarlyJobDepart({ assignmentId: 'job-1', view: { ...VIEW, state: 'UNTAGGED' }, awaitingServer: false }),
      { wrapper },
    );
    expect(result.current).toMatchObject({ startPending: false, holdsStart: false });
  });

  it('caps the wait for the server at about 3 s', () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(
        () => useEarlyJobDepart({ assignmentId: 'job-1', view: { ...VIEW, state: 'UNTAGGED' }, awaitingServer: true }),
        { wrapper },
      );
      expect(result.current.startPending).toBe(true);
      act(() => { vi.advanceTimersByTime(3_000); });
      expect(result.current.startPending).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears the queued line once the Depart drains, and refreshes the view', async () => {
    m.departOrQueue.mockResolvedValue({ status: 'queued', tappedAt: 'Q' });
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const w = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const untagged = { ...VIEW, state: 'UNTAGGED' as const };
    const { result, rerender } = renderHook(
      () => useEarlyJobDepart({ assignmentId: 'job-1', visitKey: '1', view: untagged, now: sgt('08:10') }),
      { wrapper: w },
    );
    await act(async () => { result.current.depart(); });
    m.items = [{ id: 'unowned:job-1:depart:1' }];
    rerender();
    expect(result.current.queued).toBe(true);
    m.items = [];
    rerender();
    expect(result.current.queued).toBe(false);
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['mobile-claim-eligibility', 'job-1'] }));
  });

  it('says "Depart not recorded — tell Traffic" when the queued Depart is set aside', async () => {
    m.departOrQueue.mockResolvedValue({ status: 'queued', tappedAt: 'Q' });
    const { result, rerender } = renderHook(
      () => useEarlyJobDepart({ assignmentId: 'job-1', visitKey: '1', view: VIEW, now: sgt('08:10') }),
      { wrapper },
    );
    await act(async () => { result.current.depart(); });
    m.items = [{ id: 'unowned:job-1:depart:1', failed: true }];
    rerender();
    expect(result.current).toMatchObject({ queued: false, error: 'Depart not recorded — tell Traffic' });
    expect(result.current.view?.departedAt).toBeNull();
  });

  it('blocks Start while a live Depart is in flight', async () => {
    let resolve: (v: unknown) => void = () => {};
    m.departOrQueue.mockReturnValue(new Promise((r) => { resolve = r; }));
    const { result } = renderHook(() => useEarlyJobDepart({ assignmentId: 'job-1', view: VIEW, now: sgt('08:10') }), { wrapper });
    expect(result.current.blocksStart).toBe(false);
    act(() => { result.current.depart(); });
    expect(result.current.blocksStart).toBe(true);
    await act(async () => { resolve({ status: 'sent', data: { departedAt: 'T', state: 'ON_TIME', outcome: 'ON_TIME', capReached: false } }); });
    expect(result.current.blocksStart).toBe(false);
  });

  it('drops the tap overlay when the visit changes', async () => {
    m.departOrQueue.mockResolvedValue({ status: 'queued', tappedAt: 'Q' });
    const { result, rerender } = renderHook(
      ({ visitKey }: { visitKey: string }) => useEarlyJobDepart({ assignmentId: 'job-1', visitKey, view: VIEW, now: sgt('08:10') }),
      { wrapper, initialProps: { visitKey: '1' } },
    );
    await act(async () => { result.current.depart(); });
    expect(result.current.view?.departedAt).toBe('Q');
    rerender({ visitKey: '2' });
    expect(result.current).toMatchObject({ queued: false, view: { departedAt: null } });
  });

  it('does not set state after unmount', async () => {
    let resolve: (v: unknown) => void = () => {};
    m.departOrQueue.mockReturnValue(new Promise((r) => { resolve = r; }));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result, unmount } = renderHook(() => useEarlyJobDepart({ assignmentId: 'job-1', view: VIEW, now: sgt('08:10') }), { wrapper });
    act(() => { result.current.depart(); });
    unmount();
    await act(async () => { resolve({ status: 'queued', tappedAt: 'Q' }); });
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });
});

