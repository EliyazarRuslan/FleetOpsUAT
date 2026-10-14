import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  hasEarlyJobSchema: vi.fn(),
  readEarlyJob: vi.fn(),
  setEarlyJobTag: vi.fn(),
  insertEarlyJobLog: vi.fn(),
  filedEarlyJob25: vi.fn(),
}));

vi.mock('./earlyJobStore', () => ({
  hasEarlyJobSchema: m.hasEarlyJobSchema,
  readEarlyJob: m.readEarlyJob,
  setEarlyJobTag: m.setEarlyJobTag,
  insertEarlyJobLog: m.insertEarlyJobLog,
}));
vi.mock('@/lib/db', () => ({ getPool: vi.fn() }));
vi.mock('@/server/events', () => ({ pushJobUpdated: vi.fn() }));
vi.mock('@/server/detailing/jobActions', () => ({ resolveActorName: vi.fn() }));
vi.mock('./earlyJobReport', () => ({ filedEarlyJob25: m.filedEarlyJob25 }));
vi.mock('./earlyJobHistory', () => ({ logEarlyJobHistory: vi.fn() }));

import { applyAutoTag } from './earlyJobTagging';

const row = (over: Record<string, unknown> = {}) => ({
  jobId: 'job-1', jobRef: 'DTL1', vehicleNumber: 'GBF7285T', company: null, jobTime: '08:45',
  jobDate: '2026-10-14', timeSlot: '0930', status: 'PENDING', pairsRaw: null,
  earlyJob: null, source: null, latest: null, ...over,
});
const exec = {} as never;
const actor = { email: 'cce@x.com', name: 'Mei Ling' };

beforeEach(() => {
  vi.clearAllMocks();
  m.hasEarlyJobSchema.mockResolvedValue(true);
  m.filedEarlyJob25.mockResolvedValue(false);
});

