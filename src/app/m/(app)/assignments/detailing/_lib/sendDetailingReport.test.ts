import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ submitOrQueue: vi.fn(), listQueued: vi.fn() }));
vi.mock('@/lib/offline/submitOrQueue', () => ({ submitOrQueue: m.submitOrQueue }));
vi.mock('@/lib/offline/queue', () => ({ listQueued: m.listQueued }));
vi.mock('@/lib/mobile/receiptStore', () => ({ showReceipt: vi.fn() }));
vi.mock('@/lib/offline/clientId', () => ({ clearStableClientId: vi.fn() }));
vi.mock('./queuedMileageRestore', () => ({ dropRefusedSave: vi.fn(async () => undefined) }));

import { MobileApiError } from '@/lib/mobile/client';
import { SIGNATURES_MISSING_CODE } from '@/lib/offline/conflict409';
import { sendDetailingReport } from './sendDetailingReport';

const args = {
  assignmentId: '77',
  clientReportId: 'r1',
  payload: {} as Parameters<typeof sendDetailingReport>[0]['payload'],
  outcome: { parkedAtWorkshop: false },
  homePath: '/m/assignments',
  pathname: '/m/assignments/detailing',
  replace: vi.fn(),
  onScopeOnly: vi.fn(),
  receipt: {} as Parameters<typeof sendDetailingReport>[0]['receipt'],
};

afterEach(() => vi.clearAllMocks());
beforeEach(() => {
  m.listQueued.mockResolvedValue([]);
});

describe('sendDetailingReport — refusals', () => {
  it("SIGNATURES_MISSING: throws the server's own words, with the code", async () => {
    const error = 'Sign on the voucher first: Customer car · Out, Replacement · In';
    m.submitOrQueue.mockResolvedValue({ status: 'conflict', code: SIGNATURES_MISSING_CODE, message: error });
    const thrown = await sendDetailingReport(args).catch((e: unknown) => e);
    expect(thrown).toBeInstanceOf(MobileApiError);
    expect(thrown).toMatchObject({ message: error, status: 409, code: SIGNATURES_MISSING_CODE });
    expect(args.replace).not.toHaveBeenCalled();
  });

  it('any other conflict keeps the generic retry line', async () => {
    m.submitOrQueue.mockResolvedValue({ status: 'conflict' });
    await expect(sendDetailingReport(args)).rejects.toThrow('Detailing report submission conflict — please retry');
  });
});

describe('sendDetailingReport — a voucher sign still queued on this phone (I2)', () => {
  const sign = (over: Record<string, unknown> = {}) => ({ id: 's-1', kind: 'voucher-sign', url: '/api/mobile/voucher-forms/9/sign', ...over });

  it('queues the report behind the sign instead of sending it live (the server has not seen the sign yet)', async () => {
    m.listQueued.mockResolvedValue([sign()]);
    m.submitOrQueue.mockResolvedValue({ status: 'queued' });
    await sendDetailingReport(args);
    expect(m.submitOrQueue).toHaveBeenCalledWith(expect.objectContaining({ forceQueue: true }));
    expect(args.replace).toHaveBeenCalledWith('/m/assignments');
  });

  it('a set-aside sign, or nothing queued, does not hold the report: it is sent live', async () => {
    m.listQueued.mockResolvedValue([sign({ failed: true }), { id: 'x', kind: 'detailing-save' }]);
    m.submitOrQueue.mockResolvedValue({ status: 'sent', data: { id: 'r1' } });
    await sendDetailingReport(args);
    expect(m.submitOrQueue.mock.calls[0][0]).not.toHaveProperty('forceQueue');
  });

  it('a queue that cannot be read sends live (the server check still runs)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    m.listQueued.mockRejectedValue(new Error('no IndexedDB'));
    m.submitOrQueue.mockResolvedValue({ status: 'sent', data: { id: 'r1' } });
    await sendDetailingReport(args);
    expect(m.submitOrQueue.mock.calls[0][0]).not.toHaveProperty('forceQueue');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
