import { afterEach, describe, expect, it, vi } from 'vitest';
import { HeldError, RejectedError, TransientError } from '@/lib/maximo/errors';
import type { JobSnapshot } from '@/lib/maximo/types';
import { createMockGateway, mockResolveAsset } from './gateway.mock';
import type { MaximoPorts } from './gateway';
import type { LinkRow } from './store';
import { syncJob, type SyncDeps } from './syncJob';

const SITES = ['GBE'] as const;

function job(overrides: Partial<JobSnapshot> = {}): JobSnapshot {
  return {
    workshopJobId: 'job-1',
    plate: 'SGX1234A',
    workshopName: 'Acme Workshop',
    vendorName: 'Acme Vendor',
    repairType: 'REPAIR',
    jobStatus: 'IN_PROGRESS',
    mileageIn: 12000,
    existingWoNumber: null,
    approved: [
      { id: 1, ref: 'Q-1', kind: 'ORIGINAL', subtotal: '1000.00', tax: '90.00', total: '1090.00', approvedAt: null },
    ],
    sig: 'sig-1',
    subtotal: '1000.00',
    total: '1090.00',
    ...overrides,
  };
}

function row(overrides: Partial<LinkRow> = {}): LinkRow {
  return {
    workshopJobId: 'job-1', syncStatus: 'PENDING', holdCode: null, lastError: null, attempts: 1,
    desiredSig: 'sig-1', pushedSig: null, wonum: null, siteid: null, assetnum: null, origin: null,
    mxStatus: null, alertedAt: null, ...overrides,
  };
}

function setup(opts: { job?: JobSnapshot | null; mode?: 'mock' | 'live'; resolveAsset?: MaximoPorts['resolveAsset'] } = {}) {
  const mock = createMockGateway();
  const spies = {
    find: vi.spyOn(mock, 'findWorkOrder'),
    create: vi.spyOn(mock, 'createWorkOrder'),
    update: vi.spyOn(mock, 'updateWorkOrder'),
    read: vi.spyOn(mock, 'readStatuses'),
  };
  const gateway = opts.mode === 'live' ? Object.assign(mock, { mode: 'live' as const }) : mock;
  const resolveAsset = vi.fn(opts.resolveAsset ?? mockResolveAsset(SITES));
  const store = {
    saveLink: vi.fn().mockResolvedValue(undefined),
    markSynced: vi.fn().mockResolvedValue(undefined),
    markHeld: vi.fn().mockResolvedValue({ firstAlert: true }),
    markRetry: vi.fn().mockResolvedValue(undefined),
    markFailed: vi.fn().mockResolvedValue({ firstAlert: true }),
  };
  const loaded = opts.job === undefined ? job() : opts.job;
  const deps: SyncDeps = {
    ports: { gateway, resolveAsset },
    siteIds: SITES,
    backfillQuotations: true,
    loadJob: vi.fn().mockResolvedValue(loaded),
    store,
  };
  return { mock, spies, resolveAsset, store, deps };
}

const noGatewayCall = (s: ReturnType<typeof setup>) => {
  for (const spy of Object.values(s.spies)) expect(spy).not.toHaveBeenCalled();
};

afterEach(() => vi.restoreAllMocks());

