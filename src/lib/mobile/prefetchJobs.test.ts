/** @vitest-environment jsdom */
// src/lib/mobile/prefetchJobs.test.ts
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssignmentCard } from '@/lib/mobile/types';
import { prefetchActiveJobDetails, prefetchRecoveryPoolJobDetails } from './prefetchJobs';

afterEach(() => vi.restoreAllMocks());

// Only a DETAILING card whose planner slot is the recovery-lane marker
// ('BREAKDOWN') has a row behind /api/mobile/recoveries/job/:id — that
// endpoint's query is `WHERE j.time_slot = 'BREAKDOWN'`, so prefetching it
// for an ordinary dispatched detailing job (any other timeSlot) always 404s.
const cards = [
  { type: 'DETAILING', id: 'a', dispatchId: 'd1', timeSlot: 'BREAKDOWN' },
  { type: 'BREAKDOWN', id: 'b' },
  { type: 'DETAILING', id: 'c', dispatchId: 'd2', timeSlot: 'AM' },
  { type: 'DETAILING', id: 'd', dispatchId: 'd3', timeSlot: 'BREAKDOWN' },
] as unknown as AssignmentCard[];

describe('prefetchActiveJobDetails', () => {
  it('prefetches the recovery-lane job query only for recovery-lane (timeSlot BREAKDOWN) detailing cards, once', async () => {
    const qc = new QueryClient();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((input) =>
      Promise.resolve(new Response(JSON.stringify({ success: true, data: { id: String(input).split('/').pop() } }), { status: 200 })),
    );
    await prefetchActiveJobDetails(qc, cards);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(qc.getQueryData(['mobile-recovery-job', 'a'])).toBeTruthy();
    expect(qc.getQueryData(['mobile-recovery-job', 'c'])).toBeUndefined();
    await prefetchActiveJobDetails(qc, cards); // fresh → no refetch
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never throws when the network is down', async () => {
    const qc = new QueryClient();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    await expect(prefetchActiveJobDetails(qc, cards)).resolves.toBeUndefined();
  });

  it('logs a failure — prefetchQuery swallows its own rejection, so logging must happen inside the queryFn, not via .catch on prefetchQuery itself', async () => {
    const qc = new QueryClient();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    await prefetchActiveJobDetails(qc, cards);
    expect(warn).toHaveBeenCalled();
  });
});

describe('prefetchRecoveryPoolJobDetails', () => {
  const items = [
    { sourceJobId: 'j1' },
    { sourceJobId: null },
    { sourceJobId: 'j1' }, // duplicate — the pool can list the same source job more than once
    {}, // no sourceJobId at all (legacy case, no replicated detailing job)
    { sourceJobId: 'j2' },
  ] as { sourceJobId?: string | null }[];

  it('prefetches only items that carry a sourceJobId, deduped', async () => {
    const qc = new QueryClient();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((input) =>
      Promise.resolve(new Response(JSON.stringify({ success: true, data: { id: String(input).split('/').pop() } }), { status: 200 })),
    );
    await prefetchRecoveryPoolJobDetails(qc, items);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(qc.getQueryData(['mobile-recovery-job', 'j1'])).toBeTruthy();
    expect(qc.getQueryData(['mobile-recovery-job', 'j2'])).toBeTruthy();
  });

  it('never throws when the network is down', async () => {
    const qc = new QueryClient();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    await expect(prefetchRecoveryPoolJobDetails(qc, items)).resolves.toBeUndefined();
  });
});
