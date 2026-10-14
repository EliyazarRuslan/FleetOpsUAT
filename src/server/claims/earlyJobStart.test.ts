import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  hasEarlyJobSchema: vi.fn(),
  readEarlyJob: vi.fn(),
  insertLateIfScheduled: vi.fn(),
  logEarlyJobHistory: vi.fn(),
  pushJobUpdated: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ getPool: async () => ({}) }));
vi.mock('@/server/events', () => ({ pushJobUpdated: m.pushJobUpdated }));
vi.mock('./earlyJobStore', () => ({
  hasEarlyJobSchema: m.hasEarlyJobSchema, readEarlyJob: m.readEarlyJob, insertLateIfScheduled: m.insertLateIfScheduled,
}));
vi.mock('./earlyJobHistory', () => ({ logEarlyJobHistory: m.logEarlyJobHistory }));

import { markLateOnStart } from './earlyJobStart';

const STARTED = '2026-10-14T00:05:00.000Z';
const row = (pair: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => ({
  jobId: 'job-1', jobRef: 'DTL1', vehicleNumber: 'GBF7285T', company: null, jobTime: '08:45',
  jobDate: '2026-10-14', timeSlot: '0930', status: 'IN_PROGRESS',
  pairsRaw: JSON.stringify([{ seq: 1, workshop: 'GBS', scope: 'S', ccr: 'Ravi Kumar', ccrEmail: 'ravi@x.com', startedAt: STARTED, ...pair }]),
  earlyJob: true, source: 'AUTO', latest: null, ...over,
});
const caller = { id: 'mu-1', email: 'ravi@x.com', fullName: 'Ravi Kumar' };

beforeEach(() => {
  vi.clearAllMocks();
  m.hasEarlyJobSchema.mockResolvedValue(true);
  m.insertLateIfScheduled.mockResolvedValue(true);
});

describe('markLateOnStart', () => {
  it('holds the $25 when the early visit started with no Depart', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    await markLateOnStart('job-1', caller);
    expect(m.insertLateIfScheduled).toHaveBeenCalledWith({}, expect.objectContaining({
      decision: 'LATE', visitSeq: 1, mobileUserId: 'mu-1', note: 'Started without Depart', eventAt: new Date(STARTED),
    }));
    expect(m.logEarlyJobHistory).toHaveBeenCalledWith(expect.objectContaining({ log: 'LATE', detail: 'Started without Depart' }));
    expect(m.pushJobUpdated).toHaveBeenCalledWith({ id: 'job-1' });
  });

  it('also settles a job whose latest row is the office TAGGED row', async () => {
    m.readEarlyJob.mockResolvedValue(row({}, {
      latest: { decision: 'TAGGED', mobileUserId: null, note: null, decidedBy: null, decidedAt: null, eventAt: null },
    }));
    await markLateOnStart('job-1', caller);
    expect(m.insertLateIfScheduled).toHaveBeenCalledTimes(1);
  });

  it('does nothing after a Depart, on untagged jobs, once settled, or for another CCR', async () => {
    for (const r of [
      row({ departedAt: '2026-10-14T00:01:00.000Z' }),
      row({}, { earlyJob: null }),
      row({}, { latest: { decision: 'ON_TIME', mobileUserId: 'mu-1', note: null, decidedBy: null, decidedAt: null, eventAt: null } }),
      row({ ccr: 'Other', ccrEmail: 'other@x.com' }),
    ]) {
      m.readEarlyJob.mockResolvedValue(r);
      await markLateOnStart('job-1', caller);
    }
    expect(m.insertLateIfScheduled).not.toHaveBeenCalled();
  });

  it('a concurrent second Start inserts nothing and logs no second history line', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    m.insertLateIfScheduled.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await markLateOnStart('job-1', caller);
    await markLateOnStart('job-1', caller);
    expect(m.insertLateIfScheduled).toHaveBeenCalledTimes(2);
    expect(m.logEarlyJobHistory).toHaveBeenCalledTimes(1);
    expect(m.pushJobUpdated).toHaveBeenCalledTimes(1);
  });

  it('never throws (Start must not fail over the $25)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    m.readEarlyJob.mockRejectedValue(new Error('db down'));
    await expect(markLateOnStart('job-1', caller)).resolves.toBeUndefined();
    vi.mocked(console.error).mockRestore();
  });
});
