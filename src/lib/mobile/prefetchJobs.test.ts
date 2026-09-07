/** @vitest-environment jsdom */
// src/lib/mobile/prefetchJobs.test.ts
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssignmentCard } from '@/lib/mobile/types';
import { prefetchActiveJobDetails } from './prefetchJobs';

afterEach(() => vi.restoreAllMocks());

const cards = [
  { type: 'DETAILING', id: 'a', dispatchId: 'd1' },
  { type: 'BREAKDOWN', id: 'b' },
  { type: 'DETAILING', id: 'c', dispatchId: 'd2' },
] as unknown as AssignmentCard[];

describe('prefetchActiveJobDetails', () => {
  it('prefetches the recovery-lane job query for each detailing card, once', async () => {
    const qc = new QueryClient();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((input) =>
      Promise.resolve(new Response(JSON.stringify({ success: true, data: { id: String(input).split('/').pop() } }), { status: 200 })),
    );
    await prefetchActiveJobDetails(qc, cards);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(qc.getQueryData(['mobile-recovery-job', 'a'])).toBeTruthy();
    await prefetchActiveJobDetails(qc, cards); // fresh → no refetch
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never throws when the network is down', async () => {
    const qc = new QueryClient();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    await expect(prefetchActiveJobDetails(qc, cards)).resolves.toBeUndefined();
  });
});
