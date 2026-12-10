/** @vitest-environment jsdom */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DetailingCard } from '@/lib/mobile/types';

const m = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), enabled: true }));

vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a), post: (...a: unknown[]) => m.post(...a) },
}));
vi.mock('@/lib/jobMarking/flag', () => ({ jobMarkingEnabledInBrowserBundle: () => m.enabled }));

import { MobileApiError, MobileNetworkError } from '@/lib/mobile/client';
import { jobVoucherQueryKey, useJobVoucher } from './useJobVoucher';
import { usePrepareJobVoucher } from './usePrepareJobVoucher';

const CARD = { id: '77', vehicleNumber: 'SNB1234A', company: 'Acme', vehicleType: 'Sedan' } as unknown as DetailingCard;
const REF = { id: 5, voucherNo: 'VF-000005', voucherType: 'rental-st-passenger', status: 'DRAFT' };
const FORM = { ...REF, jobId: 77, formData: {}, signatures: [] };

const KEY = ['mobile-job-voucher', '77', 'exchange'];

let qc: QueryClient;
function setup(card: DetailingCard | null = CARD, queries: object = { retry: false }) {
  qc = new QueryClient({ defaultOptions: { queries } });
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
    expect(m.get).toHaveBeenCalledWith('/api/mobile/assignments/77/voucher?kind=exchange');
  });

  it("asks for the job's kind", async () => {
    setup({ ...CARD, isOpenRental: true } as DetailingCard);
    await waitFor(() => expect(m.get).toHaveBeenCalledWith('/api/mobile/assignments/77/voucher?kind=rental'));
    // A voucher of one kind is never cached as the answer for the other.
    expect(qc.getQueryState(['mobile-job-voucher', '77', 'rental'])).toBeDefined();
    expect(qc.getQueryState(KEY)).toBeUndefined();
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
    expect(qc.getQueryState(KEY)?.status).toBe('success');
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
      await qc.refetchQueries({ queryKey: KEY });
    });
    expect(result.current.state).toEqual({ kind: 'ready', voucher: REF });
  });

  it('paused with no data reads as unreachable', async () => {
    // The phone knows it is offline and nothing is cached: the first read fails and waits for a connection.
    onlineManager.setOnline(false);
    m.get.mockRejectedValue(new MobileNetworkError('offline'));
    try {
      const { result } = setup(CARD, { retry: 1, networkMode: 'offlineFirst' });
      await waitFor(() => expect(qc.getQueryState(KEY)?.fetchStatus).toBe('paused'), { timeout: 3000 });
      expect(qc.getQueryState(KEY)?.status).toBe('pending');
      expect(result.current.state).toEqual({ kind: 'unreachable' });
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('uses the pinned query key, one per kind of form', () => {
    expect(jobVoucherQueryKey('77', 'exchange')).toEqual(KEY);
    expect(jobVoucherQueryKey('77', 'rental')).toEqual(['mobile-job-voucher', '77', 'rental']);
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

  it('a read still on the wire when the start lands does not put "no voucher" back', async () => {
    m.post.mockResolvedValue({ voucher: FORM, created: true });
    const { result } = setup();
    await waitFor(() => expect(result.current.state.kind).toBe('none'));
    // A refetch (e.g. the app coming back to the front) asked before the voucher existed…
    let answer: (v: unknown) => void = () => {};
    m.get.mockReturnValue(new Promise((r) => (answer = r)));
    void qc.refetchQueries({ queryKey: KEY });
    await waitFor(() => expect(m.get).toHaveBeenCalledTimes(2));
    await act(async () => {
      await result.current.start('rental-st-passenger');
    });
    // …and answers after the start has stored it.
    await act(async () => answer({ voucher: null }));
    expect(result.current.state).toEqual({ kind: 'ready', voucher: REF });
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

describe('usePrepareJobVoucher (ahead of time)', () => {
  function setup(card: DetailingCard) {
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    return renderHook(() => {
      const voucher = useJobVoucher(card, 'Tan Ah Kow');
      usePrepareJobVoucher(card, voucher.state, voucher.prepare);
      return voucher;
    }, { wrapper });
  }
  const STARTED = { ...CARD, visitStarted: true } as unknown as DetailingCard;
  const EXCHANGE = { ...FORM, voucherType: 'exchange-passenger' };

  it('creates the voucher once the visit is started, so it is on the phone before signal is lost', async () => {
    m.post.mockResolvedValue({ voucher: EXCHANGE, created: true });
    const { result } = setup(STARTED);
    await waitFor(() => expect(result.current.state.kind).toBe('ready'));
    expect(m.post).toHaveBeenCalledTimes(1);
    expect(m.post).toHaveBeenCalledWith('/api/mobile/assignments/77/voucher', expect.objectContaining({ voucherType: 'exchange-passenger' }));
    // Quiet: nothing shows as starting or failed.
    expect(result.current.starting).toBe(false);
    expect(result.current.startError).toBe('');
  });

  it('never creates one for a job whose visit is not started', async () => {
    const { result } = setup({ ...CARD, visitStarted: false } as unknown as DetailingCard);
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'none' }));
    expect(m.post).not.toHaveBeenCalled();
  });

  it('never creates a second one when the job already has its voucher', async () => {
    m.get.mockResolvedValue({ voucher: REF });
    const { result } = setup(STARTED);
    await waitFor(() => expect(result.current.state.kind).toBe('ready'));
    expect(m.post).not.toHaveBeenCalled();
  });

  it('leaves the first tap to ask on a rental job', async () => {
    m.get.mockResolvedValue({ voucher: null });
    setup({ ...STARTED, isOpenRental: true } as unknown as DetailingCard);
    await waitFor(() => expect(m.get).toHaveBeenCalled());
    await act(async () => {});
    expect(m.post).not.toHaveBeenCalled();
  });

  it('stays quiet when the create fails — the first tap works as before', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.post.mockRejectedValueOnce(new MobileNetworkError('offline'));
    const { result } = setup(STARTED);
    await waitFor(() => expect(m.post).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(result.current.state).toEqual({ kind: 'none' });
    expect(result.current.startError).toBe('');
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });
});

describe('useJobVoucher — Service Breakdown Form', () => {
  const RECOVERY = { ...CARD, detailNo: 'CRSR0000072', workshopPairs: [] } as unknown as DetailingCard;
  const FIXED = { code: 'RETURNED' as const, outsourceType: null, vendor: null };
  const BD_FORM = { ...FORM, id: 9, voucherNo: 'VF-000009', voucherType: 'service-breakdown' };

  function setupOutcome(outcome: typeof FIXED | null) {
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    return renderHook(({ o }) => useJobVoucher(RECOVERY, 'Tan Ah Kow', o), { wrapper, initialProps: { o: outcome } });
  }

  it('asks for the breakdown kind once the recovery is fixed on site', async () => {
    setupOutcome(FIXED);
    await waitFor(() => expect(m.get).toHaveBeenCalledWith('/api/mobile/assignments/77/voucher?kind=breakdown'));
  });

  it('creates the service breakdown form with the action filled from the outcome', async () => {
    m.post.mockResolvedValue({ voucher: BD_FORM, created: true });
    const { result } = setupOutcome(FIXED);
    await act(async () => { await result.current.start('service-breakdown'); });
    const body = m.post.mock.calls[0][1] as { voucherType: string; formData: Record<string, string> };
    expect(body.voucherType).toBe('service-breakdown');
    expect(body.formData['response.actionTaken']).toBe('Fixed on site');
    expect(qc.getQueryData(['mobile-job-voucher', '77', 'breakdown'])).toMatchObject({ id: 9 });
  });

  it('reports a signed form on the job as a conflict, and forgets it when the outcome changes', async () => {
    m.post.mockRejectedValue(new MobileApiError('A signed Vehicle Exchange Form is already on this job.', 409, 'OTHER_FORM_SIGNED'));
    const { result, rerender } = setupOutcome(FIXED);
    await act(async () => { await result.current.prepare('service-breakdown').catch(() => undefined); });
    // Kept in the query cache (shared with the page's other instances): observers hear it on the next tick.
    await waitFor(() => expect(result.current.conflict).toBe('A signed Vehicle Exchange Form is already on this job.'));
    rerender({ o: null });
    expect(result.current.conflict).toBeNull();
  });
});

describe('usePrepareJobVoucher — switching to the Service Breakdown Form', () => {
  const STARTED = { ...CARD, visitStarted: true, detailNo: 'CRSR0000072', workshopPairs: [] } as unknown as DetailingCard;
  const FIXED = { code: 'RETURNED' as const, outsourceType: null, vendor: null };
  function setup(outcome: typeof FIXED | null) {
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    return renderHook(({ o }) => {
      // A fresh card object every render, as the page passes it.
      const card = { ...STARTED } as DetailingCard;
      const voucher = useJobVoucher(card, 'Tan Ah Kow', o);
      usePrepareJobVoucher(card, voucher.state, voucher.prepare, o?.code ?? null);
      return voucher;
    }, { wrapper, initialProps: { o: outcome } });
  }

  it('picking Fixed on site after Start does not create or switch anything by itself', async () => {
    m.post.mockImplementation(async (_url: string, body: { voucherType: string }) => ({
      voucher: { ...FORM, id: 5, voucherType: body.voucherType },
      created: true,
    }));
    const { result, rerender } = setup(null);
    await waitFor(() => expect(result.current.state.kind).toBe('ready'));
    rerender({ o: FIXED });
    await new Promise((r) => setTimeout(r, 20));
    expect(m.post).toHaveBeenCalledTimes(1);
    expect(m.post.mock.calls[0][1]).toMatchObject({ voucherType: 'exchange-passenger' });
  });


});

describe('useJobVoucher — a filed recovery shows the form it really has', () => {
  const RECOVERY = { ...CARD, detailNo: 'CRSR0000072', workshopPairs: [] } as unknown as DetailingCard;
  const FIXED = { code: 'RETURNED' as const, outsourceType: null, vendor: null };
  const EXCHANGE_REF = { id: 5, voucherNo: 'VF-000005', voucherType: 'exchange-passenger', status: 'SIGNED' };

  function setupLocked(locked: boolean) {
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    return renderHook(() => useJobVoucher(RECOVERY, 'Tan Ah Kow', FIXED, { locked }), { wrapper });
  }

  it('locked: no breakdown form on the job → its exchange voucher', async () => {
    m.get.mockImplementation(async (url: string) => ({ voucher: url.endsWith('kind=exchange') ? EXCHANGE_REF : null }));
    const { result } = setupLocked(true);
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'ready', voucher: EXCHANGE_REF }));
  });

  it('open job: no fallback — the SRT starts the form', async () => {
    m.get.mockImplementation(async (url: string) => ({ voucher: url.endsWith('kind=exchange') ? EXCHANGE_REF : null }));
    const { result } = setupLocked(false);
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'none' }));
  });
});

