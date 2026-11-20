import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LinkRow } from './store';
import type { SyncOutcome } from './syncJob';

const m = vi.hoisted(() => ({
  mode: vi.fn(),
  getPool: vi.fn(),
  getReadPool: vi.fn(),
  hasSchema: vi.fn(),
  findStaleJobs: vi.fn(),
  markDesired: vi.fn(),
  claimNext: vi.fn(),
  syncJob: vi.fn(),
  writeState: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ getPool: m.getPool, getReadPool: m.getReadPool, sql: {} }));
vi.mock('./config', () => ({
  maximoSyncMode: m.mode,
  maximoSyncStartAt: () => '2026-11-20',
  maximoPilotVendorIds: () => ['V1'],
  maximoSiteIds: () => ['GBE', 'GBX'],
  BACKFILL_QUOTATION_WO_NUM: true,
}));
vi.mock('./schema', () => ({ hasMaximoSyncSchema: m.hasSchema }));
vi.mock('./store', () => ({
  findStaleJobs: m.findStaleJobs, markDesired: m.markDesired, claimNext: m.claimNext,
  saveLink: vi.fn(), markSynced: vi.fn(), markHeld: vi.fn(), markRetry: vi.fn(), markFailed: vi.fn(),
}));
vi.mock('./syncJob', () => ({ syncJob: m.syncJob }));
vi.mock('./jobSnapshot', () => ({ loadJobSnapshot: vi.fn() }));
vi.mock('./gateway', () => ({ maximoPorts: (mode: string) => ({ mode }) }));
vi.mock('./syncState', () => ({
  SYNC_SOURCE: { sync: 'maximo-wo-sync', status: 'maximo-wo-status', reconcile: 'maximo-reconcile' },
  writeMaximoSyncState: m.writeState,
}));

import { LEASE_SECONDS, MAX_JOBS_PER_TICK, runMaximoSync, TICK_BUDGET_MS } from './runSync';

const row = (id: string): LinkRow => ({ workshopJobId: id } as LinkRow);
const synced: SyncOutcome = { kind: 'SYNCED', action: 'CREATE', wonum: 'W1' };

