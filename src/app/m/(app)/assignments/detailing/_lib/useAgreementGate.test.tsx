/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { agreementView } from './agreementTestKit';

const m = vi.hoisted(() => ({ get: vi.fn(), pending: vi.fn(), flush: vi.fn() }));

vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a) },
}));
vi.mock('./agreementOfflineSign', async (orig) => ({
  ...(await orig<object>()),
  pendingSigningFor: (id: string) => m.pending(id),
  flushSigningFor: (id: string) => m.flush(id),
}));

import { agreementStillToSign, useAgreementGate } from './useAgreementGate';

function wrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  }
  return Wrapper;
}

afterEach(() => {
  m.get.mockReset();
  m.pending.mockReset();
  m.flush.mockReset();
});

describe('agreementStillToSign', () => {
  it('trusts the card unless the phone knows it is signed or marked can\'t sign', () => {
    expect(agreementStillToSign(false, agreementView())).toBe(false);
    expect(agreementStillToSign(true, null)).toBe(true);
    expect(agreementStillToSign(true, agreementView({ status: 'awaiting' }))).toBe(true);
    expect(agreementStillToSign(true, agreementView({ status: 'signed' }))).toBe(false);
    expect(agreementStillToSign(true, agreementView({ status: 'unable' }))).toBe(false);
  });
});

describe('useAgreementGate', () => {
  it('no queued write: beforeDelivered is clear without flushing', async () => {
    m.get.mockResolvedValue({ signing: agreementView() });
    m.pending.mockResolvedValue(null);
    const { result } = renderHook(() => useAgreementGate('7', true), { wrapper: wrapper() });
    await waitFor(() => expect(m.pending).toHaveBeenCalled());
    expect(result.current.toSign).toBe(true);
    await expect(result.current.beforeDelivered()).resolves.toBe('clear');
    expect(m.flush).not.toHaveBeenCalled();
  });

  it('a queued sign: reported, and beforeDelivered flushes this job then re-reads', async () => {
    m.get.mockResolvedValue({ signing: agreementView() });
    m.pending.mockResolvedValue('sign');
    m.flush.mockResolvedValue('pending');
    const { result } = renderHook(() => useAgreementGate('7', true), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.pending).toBe('sign'));
    let out: string | undefined;
    await act(async () => { out = await result.current.beforeDelivered(); });
    expect(out).toBe('pending');
    expect(m.flush).toHaveBeenCalledWith('7');
    expect(m.pending.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('card says nothing to sign: does not fetch the agreement', async () => {
    m.pending.mockResolvedValue(null);
    const { result } = renderHook(() => useAgreementGate('7', false), { wrapper: wrapper() });
    await waitFor(() => expect(m.pending).toHaveBeenCalled());
    expect(m.get).not.toHaveBeenCalled();
    expect(result.current.toSign).toBe(false);
  });
});
