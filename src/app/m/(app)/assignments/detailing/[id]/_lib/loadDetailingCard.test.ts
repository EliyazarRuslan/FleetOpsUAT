/** @vitest-environment jsdom */
// src/app/m/(app)/assignments/detailing/[id]/_lib/loadDetailingCard.test.ts
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MobileApiError } from '@/lib/mobile/client';
import { createMobileQueryClient } from '@/lib/offline/queryPersistence';
import type { AssignmentCard } from '@/lib/mobile/types';
import { ACTIVE_KEY, loadDetailingCard, recoveryJobQueryKey } from './loadDetailingCard';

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
  // (fetch rejects) must never flip to 'error' either. Previously this went
  // through fetchQuery(retry: 0), which — on failure — writes 'error' onto
  // the SHARED key before the loader's catch falls back to getQueryData; the
  // Jobs list (subscribed to the same key) would render an error banner over
  // its own cached cards for one render. The fix: serve the cached value
  // immediately and fire-and-forget an invalidate so the list's OWN retry
  // policy (not this loader's retry: 0) governs the refetch.
  it('serves stale cached data on a dead link without ever erroring the shared key, and triggers a background invalidate', async () => {
    vi.useFakeTimers();
    try {
      const qc = createMobileQueryClient();
      qc.setQueryData(ACTIVE_KEY, [detailing('j7')]);
      vi.advanceTimersByTime(60_000); // now stale (> 30s staleTime)
      const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
      const fetchQuerySpy = vi.spyOn(qc, 'fetchQuery');
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

      const result = await loadDetailingCard(qc, 'j7');

      expect(result.card?.id).toBe('j7');
      expect(result.source).toBe('active');
      expect(qc.getQueryState(ACTIVE_KEY)?.status).toBe('success');
      expect(fetchQuerySpy).not.toHaveBeenCalled();
      expect(invalidateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: ACTIVE_KEY, refetchType: 'active', exact: true }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not invalidate a FRESH cached key', async () => {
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