describe('syncJob', () => {
  it('creates the work order, saves the link, stores the signature it pushed', async () => {
    const s = setup();
    const out = await syncJob(row(), s.deps);
    expect(out).toMatchObject({ kind: 'SYNCED', action: 'CREATE' });
    expect(s.store.saveLink).toHaveBeenCalledWith('job-1', expect.objectContaining({
      origin: 'MOCK', backfillQuotations: true, assetnum: 'MOCK-ASSET-SGX1234A', siteid: 'GBE',
    }));
    expect(s.store.markSynced).toHaveBeenCalledWith('job-1', {
      sig: 'sig-1', subtotal: '1000.00', total: '1090.00', action: 'CREATE', wonum: (out as { wonum: string }).wonum,
    });
    const order = (f: { mock: { invocationCallOrder: number[] } }) => f.mock.invocationCallOrder[0];
    expect(order(s.spies.find)).toBeLessThan(order(s.spies.create));
    expect(order(s.spies.create)).toBeLessThan(order(s.store.saveLink));
    expect(order(s.store.saveLink)).toBeLessThan(order(s.store.markSynced));
  });

  it('adopts instead of creating twice', async () => {
    const s = setup();
    s.store.saveLink.mockRejectedValueOnce(new Error('db down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const first = await syncJob(row(), s.deps);
    expect(first.kind).toBe('RETRY');
    const createdWonum = (await s.spies.create.mock.results[0].value).wonum as string;

    const second = await syncJob(row({ attempts: 2 }), s.deps);
    expect(second).toEqual({ kind: 'SYNCED', action: 'ADOPT', wonum: createdWonum });
    expect(s.spies.create).toHaveBeenCalledTimes(1);
    expect(s.mock.workOrders().size).toBe(1);
    expect(s.store.saveLink).toHaveBeenLastCalledWith('job-1', expect.objectContaining({ origin: 'MOCK', wonum: createdWonum }));
    const order = (f: { mock: { invocationCallOrder: number[] } }) => f.mock.invocationCallOrder.at(-1)!;
    expect(order(s.spies.find)).toBeLessThan(order(s.store.saveLink));
    expect(order(s.store.saveLink)).toBeLessThan(order(s.spies.update));
    expect(order(s.spies.update)).toBeLessThan(order(s.store.markSynced));
  });

  it('marks an adopted link ADOPTED in live mode and never creates', async () => {
    const s = setup({ mode: 'live' });
    const existing = await s.mock.createWorkOrder({ externalRefId: 'job-1', siteid: 'GBE' } as never);
    s.spies.create.mockClear();
    const out = await syncJob(row(), s.deps);
    expect(out).toEqual({ kind: 'SYNCED', action: 'ADOPT', wonum: existing.wonum });
    expect(s.spies.create).not.toHaveBeenCalled();
    expect(s.store.saveLink).toHaveBeenCalledWith('job-1', expect.objectContaining({ origin: 'ADOPTED' }));
  });

  it('marks a created link CREATED in live mode', async () => {
    const s = setup({ mode: 'live' });
    const out = await syncJob(row(), s.deps);
    expect(out).toMatchObject({ kind: 'SYNCED', action: 'CREATE' });
    expect(s.store.saveLink).toHaveBeenCalledWith('job-1', expect.objectContaining({ origin: 'CREATED' }));
  });

  it('updates the same work order when the signature changed', async () => {
    const s = setup();
    const out = await syncJob(row({ wonum: 'MOCK-0000ABCD', siteid: 'GBE', assetnum: 'A-1', origin: 'MOCK' }), s.deps);
    expect(out).toEqual({ kind: 'SYNCED', action: 'UPDATE', wonum: 'MOCK-0000ABCD' });
    expect(s.spies.update).toHaveBeenCalledWith({ wonum: 'MOCK-0000ABCD', siteid: 'GBE' }, expect.objectContaining({ assetnum: 'A-1' }));
    expect(s.resolveAsset).not.toHaveBeenCalled();
    expect(s.spies.find).not.toHaveBeenCalled();
    expect(s.store.saveLink).not.toHaveBeenCalled();
  });

  it('updates a real link in live mode', async () => {
    const s = setup({ mode: 'live' });
    const out = await syncJob(row({ wonum: 'WO-9', siteid: 'GBE', assetnum: 'A-1', origin: 'CREATED' }), s.deps);
    expect(out).toEqual({ kind: 'SYNCED', action: 'UPDATE', wonum: 'WO-9' });
    expect(s.spies.update).toHaveBeenCalledWith({ wonum: 'WO-9', siteid: 'GBE' }, expect.objectContaining({ assetnum: 'A-1' }));
  });

  it('a job that already has a work order is updated whatever its status', async () => {
    const s = setup({ job: job({ jobStatus: 'CANCELLED' }) });
    const out = await syncJob(row({ wonum: 'MOCK-0000ABCD', siteid: 'GBE', assetnum: 'A-1', origin: 'MOCK' }), s.deps);
    expect(out).toMatchObject({ kind: 'SYNCED', action: 'UPDATE' });
  });

  it('a completed job with no work order is still created', async () => {
    const s = setup({ job: job({ jobStatus: 'COMPLETED' }) });
    expect(await syncJob(row(), s.deps)).toMatchObject({ kind: 'SYNCED', action: 'CREATE' });
  });

  it('fails an incomplete link without calling Maximo', async () => {
    const s = setup();
    const out = await syncJob(row({ wonum: 'MOCK-0000ABCD', origin: 'MOCK', siteid: null, assetnum: null }), s.deps);
    expect(out).toMatchObject({ kind: 'FAILED', firstAlert: true });
    expect(s.store.markFailed).toHaveBeenCalledWith('job-1', 'Link is incomplete: work order number without site or asset', 'sig-1');
    noGatewayCall(s);
  });

  describe('holds', () => {
    it('missing job', async () => {
      const s = setup({ job: null });
      const out = await syncJob(row(), s.deps);
      expect(out).toMatchObject({ kind: 'HELD', code: 'JOB_MISSING', firstAlert: true });
      expect(s.store.markHeld).toHaveBeenCalledWith('job-1', 'JOB_MISSING', expect.any(String));
      noGatewayCall(s);
      expect(s.resolveAsset).not.toHaveBeenCalled();
    });

    it('no approved quotation', async () => {
      const s = setup({ job: job({ approved: [], sig: null, subtotal: null, total: null }) });
      const out = await syncJob(row(), s.deps);
      expect(out).toMatchObject({ kind: 'HELD', code: 'NO_APPROVED_QUOTATION' });
      noGatewayCall(s);
      expect(s.resolveAsset).not.toHaveBeenCalled();
    });

    it('a null signature with approved rows is treated as no approved quotation', async () => {
      const s = setup({ job: job({ sig: null }) });
      const out = await syncJob(row(), s.deps);
      expect(out).toMatchObject({ kind: 'HELD', code: 'NO_APPROVED_QUOTATION' });
      noGatewayCall(s);
    });

    it('existing work order number', async () => {
      const s = setup({ job: job({ existingWoNumber: 'WO-123' }) });
      const out = await syncJob(row(), s.deps);
      expect(out).toMatchObject({ kind: 'HELD', code: 'EXISTING_WO_NUMBER' });
      noGatewayCall(s);
      expect(s.resolveAsset).not.toHaveBeenCalled();
    });

    it('ambiguous asset', async () => {
      const s = setup({ resolveAsset: async () => { throw new HeldError('ASSET_AMBIGUOUS'); } });
      const out = await syncJob(row(), s.deps);
      expect(out).toMatchObject({ kind: 'HELD', code: 'ASSET_AMBIGUOUS' });
      noGatewayCall(s);
    });

    it('a cancelled job with no work order yet: no asset lookup, no gateway call', async () => {
      const s = setup({ job: job({ jobStatus: 'CANCELLED' }) });
      const out = await syncJob(row(), s.deps);
      expect(out).toMatchObject({ kind: 'HELD', code: 'JOB_CANCELLED' });
      expect(s.store.markHeld).toHaveBeenCalledWith('job-1', 'JOB_CANCELLED', expect.any(String));
      noGatewayCall(s);
      expect(s.resolveAsset).not.toHaveBeenCalled();
    });

    it.each([
      ['subtotal', { subtotal: null }],
      ['total', { total: null }],
    ])('approved rows with a null %s are treated as no approved quotation', async (_n, over) => {
      const s = setup({ job: job(over) });
      const out = await syncJob(row(), s.deps);
      expect(out).toMatchObject({ kind: 'HELD', code: 'NO_APPROVED_QUOTATION' });
      noGatewayCall(s);
      expect(s.store.markSynced).not.toHaveBeenCalled();
    });

    it('null plate', async () => {
      const s = setup({ job: job({ plate: null }) });
      const out = await syncJob(row(), s.deps);
      expect(out).toMatchObject({ kind: 'HELD', code: 'PLATE_MISSING' });
      noGatewayCall(s);
      expect(s.resolveAsset).not.toHaveBeenCalled();
    });
  });

  describe('mock mode', () => {
    it.each([
      ['origin CREATED', row({ origin: 'CREATED', wonum: 'WO-1', siteid: 'GBE', assetnum: 'A' })],
      ['origin ADOPTED', row({ origin: 'ADOPTED', wonum: 'WO-1', siteid: 'GBE', assetnum: 'A' })],
      ['origin MOCK but a real-looking number', row({ origin: 'MOCK', wonum: 'WO-1', siteid: 'GBE', assetnum: 'A' })],
      ['a MOCK- number without origin MOCK', row({ origin: null, wonum: 'MOCK-1A2B3C4D', siteid: 'GBE', assetnum: 'A' })],
    ])('never touches a real link (%s)', async (_n, link) => {
      const s = setup();
      const out = await syncJob(link, s.deps);
      expect(out).toMatchObject({ kind: 'HELD', code: 'LIVE_LINK' });
      expect(s.store.markHeld).toHaveBeenCalledWith('job-1', 'LIVE_LINK', expect.any(String));
      noGatewayCall(s);
      expect(s.store.markSynced).not.toHaveBeenCalled();
    });
  });

  describe('live mode', () => {
    it.each([
      ['origin MOCK', row({ origin: 'MOCK', wonum: 'WO-1', siteid: 'GBE', assetnum: 'A' })],
      ['MOCK- wonum', row({ origin: 'ADOPTED', wonum: 'MOCK-1A2B3C4D', siteid: 'GBE', assetnum: 'A' })],
      ['origin MOCK with no number', row({ origin: 'MOCK' })],
    ])('holds a mock link (%s)', async (_n, link) => {
      const s = setup({ mode: 'live' });
      const out = await syncJob(link, s.deps);
      expect(out).toMatchObject({ kind: 'HELD', code: 'MOCK_LINK' });
      noGatewayCall(s);
    });
  });

  describe('errors', () => {
    it('a temporary failure retries with the attempt count', async () => {
      const s = setup();
      s.mock.failNext('create', new TransientError('timeout'));
      const out = await syncJob(row({ attempts: 4 }), s.deps);
      expect(out).toEqual({ kind: 'RETRY', message: 'timeout' });
      expect(s.store.markRetry).toHaveBeenCalledWith('job-1', 4, 'timeout');
    });

    it('gives up after 12 tries', async () => {
      const s = setup();
      s.mock.failNext('create', new TransientError('timeout'));
      const out = await syncJob(row({ attempts: 12 }), s.deps);
      expect(out.kind).toBe('FAILED');
      expect(s.store.markFailed.mock.calls[0][1]).toMatch(/^Gave up after 12 tries/);
      expect(s.store.markFailed.mock.calls[0][2]).toBe('sig-1');
      expect(s.store.markRetry).not.toHaveBeenCalled();
    });

    it('a rejection fails at once', async () => {
      const s = setup();
      s.mock.failNext('create', new RejectedError('bad request'));
      const out = await syncJob(row({ attempts: 1 }), s.deps);
      expect(out).toEqual({ kind: 'FAILED', message: 'bad request', firstAlert: true });
      expect(s.store.markFailed).toHaveBeenCalledWith('job-1', 'bad request', 'sig-1');
    });

    it('passes the signature the attempt was claimed with, not the one it loaded', async () => {
      const s = setup();
      s.mock.failNext('create', new RejectedError('bad request'));
      await syncJob(row({ desiredSig: null }), s.deps);
      expect(s.store.markFailed).toHaveBeenCalledWith('job-1', 'bad request', null);
    });

    it('a rejecting loadJob retries like any other error', async () => {
      const s = setup();
      s.deps.loadJob = vi.fn().mockRejectedValue(new Error('db down'));
      const out = await syncJob(row({ attempts: 2 }), s.deps);
      expect(out).toEqual({ kind: 'RETRY', message: 'db down' });
    });

    it('a non-Error throwable is stringified', async () => {
      const s = setup();
      s.deps.loadJob = vi.fn().mockRejectedValue('boom');
      const out = await syncJob(row(), s.deps);
      expect(out).toEqual({ kind: 'RETRY', message: 'boom' });
    });

    it('never throws: a failing markRetry is logged and returns RETRY', async () => {
      const s = setup();
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      s.mock.failNext('create', new TransientError('timeout'));
      s.store.markRetry.mockRejectedValue(new Error('db gone'));
      const out = await syncJob(row(), s.deps);
      expect(out.kind).toBe('RETRY');
      expect(log).toHaveBeenCalledWith(expect.stringContaining('[maximo]'), expect.anything());
    });
  });
});

