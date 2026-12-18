/** @vitest-environment jsdom */
// src/app/m/(app)/assignments/detailing/_lib/loadDetailingCard.test.ts
import 'fake-indexeddb/auto';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MobileApiError } from '@/lib/mobile/client';
import { createMobileQueryClient } from '@/lib/offline/queryPersistence';
import type { AssignmentCard } from '@/lib/mobile/types';
import { cacheVisitStart, ACTIVE_KEY, loadDetailingCard, markJobCardsChanged, recoveryJobQueryKey } from './loadDetailingCard';

const detailing = (id: string) => ({ type: 'DETAILING', id, dispatchId: `d-${id}`, vehicleNumber: 'SKA1' }) as unknown as AssignmentCard;

function setOnline(value: boolean) {
  Object.defineProperty(navigator, 'onLine', { value, configurable: true });
}

afterEach(() => {
  vi.restoreAllMocks();
  setOnline(true);
});

describe('loadDetailingCard', () => {
  it('serves the card from the cached active list without a network call', async () => {
    const qc = new QueryClient();
    qc.setQueryData(['mobile-assignments'], [detailing('j1')]);
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const result = await loadDetailingCard(qc, 'j1');
    expect(result.card?.id).toBe('j1');
    expect(result.source).toBe('active');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back to the cached completed list', async () => {
    const qc = new QueryClient();
    qc.setQueryData(['mobile-assignments'], []);
    qc.setQueryData(['mobile-assignments', 'completed'], [detailing('j2')]);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    const result = await loadDetailingCard(qc, 'j2');
    expect(result.card?.id).toBe('j2');
    expect(result.source).toBe('completed');
  });

  it('falls back to the cached recovery-lane job', async () => {
    const qc = new QueryClient();
    qc.setQueryData(['mobile-assignments'], []);
    qc.setQueryData(['mobile-assignments', 'completed'], []);
    qc.setQueryData(recoveryJobQueryKey('j3'), detailing('j3'));
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    const result = await loadDetailingCard(qc, 'j3');
    expect(result.card?.id).toBe('j3');
    expect(result.source).toBe('recovery');
  });

  it('returns null card when nothing is cached and the network is down', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: 0 } } });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    const result = await loadDetailingCard(qc, 'j4');
    expect(result.card).toBeNull();
    expect(result.source).toBe('none');
  });

  // Regression: an imperative fetchQuery on a SHARED key (the Jobs list reads
  // the same ['mobile-assignments'] key via useQuery) must never touch the
  // network while offline — a failed fetch would flip that key's cached
  // state to 'error' and the Jobs list would render an error banner instead
  // of its already-cached cards, even though nothing was actually wrong.
  // The cache entry must be genuinely STALE (older than the loader's 30 s
  // window) — a fresh entry already short-circuits fetchQuery regardless of
  // this fix, so it would not exercise the offline branch at all.
  it('never touches the network while offline, and leaves a stale cached shared key untouched', async () => {
    vi.useFakeTimers();
    try {
      const qc = createMobileQueryClient();
      qc.setQueryData(ACTIVE_KEY, [detailing('j5')]);
      vi.advanceTimersByTime(60_000);
      const fetchMock = vi.spyOn(globalThis, 'fetch');
      setOnline(false);

      const result = await loadDetailingCard(qc, 'j5');

      expect(result.card?.id).toBe('j5');
      expect(fetchMock).not.toHaveBeenCalled();
      expect(qc.getQueryState(ACTIVE_KEY)?.status).toBe('success');
      expect(qc.getQueryData(ACTIVE_KEY)).toEqual([detailing('j5')]);
    } finally {
      vi.useRealTimers();
    }
  });

  // Regression: a STALE but populated shared key, online, with a dead link
  // (fetch rejects) must never flip to 'error'. The Jobs list subscribes to
  // the same key and would render an error banner over its own cached cards.
  // The refresh runs outside the query (no fetchQuery), so a failure only
  // falls back to the cached value.
  it('serves stale cached data on a dead link without ever erroring the shared key', async () => {
    vi.useFakeTimers();
    try {
      const qc = createMobileQueryClient();
      qc.setQueryData(ACTIVE_KEY, [detailing('j7')]);
      vi.advanceTimersByTime(60_000); // now stale (> 30s staleTime)
      const fetchQuerySpy = vi.spyOn(qc, 'fetchQuery');
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

      const result = await loadDetailingCard(qc, 'j7');

      expect(result.card?.id).toBe('j7');
      expect(result.source).toBe('active');
      expect(qc.getQueryState(ACTIVE_KEY)?.status).toBe('success');
      expect(fetchQuerySpy).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  // Field bug 2026-11-30: Collected → Open voucher → Back to job showed the
  // job before Collected, because the form reopened from the old cached card.
  it('reads a STALE cached job again from the server when online', async () => {
    vi.useFakeTimers();
    try {
      const qc = createMobileQueryClient();
      qc.setQueryData(ACTIVE_KEY, [{ ...detailing('j9'), visitCollected: false }]);
      vi.advanceTimersByTime(60_000);
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(JSON.stringify({ success: true, data: [{ ...detailing('j9'), visitCollected: true }] }), { status: 200 }),
      );

      const result = await loadDetailingCard(qc, 'j9');

      expect(result.card?.visitCollected).toBe(true);
      expect(qc.getQueryData<AssignmentCard[]>(ACTIVE_KEY)?.[0]).toMatchObject({ visitCollected: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads a job marked changed again even inside the 30 s window, without refetching on the mark itself', async () => {
    const qc = createMobileQueryClient();
    qc.setQueryData(ACTIVE_KEY, [{ ...detailing('j10'), visitCollected: false }]);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: [{ ...detailing('j10'), visitCollected: true }] }), { status: 200 }),
    );

    markJobCardsChanged(qc, 'j10');
    expect(fetchMock).not.toHaveBeenCalled();

    const result = await loadDetailingCard(qc, 'j10');
    expect(result.card?.visitCollected).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not refetch a FRESH cached key', async () => {
    const qc = createMobileQueryClient();
    qc.setQueryData(ACTIVE_KEY, [detailing('j8')]);
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const fetchQuerySpy = vi.spyOn(qc, 'fetchQuery');
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    const result = await loadDetailingCard(qc, 'j8');

    expect(result.card?.id).toBe('j8');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fetchQuerySpy).not.toHaveBeenCalled();
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it('rethrows a 401 instead of masking a dead session with stale data', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: 0 } } });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: false, error: 'Not authenticated' }), { status: 401 }),
    );
    await expect(loadDetailingCard(qc, 'j6')).rejects.toBeInstanceOf(MobileApiError);
  });
});

it('reads through a fresh cache for live agreement updates', async () => {
  const qc = new QueryClient();
  qc.setQueryData(ACTIVE_KEY, [detailing('j')]);
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({ success: true, data: [{ ...detailing('j'), agreementNo: 'A' }] }),
  );
  const result = await loadDetailingCard(qc, 'j', new AbortController().signal);
  expect(result.card?.agreementNo).toBe('A');
});

it('preserves a started visit on offline reload and marks cards stale for online refresh', async () => {
  const qc = new QueryClient();
  const original = Object.freeze({ ...detailing('j1'), visitStarted: false, attendedBy: null });
  const other = detailing('j2');
  qc.setQueryData(ACTIVE_KEY, [original, other]);
  cacheVisitStart(qc, 'j1', 'Ali');
  expect(qc.getQueryState(ACTIVE_KEY)?.isInvalidated).toBe(true);
  expect(qc.getQueryData<AssignmentCard[]>(ACTIVE_KEY)?.[1]).toBe(other);
  expect(original.visitStarted).toBe(false);
  setOnline(false);
  expect((await loadDetailingCard(qc, 'j1')).card).toMatchObject({ visitStarted: true, attendedBy: 'Ali' });
});
