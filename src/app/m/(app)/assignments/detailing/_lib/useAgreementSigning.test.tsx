/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { agreementView } from './agreementTestKit';

const m = vi.hoisted(() => ({ get: vi.fn(), queued: [] as unknown[], snapshot: [] as unknown[] }));

vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a) },
  getMobileToken: () => 'tok',
}));
vi.mock('@/lib/offline/queue', () => ({ listQueued: vi.fn(async () => m.queued) }));
vi.mock('@/lib/offline/useOfflineQueue', () => ({
  requestImmediateFlush: vi.fn(),
  useOfflineQueue: () => ({ items: m.snapshot, online: true }),
}));

import { STAMP_POLL_MS, stampPollInterval, useAgreementSigning } from './useAgreementSigning';

function wrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  }
  return Wrapper;
}

afterEach(() => {
  m.get.mockReset();
  m.queued = [];
  m.snapshot = [];
});

describe('stampPollInterval', () => {
  it('polls only while signed and the stamp is not done', () => {
    expect(stampPollInterval(agreementView({ status: 'signed', stampStatus: 'pending' }))).toBe(STAMP_POLL_MS);
    expect(stampPollInterval(agreementView({ status: 'signed', stampStatus: 'failed' }))).toBe(STAMP_POLL_MS);
    expect(stampPollInterval(agreementView({ status: 'signed', stampStatus: 'done' }))).toBe(false);
    expect(stampPollInterval(agreementView({ status: 'awaiting' }))).toBe(false);
    expect(stampPollInterval(null)).toBe(false);
  });
});

describe('useAgreementSigning', () => {
  it('loads the view and what is queued for this job', async () => {
    m.get.mockResolvedValue({ signing: agreementView() });
    m.queued = [
      { kind: 'agreement-sign', failed: false, createdAt: 1, url: '/api/mobile/assignments/7/agreement-signing/sign' },
      { kind: 'agreement-unable', failed: false, createdAt: 2, url: '/api/mobile/assignments/8/agreement-signing/unable' },
    ];
    const { result } = renderHook(() => useAgreementSigning('7'), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.view?.signingId).toBe('s1'));
    await waitFor(() => expect(result.current.pending).toBe('sign'));
  });

  it('applyStatus merges the server answer and closes signing', async () => {
    m.get.mockResolvedValue({ signing: agreementView() });
    const { result } = renderHook(() => useAgreementSigning('7'), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.view).not.toBeNull());
    act(() => result.current.applyStatus({ status: 'signed', stampStatus: 'pending', signerName: 'Lim' }));
    await waitFor(() =>
      expect(result.current.view).toMatchObject({ status: 'signed', signerName: 'Lim', canSign: false, pageCount: 2 }));
  });

  it('holds isLoading until the queue has been read, so the form never flashes over a queued sign', async () => {
    m.get.mockResolvedValue({ signing: agreementView() });
    let release: (v: unknown[]) => void = () => {};
    const { listQueued } = await import('@/lib/offline/queue');
    vi.mocked(listQueued).mockImplementationOnce(() => new Promise((r) => { release = r as (v: unknown[]) => void; }));
    const { result } = renderHook(() => useAgreementSigning('7'), { wrapper: wrapper() });
    await waitFor(() => expect(m.get).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.isLoading).toBe(true);
    act(() => release([{ kind: 'agreement-sign', failed: false, createdAt: 1, url: '/api/mobile/assignments/7/agreement-signing/sign' }]));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.pending).toBe('sign');
  });

  it('when the queued sign leaves the queue (sent on reconnect), re-reads the queue and the agreement', async () => {
    const SIGN = { kind: 'agreement-sign', failed: false, createdAt: 1, url: '/api/mobile/assignments/7/agreement-signing/sign' };
    m.get.mockResolvedValue({ signing: agreementView() });
    m.queued = [SIGN];
    m.snapshot = [SIGN];
    const { result, rerender } = renderHook(() => useAgreementSigning('7'), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.pending).toBe('sign'));
    const reads = m.get.mock.calls.length;
    m.get.mockResolvedValue({ signing: agreementView({ status: 'signed', stampStatus: 'done', canSign: false }) });
    m.queued = [];
    m.snapshot = [];
    rerender();
    await waitFor(() => expect(result.current.pending).toBeNull());
    await waitFor(() => expect(result.current.view?.status).toBe('signed'));
    expect(m.get.mock.calls.length).toBeGreaterThan(reads);
  });

  it('does not fetch without an id', () => {
    const { result } = renderHook(() => useAgreementSigning(''), { wrapper: wrapper() });
    expect(m.get).not.toHaveBeenCalled();
    expect(result.current.view).toBeNull();
  });
});
