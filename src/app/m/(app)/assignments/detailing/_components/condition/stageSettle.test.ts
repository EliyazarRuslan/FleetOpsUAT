import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ get: vi.fn(), listQueued: vi.fn(), inFlight: false }));

vi.mock('@/lib/offline/queue', () => ({ isInFlight: () => m.inFlight, listQueued: m.listQueued }));
vi.mock('@/lib/mobile/client', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/mobile/client')>()),
  mobileApi: { get: m.get },
}));

import { MobileApiError, MobileNetworkError } from '@/lib/mobile/client';
import { settleStage } from './stageSettle';

const CONDITIONS_KEY = ['mobile-voucher-conditions', '5'];
const SECTION = { sectionKey: 'cust-in', role: 'CHECK_IN', locked: false, condition: null, baseline: null };

let qc: QueryClient;
beforeEach(() => {
  qc = new QueryClient();
  m.inFlight = false;
  m.listQueued.mockResolvedValue([]);
  m.get.mockResolvedValue({ sections: [SECTION] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('settleStage — a stage is only opened on a conditions copy read in this session', () => {
  it('nothing read yet: reads the stage once, then opens', async () => {
    expect(await settleStage(qc, '5', 'cust-in')).toEqual({ ready: true, queuedCopy: null });
    expect(m.get).toHaveBeenCalledTimes(1);
    expect(m.get).toHaveBeenCalledWith('/api/mobile/voucher-forms/5/conditions');
    expect(qc.getQueryData(CONDITIONS_KEY)).toEqual([SECTION]);
  });

  it('already read: no request', async () => {
    qc.setQueryData(CONDITIONS_KEY, [SECTION]);
    expect(await settleStage(qc, '5', 'cust-in')).toEqual({ ready: true, queuedCopy: null });
    expect(m.get).not.toHaveBeenCalled();
  });

  it('nothing read yet and no connection: does not open, and asks to connect once', async () => {
    m.get.mockRejectedValue(new MobileNetworkError('Failed to fetch'));
    expect(await settleStage(qc, '5', 'cust-in')).toEqual({ ready: false, reason: 'connect' });
    // Decided before anything on the phone is looked at: a phone draft does not lift the rule.
    expect(m.listQueued).not.toHaveBeenCalled();
  });

  it('nothing read yet and the read fails for another reason: the same answer, and the failure is logged', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.get.mockRejectedValue(new MobileApiError('Server error', 500));
    expect(await settleStage(qc, '5', 'cust-in')).toEqual({ ready: false, reason: 'connect' });
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});

describe('settleStage — the offline queue is given 5 s to answer', () => {
  it('a queue that does not answer: the sheet does not open', async () => {
    vi.useFakeTimers();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    qc.setQueryData(CONDITIONS_KEY, [SECTION]);
    m.listQueued.mockReturnValue(new Promise(() => {}));
    let settled: unknown = 'pending';
    void settleStage(qc, '5', 'cust-in').then((start) => {
      settled = start;
    });
    await vi.advanceTimersByTimeAsync(4_900);
    expect(settled).toBe('pending');
    await vi.advanceTimersByTimeAsync(200);
    expect(settled).toEqual({ ready: false, reason: 'latest' });
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});
