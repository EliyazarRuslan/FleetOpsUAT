import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ hasEarlyJobSchema: vi.fn(), readEarlyJob: vi.fn(), readEarlyJobs: vi.fn() }));

vi.mock('@/lib/db', () => ({ sql: { NVarChar: () => 'NVarChar', Int: 'Int' } }));
vi.mock('./earlyJobStore', () => ({
  hasEarlyJobSchema: m.hasEarlyJobSchema, readEarlyJob: m.readEarlyJob, readEarlyJobs: m.readEarlyJobs,
}));

import { attachEarlyJobs, earlyJobViewFor, loadEarlyJobView } from './earlyJobView';
import type { EarlyJobRow } from './earlyJobStore';

const PAIRS = [
  { seq: 1, workshop: 'GBS', scope: 'Servicing', ccr: 'Ahmad', ccrEmail: 'ahmad@x.com', departedAt: '2026-10-14T00:12:00.000Z' },
  { seq: 2, workshop: 'GBS', scope: 'Return', ccr: 'Ravi', ccrEmail: 'ravi@x.com' },
];
const row = (over: Partial<EarlyJobRow> = {}): EarlyJobRow => ({
  jobId: 'job-1', jobRef: 'DTL1', vehicleNumber: 'GBF7285T', company: null, jobTime: '08:45',
  jobDate: '2026-10-14', timeSlot: '0930', status: 'IN_PROGRESS', pairsRaw: JSON.stringify(PAIRS),
  earlyJob: true, source: 'AUTO', latest: null, ...over,
});
const AHMAD = { email: 'ahmad@x.com', name: 'Ahmad' };

beforeEach(() => {
  vi.clearAllMocks();
  m.hasEarlyJobSchema.mockResolvedValue(true);
});

describe('earlyJobViewFor', () => {
  it("gives the early visit's CCR the job's state and their Depart", () => {
    expect(earlyJobViewFor(row(), AHMAD)).toEqual({
      state: 'SCHEDULED', departedAt: '2026-10-14T00:12:00.000Z', cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false,
    });
  });

  it('shows a later visit as UNTAGGED (Depart allowed, no $25)', () => {
    expect(earlyJobViewFor(row(), { email: 'ravi@x.com', name: 'Ravi' })).toMatchObject({ state: 'UNTAGGED', departedAt: null });
  });

  it('flags a cap hold', () => {
    const latest = { decision: 'LATE' as const, mobileUserId: 'mu-1', note: 'Cap reached — already has the early $25 on SBA1234X for 2026-10-14', decidedBy: null, decidedAt: null, eventAt: null };
    expect(earlyJobViewFor(row({ latest }), AHMAD)).toMatchObject({ state: 'LATE', capReached: true });
  });

  it('is null for a caller with no visit, and on the recovery lane', () => {
    expect(earlyJobViewFor(row(), { email: 'nobody@x.com', name: 'Nobody' })).toBeNull();
    expect(earlyJobViewFor(row({ timeSlot: 'BREAKDOWN' }), AHMAD)).toBeNull();
  });
});

describe('loadEarlyJobView / attachEarlyJobs', () => {
  it('loads one job', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    expect((await loadEarlyJobView({} as never, 'job-1', AHMAD))?.state).toBe('SCHEDULED');
  });

  it('adds earlyJob to detailing cards in one read', async () => {
    m.readEarlyJobs.mockResolvedValue([row()]);
    const cards = [{ type: 'DETAILING', id: 'job-1' }, { type: 'DETAILING', id: 'job-2' }];
    const out = await attachEarlyJobs({} as never, cards, AHMAD);
    expect(m.readEarlyJobs).toHaveBeenCalledWith({}, ['job-1', 'job-2']);
    expect(out[0]).toMatchObject({ id: 'job-1', earlyJob: { state: 'SCHEDULED' } });
    expect(out[1]).toEqual({ type: 'DETAILING', id: 'job-2' });
    expect(cards[0]).not.toHaveProperty('earlyJob');
  });

  it('leaves everything untouched before the migration ran', async () => {
    m.hasEarlyJobSchema.mockResolvedValue(false);
    expect(await loadEarlyJobView({} as never, 'job-1', AHMAD)).toBeNull();
    expect(await attachEarlyJobs({} as never, [{ type: 'DETAILING', id: 'job-1' }], AHMAD)).toEqual([{ type: 'DETAILING', id: 'job-1' }]);
  });
});
