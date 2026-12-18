/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ queued: [] as unknown[], snapshot: [] as unknown[], get: vi.fn() }));

vi.mock('@/lib/offline/queue', () => ({ listQueued: vi.fn(async () => m.queued), discardQueued: vi.fn() }));
vi.mock('@/lib/offline/useOfflineQueue', () => ({
  requestImmediateFlush: vi.fn(),
  useOfflineQueue: () => ({ items: m.snapshot, online: true }),
}));
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a) },
}));

import { agreementPendingKey, PENDING_POLL_MS, useAgreementPending } from './useAgreementPending';
import { agreementQueryKey } from './prefetchSigning';

const SIGN = { kind: 'agreement-sign', failed: false, createdAt: 1, url: '/api/mobile/assignments/7/agreement-signing/sign' };

function setup(qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 10_000 } } })) {
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  }
  return { qc, Wrapper };
}

afterEach(() => {
  m.queued = [];
  m.snapshot = [];
  m.get.mockReset();
  vi.useRealTimers();
});

describe('useAgreementPending', () => {
  it('reads the queue on every mount, never a cached answer from another screen', async () => {
    const { qc, Wrapper } = setup();
    qc.setQueryData(agreementPendingKey('7'), null); // cached seconds ago: nothing queued
    m.queued = [SIGN]; // since then: retried on /m/sync
    const { result } = renderHook(() => useAgreementPending('7'), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.pending).toBe('sign'));
  });

  it('a cached "sign" that has since left the queue is not served', async () => {
    const { qc, Wrapper } = setup();
    qc.setQueryData(agreementPendingKey('7'), 'sign');
    m.queued = [];
    const { result } = renderHook(() => useAgreementPending('7'), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.pending).toBeNull());
  });

  it('notices a write sent before the shared snapshot ever saw it, then re-reads the agreement', async () => {
    const { qc, Wrapper } = setup();
    m.queued = [SIGN];
    const { result } = renderHook(() => useAgreementPending('7'), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.pending).toBe('sign'));
    const spy = vi.spyOn(qc, 'invalidateQueries');
    m.queued = []; // sent on reconnect; the snapshot stayed empty throughout
    await waitFor(() => expect(result.current.pending).toBeNull(), { timeout: PENDING_POLL_MS + 2_000 });
    expect(spy).toHaveBeenCalledWith({ queryKey: agreementQueryKey('7') });
  }, PENDING_POLL_MS + 5_000);

  it('a snapshot change for this job reads the queue again', async () => {
    const { Wrapper } = setup();
    const { result, rerender } = renderHook(() => useAgreementPending('7'), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    m.queued = [SIGN];
    m.snapshot = [SIGN];
    rerender();
    await waitFor(() => expect(result.current.pending).toBe('sign'));
  });
});
