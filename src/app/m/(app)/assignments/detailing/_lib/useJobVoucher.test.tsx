/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DetailingCard } from '@/lib/mobile/types';

const m = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), enabled: true }));

vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a), post: (...a: unknown[]) => m.post(...a) },
}));
vi.mock('@/lib/jobMarking/flag', () => ({ jobMarkingEnabled: () => m.enabled }));

import { MobileApiError, MobileNetworkError } from '@/lib/mobile/client';
import { jobVoucherQueryKey, useJobVoucher } from './useJobVoucher';

const CARD = { id: '77', vehicleNumber: 'SNB1234A', company: 'Acme', vehicleType: 'Sedan' } as unknown as DetailingCard;
const REF = { id: 5, voucherNo: 'VF-000005', voucherType: 'rental-st-passenger', status: 'DRAFT' };
const FORM = { ...REF, jobId: 77, formData: {}, signatures: [] };

let qc: QueryClient;
function setup(card: DetailingCard | null = CARD) {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return renderHook(() => useJobVoucher(card, 'Tan Ah Kow'), { wrapper });
}

beforeEach(() => {
  m.enabled = true;
  m.get.mockResolvedValue({ voucher: null });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('useJobVoucher state', () => {
  it('is off and makes no call when the flag is off', () => {
    m.enabled = false;
    const { result } = setup();
    expect(result.current.state).toEqual({ kind: 'off' });
    expect(m.get).not.toHaveBeenCalled();
  });

  it('makes no call without a card', () => {
    const { result } = setup(null);
    expect(result.current.state).toEqual({ kind: 'loading' });
    expect(m.get).not.toHaveBeenCalled();
  });

  it('200 with voucher null reads as none', async () => {
    const { result } = setup();
    expect(result.current.state).toEqual({ kind: 'loading' });
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'none' }));
    expect(m.get).toHaveBeenCalledWith('/api/mobile/assignments/77/voucher');
  });

  it('is ready with the voucher the job already has', async () => {
    m.get.mockResolvedValue({ voucher: REF });
    const { result } = setup();
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'ready', voucher: REF }));
  });

  it('404 reads as off — the caller is not on the job (or marking is off on the server)', async () => {
    m.get.mockRejectedValue(new MobileApiError('Not found', 404));
    const { result } = setup();
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'off' }));
    // Settled, not an error: no retry and no refetch loop.
    expect(qc.getQueryState(jobVoucherQueryKey('77'))?.status).toBe('success');
    expect(m.get).toHaveBeenCalledTimes(1);
  });

  it('is unreachable when the GET fails otherwise and nothing is cached', async () => {
    m.get.mockRejectedValue(new MobileNetworkError('offline'));
    const { result } = setup();
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'unreachable' }));
  });

  it('keeps showing the cached voucher when a refetch fails', async () => {
    m.get.mockResolvedValue({ voucher: REF });
    const { result } = setup();
    await waitFor(() => expect(result.current.state.kind).toBe('ready'));
    m.get.mockRejectedValue(new MobileApiError('boom', 500));
    await act(async () => {
      await qc.refetchQueries({ queryKey: jobVoucherQueryKey('77') });
    });
    expect(result.current.state).toEqual({ kind: 'ready', voucher: REF });
  });

  it('uses the pinned query key', () => {
    expect(jobVoucherQueryKey('77')).toEqual(['mobile-job-voucher', '77']);
  });
});

describe('useJobVoucher start', () => {
  it('posts the prefilled form and flips to ready from the cache without a refetch', async () => {
    m.post.mockResolvedValue({ voucher: FORM, created: true });
    const { result } = setup();
    await waitFor(() => expect(result.current.state.kind).toBe('none'));
    let ref;
    await act(async () => {
      ref = await result.current.start('rental-st-passenger');
    });
    expect(ref).toEqual(REF);
    const [url, body] = m.post.mock.calls[0] as [string, Record<string, unknown>];
    expect(url).toBe('/api/mobile/assignments/77/voucher');
    expect(body).toMatchObject({ voucherType: 'rental-st-passenger', vehicleNumber: 'SNB1234A', company: 'Acme' });
    expect(body.formData).toBeTypeOf('object');
    expect(result.current.state).toEqual({ kind: 'ready', voucher: REF });
    expect(m.get).toHaveBeenCalledTimes(1);
    expect(result.current.startError).toBe('');
  });

  it('shows the connect message and rejects when offline, without retrying', async () => {
    m.post.mockRejectedValue(new MobileNetworkError('offline'));
    const { result } = setup();
    await waitFor(() => expect(result.current.state.kind).toBe('none'));
    const msg = 'Connect to start marking for this job. After that it works offline.';
    await act(async () => {
      await expect(result.current.start('rental-st-passenger')).rejects.toThrow(msg);
    });
    expect(result.current.startError).toBe(msg);
    expect(m.post).toHaveBeenCalledTimes(1);
    expect(result.current.starting).toBe(false);
  });

  it('explains a BUSY 503', async () => {
    m.post.mockRejectedValue(new MobileApiError('busy', 503, 'BUSY'));
    const { result } = setup();
    await waitFor(() => expect(result.current.state.kind).toBe('none'));
    await act(async () => {
      await expect(result.current.start('rental-st-passenger')).rejects.toThrow('Someone else is starting this just now. Try again.');
    });
    expect(result.current.startError).toBe('Someone else is starting this just now. Try again.');
  });

  it('rejects an unknown voucher type with no network call', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.state.kind).toBe('none'));
    await act(async () => {
      await expect(result.current.start('nope' as never)).rejects.toThrow('This form is not available. Ask the office.');
    });
    expect(m.post).not.toHaveBeenCalled();
    expect(result.current.startError).toBe('This form is not available. Ask the office.');
  });

  it('returns the same in-flight promise on a second call while starting', async () => {
    let release: (v: unknown) => void = () => {};
    m.post.mockReturnValue(new Promise((r) => (release = r)));
    const { result } = setup();
    await waitFor(() => expect(result.current.state.kind).toBe('none'));
    let p1: Promise<unknown> = Promise.resolve();
    let p2: Promise<unknown> = Promise.resolve();
    act(() => {
      p1 = result.current.start('rental-st-passenger');
      p2 = result.current.start('rental-st-passenger');
    });
    expect(p2).toBe(p1);
    expect(m.post).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(result.current.starting).toBe(true));
    await act(async () => {
      release({ voucher: FORM, created: false });
      await p1;
    });
    expect(result.current.starting).toBe(false);
  });
});