beforeEach(() => {
  vi.resetAllMocks();
  m.mode.mockReturnValue('mock');
  m.getReadPool.mockResolvedValue({ request: () => ({}) });
  m.hasSchema.mockResolvedValue(true);
  m.findStaleJobs.mockResolvedValue([]);
  m.markDesired.mockResolvedValue(undefined);
  m.claimNext.mockResolvedValue(null);
  m.writeState.mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

describe('runMaximoSync', () => {
  it('off: returns before any pool or store call', async () => {
    m.mode.mockReturnValue('off');
    const r = await runMaximoSync();
    expect(r).toEqual({ skipped: 'off', marked: 0, synced: 0, held: 0, retried: 0, failed: 0 });
    for (const f of [m.getPool, m.getReadPool, m.hasSchema, m.findStaleJobs, m.markDesired, m.claimNext, m.syncJob, m.writeState]) {
      expect(f).not.toHaveBeenCalled();
    }
  });

  it('tables missing: no sweep, no claim, no state write', async () => {
    m.hasSchema.mockResolvedValue(false);
    const r = await runMaximoSync();
    expect(r.skipped).toBe('no-schema');
    expect(m.findStaleJobs).not.toHaveBeenCalled();
    expect(m.claimNext).not.toHaveBeenCalled();
    expect(m.writeState).not.toHaveBeenCalled();
  });

  it('marks stale jobs then drains, counting by outcome', async () => {
    m.findStaleJobs.mockResolvedValue([{ workshopJobId: 'a', sig: 's1' }, { workshopJobId: 'b', sig: null }]);
    m.claimNext.mockResolvedValueOnce(row('a')).mockResolvedValueOnce(row('b')).mockResolvedValueOnce(row('c')).mockResolvedValue(null);
    m.syncJob
      .mockResolvedValueOnce(synced)
      .mockResolvedValueOnce({ kind: 'HELD', code: 'PLATE_MISSING', message: 'x', firstAlert: false })
      .mockResolvedValueOnce({ kind: 'RETRY', message: 'y' });
    const r = await runMaximoSync();
    expect(m.markDesired).toHaveBeenCalledTimes(2);
    expect(m.markDesired).toHaveBeenCalledWith('a', 's1');
    expect(m.findStaleJobs).toHaveBeenCalledWith({ startAt: '2026-11-20', pilotVendorIds: ['V1'], limit: 200 });
    expect(m.syncJob).toHaveBeenCalledTimes(3);
    expect(r).toEqual({ skipped: null, marked: 2, synced: 1, held: 1, retried: 1, failed: 0 });
    expect(m.writeState).toHaveBeenCalledWith('maximo-wo-sync', expect.objectContaining({ status: 'OK', count: 1 }));
    expect(m.writeState.mock.calls[0][1].message).toBe('marked 2 · synced 1 · held 1 · retried 1 · failed 0');
  });

  it('claims with a 600-second lease', async () => {
    await runMaximoSync();
    expect(LEASE_SECONDS).toBe(600);
    expect(m.claimNext).toHaveBeenCalledWith(600);
  });

  it('a run that starts while one is still going returns busy at once and touches nothing', async () => {
    let release: (v: unknown[]) => void = () => {};
    m.findStaleJobs.mockReturnValueOnce(new Promise((r) => { release = r; }));
    const first = runMaximoSync();
    const second = await runMaximoSync();
    expect(second).toEqual({ skipped: 'busy', marked: 0, synced: 0, held: 0, retried: 0, failed: 0 });
    expect(m.hasSchema).toHaveBeenCalledTimes(1);
    expect(m.writeState).not.toHaveBeenCalled();
    release([]);
    expect((await first).skipped).toBeNull();
    expect(m.findStaleJobs).toHaveBeenCalledTimes(1);
    expect(m.writeState).toHaveBeenCalledTimes(1);
    expect((await runMaximoSync()).skipped).toBeNull();
    expect(m.findStaleJobs).toHaveBeenCalledTimes(2);
  });

  it('off is answered before busy', async () => {
    let release: (v: unknown[]) => void = () => {};
    m.findStaleJobs.mockReturnValueOnce(new Promise((r) => { release = r; }));
    const first = runMaximoSync();
    m.mode.mockReturnValue('off');
    expect((await runMaximoSync()).skipped).toBe('off');
    release([]);
    await first;
  });

  it('the in-flight flag clears after a run that failed or found no tables', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.findStaleJobs.mockRejectedValueOnce(new Error('boom'));
    expect((await runMaximoSync()).skipped).toBeNull();
    m.hasSchema.mockResolvedValueOnce(false);
    expect((await runMaximoSync()).skipped).toBe('no-schema');
    m.hasSchema.mockRejectedValueOnce(new Error('probe down'));
    expect((await runMaximoSync()).skipped).toBeNull();
    expect((await runMaximoSync()).skipped).toBeNull();
    err.mockRestore();
  });

  it('passes the full site id list to syncJob', async () => {
    m.claimNext.mockResolvedValueOnce(row('a')).mockResolvedValue(null);
    m.syncJob.mockResolvedValue(synced);
    await runMaximoSync();
    expect(m.syncJob.mock.calls[0][1]).toEqual(expect.objectContaining({
      siteIds: ['GBE', 'GBX'], backfillQuotations: true, ports: { mode: 'mock' },
    }));
  });

  it('stops at the job cap', async () => {
    m.claimNext.mockResolvedValue(row('a'));
    m.syncJob.mockResolvedValue(synced);
    await runMaximoSync();
    expect(m.syncJob).toHaveBeenCalledTimes(MAX_JOBS_PER_TICK);
    expect(MAX_JOBS_PER_TICK).toBe(20);
  });

  it('stops when the time budget is spent', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-20T10:00:00Z'));
    m.claimNext.mockResolvedValue(row('a'));
    m.syncJob.mockImplementation(async () => {
      vi.setSystemTime(Date.now() + 30_000);
      return synced;
    });
    await runMaximoSync();
    expect(m.syncJob).toHaveBeenCalledTimes(2);
    expect(TICK_BUDGET_MS).toBe(45_000);
  });

  it('never throws: a failing sweep logs and writes ERROR', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.findStaleJobs.mockRejectedValue(new Error('boom'));
    const r = await runMaximoSync();
    expect(r).toEqual({ skipped: null, marked: 0, synced: 0, held: 0, retried: 0, failed: 0 });
    expect(err.mock.calls.some((c) => String(c[0]).includes('[maximo]'))).toBe(true);
    expect(m.writeState).toHaveBeenCalledWith('maximo-wo-sync', expect.objectContaining({ status: 'ERROR' }));
    err.mockRestore();
  });

  it('one bad markDesired does not stop the sweep', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.findStaleJobs.mockResolvedValue([{ workshopJobId: 'a', sig: null }, { workshopJobId: 'b', sig: null }]);
    m.markDesired.mockRejectedValueOnce(new Error('bad')).mockResolvedValueOnce(undefined);
    const r = await runMaximoSync();
    expect(m.markDesired).toHaveBeenCalledTimes(2);
    expect(r.marked).toBe(1);
    expect(err.mock.calls.some((c) => String(c[0]).includes('[maximo]'))).toBe(true);
    err.mockRestore();
  });

  it('claimNext rejecting ends the drain with ERROR state', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.claimNext.mockResolvedValueOnce(row('a')).mockRejectedValueOnce(new Error('db'));
    m.syncJob.mockResolvedValue(synced);
    const r = await runMaximoSync();
    expect(r.synced).toBe(1);
    expect(m.writeState).toHaveBeenCalledWith('maximo-wo-sync', expect.objectContaining({ status: 'ERROR' }));
    err.mockRestore();
  });

  it('alerts only on a first alert; a rejecting alert is logged', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.claimNext.mockResolvedValueOnce(row('a')).mockResolvedValueOnce(row('b')).mockResolvedValueOnce(row('c')).mockResolvedValue(null);
    m.syncJob
      .mockResolvedValueOnce({ kind: 'HELD', code: 'PLATE_MISSING', message: 'x', firstAlert: true })
      .mockResolvedValueOnce({ kind: 'HELD', code: 'PLATE_MISSING', message: 'x', firstAlert: false })
      .mockResolvedValueOnce({ kind: 'FAILED', message: 'z', firstAlert: true });
    const alert = vi.fn().mockRejectedValueOnce(new Error('mail')).mockResolvedValue(undefined);
    const r = await runMaximoSync({ alert });
    expect(alert).toHaveBeenCalledTimes(2);
    expect(alert.mock.calls[0][0]).toEqual(row('a'));
    expect(r).toEqual(expect.objectContaining({ held: 2, failed: 1 }));
    expect(err.mock.calls.some((c) => String(c[0]).includes('[maximo]'))).toBe(true);
    err.mockRestore();
  });
});
