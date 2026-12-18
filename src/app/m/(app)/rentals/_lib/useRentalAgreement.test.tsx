/** @vitest-environment jsdom */
import 'fake-indexeddb/auto';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agreementView } from '../../assignments/detailing/_lib/agreementTestKit';

const m = vi.hoisted(() => ({ get: vi.fn(), pending: vi.fn(), flush: vi.fn(), pages: vi.fn() }));

vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a) },
}));
vi.mock('../../assignments/detailing/_lib/agreementOfflineSign', async (orig) => ({
  ...(await orig<object>()),
  pendingSigningFor: (id: string) => m.pending(id),
  flushSigningFor: (id: string) => m.flush(id),
}));
vi.mock('../../assignments/detailing/_lib/prefetchSigning', async (orig) => ({
  ...(await orig<object>()),
  prefetchSigningPages: (...a: unknown[]) => m.pages(...a),
}));

import { rentalAgreementToSign, useRentalAgreement } from './useRentalAgreement';

function wrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  }
  return Wrapper;
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_AGREEMENT_SIGNING_ENABLED', 'true');
  m.pending.mockResolvedValue(null);
  m.flush.mockResolvedValue('clear');
  m.pages.mockResolvedValue(2);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('rentalAgreementToSign', () => {
  it('holds the hand-out only when the server copy awaits and nothing is queued', () => {
    expect(rentalAgreementToSign(agreementView({ status: 'awaiting' }), null)).toBe(true);
    expect(rentalAgreementToSign(agreementView({ status: 'awaiting' }), 'sign')).toBe(false);
    expect(rentalAgreementToSign(agreementView({ status: 'awaiting' }), 'unable')).toBe(false);
  });

  it.each(['placing', 'signed', 'unable'] as const)('lets %s through', (status) => {
    expect(rentalAgreementToSign(agreementView({ status }), null)).toBe(false);
  });

  it('holds like the server even when this phone cannot sign the awaiting agreement', () => {
    expect(rentalAgreementToSign(agreementView({ status: 'awaiting', canSign: false }), null)).toBe(true);
  });

  it('lets an unknown or missing agreement through (the server still decides)', () => {
    expect(rentalAgreementToSign(undefined, null)).toBe(false);
    expect(rentalAgreementToSign(null, null)).toBe(false);
  });
});

describe('useRentalAgreement', () => {
  it('reads the agreement, holds while awaiting, and keeps its pages for signing offline', async () => {
    const view = agreementView({ status: 'awaiting' });
    m.get.mockResolvedValue({ signing: view });
    const { result } = renderHook(() => useRentalAgreement('J1'), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.toSign).toBe(true));
    expect(result.current.dataUpdatedAt).toBeGreaterThan(0);
    await waitFor(() => expect(m.pages).toHaveBeenCalledWith(view, 'J1'));
  });

  it('does not keep pages for an agreement that is not awaiting', async () => {
    m.get.mockResolvedValue({ signing: agreementView({ status: 'signed' }) });
    const { result } = renderHook(() => useRentalAgreement('J1'), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.dataUpdatedAt).toBeGreaterThan(0));
    expect(result.current.toSign).toBe(false);
    expect(m.pages).not.toHaveBeenCalled();
  });

  it('sends the queued sign before the hand-out and passes on its answer', async () => {
    m.get.mockResolvedValue({ signing: null });
    const { result } = renderHook(() => useRentalAgreement('J1'), { wrapper: wrapper() });
    await act(async () => { expect(await result.current.beforeHandOut()).toBe('clear'); });
    m.flush.mockResolvedValue('pending');
    await act(async () => { expect(await result.current.beforeHandOut()).toBe('pending'); });
    expect(m.flush).toHaveBeenCalledWith('J1');
  });

  it('does nothing without a job or with the feature off', async () => {
    const none = renderHook(() => useRentalAgreement(''), { wrapper: wrapper() });
    await act(async () => { expect(await none.result.current.beforeHandOut()).toBe('clear'); });
    vi.stubEnv('NEXT_PUBLIC_AGREEMENT_SIGNING_ENABLED', '');
    const off = renderHook(() => useRentalAgreement('J1'), { wrapper: wrapper() });
    expect(off.result.current.toSign).toBe(false);
    expect(m.get).not.toHaveBeenCalled();
    expect(m.flush).not.toHaveBeenCalled();
  });
});