describe('useJobVoucher — one rental leg', () => {
  const RENTAL = { ...CARD, isOpenRental: true } as unknown as DetailingCard;
  const CLOSE_REF = { id: 12, voucherNo: 'VF-000012', voucherType: 'rental-lt-close-passenger', status: 'DRAFT' };
  const SIGNED_LINK = { kind: 'signed', voucherId: 3, voucherNo: 'VF-000003', term: 'lt', twoSection: false };

  function setupLeg(options: { leg?: 'open' | 'close'; plate?: string }, card: DetailingCard = RENTAL) {
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    return renderHook(() => useJobVoucher(card, 'Tan Ah Kow', null, options), { wrapper });
  }

  it('asks for the leg, with the typed plate compacted, and keys the answer on both', async () => {
    m.get.mockResolvedValue({ voucher: null, link: SIGNED_LINK });
    const { result } = setupLeg({ leg: 'close', plate: ' spc 9289u ' });
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'none' }));
    expect(m.get).toHaveBeenCalledWith('/api/mobile/assignments/77/voucher?kind=rental&leg=close&plate=SPC9289U');
    expect(result.current.link).toEqual(SIGNED_LINK);
    expect(qc.getQueryState(['mobile-job-voucher', '77', 'rental', 'close', 'SPC9289U'])).toBeDefined();
    expect(jobVoucherQueryKey('77', 'rental', 'open')).toEqual(['mobile-job-voucher', '77', 'rental', 'open', '']);
  });

  it('no link answered (an Open leg) reads as null', async () => {
    m.get.mockResolvedValue({ voucher: null });
    const { result } = setupLeg({ leg: 'open' });
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'none' }));
    expect(m.get).toHaveBeenCalledWith('/api/mobile/assignments/77/voucher?kind=rental&leg=open');
    expect(result.current.link).toBeNull();
  });

  it('a leg means nothing on a job that is not a rental', async () => {
    const { result } = setupLeg({ leg: 'close', plate: 'SPC9289U' }, CARD);
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'none' }));
    expect(m.get).toHaveBeenCalledWith('/api/mobile/assignments/77/voucher?kind=exchange');
    expect(result.current.link).toBeNull();
  });

  it('starts the Close on the car coming back, and every reader of that leg sees it', async () => {
    m.get.mockResolvedValue({ voucher: null, link: SIGNED_LINK });
    m.post.mockResolvedValue({ voucher: { ...FORM, ...CLOSE_REF }, created: true });
    const { result } = setupLeg({ leg: 'close', plate: 'spc9289u' });
    await waitFor(() => expect(result.current.state.kind).toBe('none'));
    // The sign gates read the same leg with no plate typed.
    qc.setQueryData(['mobile-job-voucher', '77', 'rental', 'close', ''], { voucher: null, link: null });
    await act(async () => {
      await result.current.start('rental-lt-close-passenger');
    });
    const body = m.post.mock.calls[0][1] as { vehicleNumber: string; formData: Record<string, string> };
    expect(body.vehicleNumber).toBe('SPC9289U');
    expect(Object.values(body.formData)).not.toContain('SNB1234A');
    expect(result.current.state).toEqual({ kind: 'ready', voucher: CLOSE_REF });
    expect(result.current.link).toEqual(SIGNED_LINK);
    expect(qc.getQueryData(['mobile-job-voucher', '77', 'rental', 'close', ''])).toEqual({ voucher: CLOSE_REF, link: null });
  });

  it('a Close with no plate typed is made for the job vehicle', async () => {
    m.post.mockResolvedValue({ voucher: { ...FORM, ...CLOSE_REF }, created: true });
    const { result } = setupLeg({ leg: 'close' });
    await waitFor(() => expect(result.current.state.kind).toBe('none'));
    await act(async () => {
      await result.current.start('rental-lt-close-passenger');
    });
    expect(m.post.mock.calls[0][1]).toMatchObject({ vehicleNumber: 'SNB1234A' });
  });
});
