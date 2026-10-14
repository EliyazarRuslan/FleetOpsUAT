import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ hasEarlyJobSchema: vi.fn(), readEarlyJob: vi.fn() }));

vi.mock('@/lib/db', () => ({ sql: { NVarChar: () => 'NVarChar', Int: 'Int' } }));
vi.mock('./earlyJobStore', () => ({ hasEarlyJobSchema: m.hasEarlyJobSchema, readEarlyJob: m.readEarlyJob }));

import { earlyJobPaysForReport } from './earlyJobReport';

const latest = (decision: string, mobileUserId = 'mu-1') =>
  ({ decision, mobileUserId, note: null, decidedBy: null, decidedAt: null, eventAt: null });
const row = (over: Record<string, unknown> = {}) => ({
  jobId: 'job-1', jobRef: 'DTL1', vehicleNumber: null, company: null, jobTime: '08:45', jobDate: '2026-10-14',
  timeSlot: '0930', status: 'IN_PROGRESS',
  pairsRaw: JSON.stringify([{ seq: 1, workshop: 'GBS', scope: 'S' }, { seq: 2, workshop: 'GBS', scope: 'Return' }]),
  earlyJob: true, source: 'AUTO', latest: latest('ON_TIME'), ...over,
});
const exec = {} as never;
const who = { visitSeq: 1, mobileUserId: 'mu-1' };

beforeEach(() => {
  vi.clearAllMocks();
  m.hasEarlyJobSchema.mockResolvedValue(true);
});

describe('earlyJobPaysForReport', () => {
  it('pays ON_TIME and RESTORED on the early visit of the CCR who departed', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    expect(await earlyJobPaysForReport(exec, 'job-1', who)).toBe(true);
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('RESTORED') }));
    expect(await earlyJobPaysForReport(exec, 'job-1', { visitSeq: null, mobileUserId: 'mu-1' })).toBe(true);
  });

  it('does not pay SCHEDULED, LATE, another visit, another CCR, or a cancelled job', async () => {
    const cases: [Record<string, unknown>, typeof who][] = [
      [{ latest: null }, who],
      [{ latest: latest('LATE') }, who],
      [{}, { visitSeq: 2, mobileUserId: 'mu-1' }],
      [{}, { visitSeq: 1, mobileUserId: 'mu-2' }],
      [{ status: 'CANCELLED' }, who],
    ];
    for (const [over, w] of cases) {
      m.readEarlyJob.mockResolvedValue(row(over));
      expect(await earlyJobPaysForReport(exec, 'job-1', w)).toBe(false);
    }
  });

  it('is false before the migration ran', async () => {
    m.hasEarlyJobSchema.mockResolvedValue(false);
    expect(await earlyJobPaysForReport(exec, 'job-1', who)).toBe(false);
  });
});
