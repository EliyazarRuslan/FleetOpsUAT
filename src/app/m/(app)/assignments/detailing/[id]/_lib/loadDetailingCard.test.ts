/** @vitest-environment jsdom */
// src/app/m/(app)/assignments/detailing/[id]/_lib/loadDetailingCard.test.ts
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssignmentCard } from '@/lib/mobile/types';
import { loadDetailingCard, recoveryJobQueryKey } from './loadDetailingCard';

const detailing = (id: string) => ({ type: 'DETAILING', id, dispatchId: `d-${id}`, vehicleNumber: 'SKA1' }) as unknown as AssignmentCard;

afterEach(() => vi.restoreAllMocks());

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
});
