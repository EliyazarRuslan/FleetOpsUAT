/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { agreementView } from './agreementTestKit';

const m = vi.hoisted(() => ({ get: vi.fn(), queued: [] as unknown[] }));

vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a) },
  getMobileToken: () => 'tok',
}));
vi.mock('@/lib/offline/queue', () => ({ listQueued: vi.fn(async () => m.queued) }));
vi.mock('@/lib/offline/useOfflineQueue', () => ({ requestImmediateFlush: vi.fn() }));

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

  it('does not fetch without an id', () => {
    const { result } = renderHook(() => useAgreementSigning(''), { wrapper: wrapper() });
    expect(m.get).not.toHaveBeenCalled();
    expect(result.current.view).toBeNull();
  });
});