describe('applyAutoTag', () => {
  it('tags a job saved with Job Time up to 09:15 and logs TAGGED with no reason', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    expect(await applyAutoTag(exec, 'job-1', actor)).toEqual({ log: 'TAGGED', jobTime: '08:45' });
    expect(m.setEarlyJobTag).toHaveBeenCalledWith(exec, 'job-1', true, 'AUTO');
    expect(m.insertEarlyJobLog).toHaveBeenCalledWith(exec, expect.objectContaining({
      jobId: 'job-1', decision: 'TAGGED', note: null, mobileUserId: null, email: 'cce@x.com', name: 'Mei Ling',
    }));
  });

  it('untags when Job Time moves past 09:15', async () => {
    m.readEarlyJob.mockResolvedValue(row({ jobTime: '10:00', earlyJob: true, source: 'AUTO' }));
    expect(await applyAutoTag(exec, 'job-1', actor)).toEqual({ log: 'UNTAGGED', jobTime: '10:00' });
    expect(m.setEarlyJobTag).toHaveBeenCalledWith(exec, 'job-1', false, 'AUTO');
  });

  it('untags a cancelled job even after a visit started (R6)', async () => {
    const pairsRaw = JSON.stringify([{ workshop: 'GBS', scope: 'S', seq: 1, startedAt: '2026-10-14T00:10:00Z' }]);
    m.readEarlyJob.mockResolvedValue(row({ status: 'CANCELLED', earlyJob: true, source: 'AUTO', pairsRaw }));
    expect(await applyAutoTag(exec, 'job-1', actor)).toEqual({ log: 'UNTAGGED', jobTime: '08:45' });
  });

  it('leaves the job alone once a visit started', async () => {
    const pairsRaw = JSON.stringify([{ workshop: 'GBS', scope: 'S', seq: 1, startedAt: '2026-10-14T00:10:00Z' }]);
    m.readEarlyJob.mockResolvedValue(row({ jobTime: '10:00', earlyJob: true, pairsRaw }));
    expect(await applyAutoTag(exec, 'job-1', actor)).toBeNull();
    expect(m.setEarlyJobTag).not.toHaveBeenCalled();
  });

  it('re-tags a reopened job that the cancel untagged (AUTO) while Job Time is still in range', async () => {
    m.readEarlyJob.mockResolvedValue(row({ status: 'PENDING', earlyJob: false, source: 'AUTO', jobTime: '08:45' }));
    expect(await applyAutoTag(exec, 'job-1', actor)).toEqual({ log: 'TAGGED', jobTime: '08:45' });
  });

  it('keeps a Traffic untag untagged after a reopen', async () => {
    m.readEarlyJob.mockResolvedValue(row({ status: 'PENDING', earlyJob: false, source: 'TRAFFIC' }));
    expect(await applyAutoTag(exec, 'job-1', actor)).toBeNull();
    expect(m.setEarlyJobTag).not.toHaveBeenCalled();
  });

  it('leaves a settled job alone even when the planner cleared the visit stamps', async () => {
    for (const decision of ['ON_TIME', 'LATE', 'RESTORED']) {
      m.readEarlyJob.mockResolvedValue(row({
        jobTime: '10:00', earlyJob: true, source: 'AUTO',
        latest: { decision, mobileUserId: 'mu-1', note: null, decidedBy: null, decidedAt: null, eventAt: null },
      }));
      expect(await applyAutoTag(exec, 'job-1', actor)).toBeNull();
    }
    expect(m.setEarlyJobTag).not.toHaveBeenCalled();
  });

  it('still untags a settled job once it is cancelled (R6)', async () => {
    m.readEarlyJob.mockResolvedValue(row({
      status: 'CANCELLED', earlyJob: true, source: 'AUTO',
      latest: { decision: 'ON_TIME', mobileUserId: 'mu-1', note: null, decidedBy: null, decidedAt: null, eventAt: null },
    }));
    expect(await applyAutoTag(exec, 'job-1', actor)).toMatchObject({ log: 'UNTAGGED' });
  });

  it('is a no-op before the migration ran', async () => {
    m.hasEarlyJobSchema.mockResolvedValue(false);
    expect(await applyAutoTag(exec, 'job-1', actor)).toBeNull();
    expect(m.readEarlyJob).not.toHaveBeenCalled();
  });

  describe('a job cancelled or failed after its early visit was filed with the 25', () => {
    const LATEST = { decision: 'ON_TIME', mobileUserId: 'mu-1', note: null, decidedBy: null, decidedAt: null, eventAt: null };
    const paying = (over: Record<string, unknown> = {}) => row({
      status: 'CANCELLED', earlyJob: true, source: 'AUTO',
      latest: LATEST, ...over,
    });

    it('keeps the tag and state, amends nothing, and says Traffic decides', async () => {
      m.readEarlyJob.mockResolvedValue(paying());
      m.filedEarlyJob25.mockResolvedValue(true);
      expect(await applyAutoTag(exec, 'job-1', actor)).toEqual({ log: 'KEPT', jobTime: '08:45', status: 'CANCELLED' });
      expect(m.setEarlyJobTag).not.toHaveBeenCalled();
      expect(m.insertEarlyJobLog).not.toHaveBeenCalled();
    });

    it('also holds for RESTORED and a FAILED job', async () => {
      m.readEarlyJob.mockResolvedValue(paying({ status: 'FAILED', latest: { ...LATEST, decision: 'RESTORED' } }));
      m.filedEarlyJob25.mockResolvedValue(true);
      expect(await applyAutoTag(exec, 'job-1', actor)).toMatchObject({ log: 'KEPT', status: 'FAILED' });
    });

    it('auto-untags when nothing carrying 25 was filed', async () => {
      m.readEarlyJob.mockResolvedValue(paying());
      expect(await applyAutoTag(exec, 'job-1', actor)).toEqual({ log: 'UNTAGGED', jobTime: '08:45' });
      expect(m.setEarlyJobTag).toHaveBeenCalledWith(exec, 'job-1', false, 'AUTO');
    });

    it('auto-untags a held (LATE) job without looking for a report', async () => {
      m.readEarlyJob.mockResolvedValue(paying({ latest: { ...LATEST, decision: 'LATE' } }));
      expect(await applyAutoTag(exec, 'job-1', actor)).toEqual({ log: 'UNTAGGED', jobTime: '08:45' });
      expect(m.filedEarlyJob25).not.toHaveBeenCalled();
    });
  });
});
