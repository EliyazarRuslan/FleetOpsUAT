import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  hasEarlyJobSchema: vi.fn(),
  readEarlyJob: vi.fn(),
  writePairs: vi.fn(),
  insertEarlyJobLog: vi.fn(),
  lockCcrDay: vi.fn(),
  capConflict: vi.fn(),
  logEarlyJobHistory: vi.fn(),
  pushJobUpdated: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
}));

vi.mock('@/lib/db', () => {
  class Transaction { begin = async () => {}; commit = m.commit; rollback = m.rollback; }
  class Request {}
  return { getPool: async () => ({}), sql: { Transaction, Request, NVarChar: () => 'NVarChar' } };
});
vi.mock('@/server/events', () => ({ pushJobUpdated: m.pushJobUpdated }));
vi.mock('./earlyJobStore', () => ({
  hasEarlyJobSchema: m.hasEarlyJobSchema, readEarlyJob: m.readEarlyJob,
  writePairs: m.writePairs, insertEarlyJobLog: m.insertEarlyJobLog,
}));
vi.mock('./earlyJobCap', async (orig) => ({
  ...(await orig<typeof import('./earlyJobCap')>()),
  lockCcrDay: m.lockCcrDay,
  capConflict: m.capConflict,
}));
vi.mock('./earlyJobHistory', () => ({ logEarlyJobHistory: m.logEarlyJobHistory }));

import { departVisit } from './earlyJobDepart';

const sg = (hhmm: string, day = '2026-10-14') => new Date(`${day}T${hhmm}:00+08:00`);
const PAIR = { seq: 1, workshop: 'GBS', scope: 'Servicing', ccr: 'Ahmad Rizal', ccrEmail: 'ahmad@x.com' };
const row = (over: Record<string, unknown> = {}, pair: Record<string, unknown> = {}) => ({
  jobId: 'job-1', jobRef: 'DTL0000412', vehicleNumber: 'GBF7285T', company: null, jobTime: '08:45',
  jobDate: '2026-10-14', timeSlot: '0930', status: 'IN_PROGRESS',
  pairsRaw: JSON.stringify([{ ...PAIR, ...pair }]),
  earlyJob: true, source: 'AUTO', latest: { decision: 'TAGGED', mobileUserId: null, note: null, decidedBy: null, decidedAt: null, eventAt: null },
  ...over,
});
const caller = { id: 'mu-1', email: 'ahmad@x.com', fullName: 'Ahmad Rizal' };
const depart = (now: Date, tappedAt: string | null = null) => departVisit({ jobId: 'job-1', caller, tappedAt, now });

beforeEach(() => {
  vi.clearAllMocks();
  m.hasEarlyJobSchema.mockResolvedValue(true);
  m.capConflict.mockResolvedValue(null);
  m.commit.mockResolvedValue(undefined);
  m.rollback.mockResolvedValue(undefined);
});

describe('departVisit', () => {
  it('stamps the visit and moves SCHEDULED to ON_TIME before 08:30', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    const r = await depart(sg('08:12'));
    expect(r).toEqual({ departedAt: sg('08:12').toISOString(), state: 'ON_TIME', outcome: 'ON_TIME', capReached: false });
    expect(m.writePairs.mock.calls[0][2][0]).toMatchObject({ seq: 1, departedAt: sg('08:12').toISOString(), departedBy: 'Ahmad Rizal' });
    expect(m.writePairs.mock.calls[0][2][0].departReportedAt).toBeUndefined();
    expect(m.lockCcrDay).toHaveBeenCalledWith(expect.anything(), 'mu-1', '2026-10-14');
    expect(m.insertEarlyJobLog).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      decision: 'ON_TIME', visitSeq: 1, mobileUserId: 'mu-1', eventAt: sg('08:12'), note: null,
    }));
    expect(m.pushJobUpdated).toHaveBeenCalledWith({ id: 'job-1' });
  });

  it('holds the $25 (LATE) from 08:30', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    expect((await depart(sg('08:41'))).outcome).toBe('LATE');
    expect(m.lockCcrDay).not.toHaveBeenCalled();
  });

  it('holds a second on-time Early Job the same day (cap, R4)', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    m.capConflict.mockResolvedValue('already has the early $25 on SBA1234X for 2026-10-14');
    const r = await depart(sg('08:05'));
    expect(r).toMatchObject({ state: 'LATE', outcome: 'LATE', capReached: true });
    expect(m.insertEarlyJobLog.mock.calls[0][1].note).toBe('Cap reached — already has the early $25 on SBA1234X for 2026-10-14');
  });

  it('settles a queued offline Depart on server time and keeps the phone time for Traffic (R2)', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    const r = await depart(sg('09:02'), sg('08:20').toISOString());
    expect(r).toMatchObject({ departedAt: sg('09:02').toISOString(), state: 'LATE', outcome: 'LATE', capReached: false });
    expect(m.writePairs.mock.calls[0][2][0]).toMatchObject({
      departedAt: sg('09:02').toISOString(), departReportedAt: sg('08:20').toISOString(),
    });
    expect(m.insertEarlyJobLog.mock.calls[0][1]).toMatchObject({
      decision: 'LATE', note: 'Departed offline — phone says 08:20', eventAt: sg('09:02'),
    });
    expect(m.logEarlyJobHistory).toHaveBeenCalledWith(expect.objectContaining({
      log: 'LATE', detail: 'Departed offline — phone says 08:20',
    }));
  });

  it('never trusts a phone time that claims an earlier on-time Depart', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    const r = await depart(sg('08:40'), sg('08:10').toISOString());
    expect(r.outcome).toBe('LATE');
    expect(m.lockCcrDay).not.toHaveBeenCalled();
  });

  it('stamps an untagged job with no money effect', async () => {
    m.readEarlyJob.mockResolvedValue(row({ earlyJob: null, latest: null }));
    expect(await depart(sg('08:12'))).toMatchObject({ state: 'UNTAGGED', outcome: 'NO_EFFECT' });
    expect(m.writePairs).toHaveBeenCalled();
    expect(m.insertEarlyJobLog).not.toHaveBeenCalled();
  });

  it('has no money effect on a later visit of a tagged job', async () => {
    const pairsRaw = JSON.stringify([
      { seq: 1, workshop: 'GBS', scope: 'A', ccr: 'Other', ccrEmail: 'other@x.com' },
      { ...PAIR, seq: 2 },
    ]);
    m.readEarlyJob.mockResolvedValue(row({ pairsRaw }));
    expect(await depart(sg('08:12'))).toMatchObject({ state: 'SCHEDULED', outcome: 'NO_EFFECT' });
    expect(m.insertEarlyJobLog).not.toHaveBeenCalled();
  });

  it('returns the first Depart on a replay without writing again', async () => {
    m.readEarlyJob.mockResolvedValue(row({}, { departedAt: sg('08:12').toISOString() }));
    expect(await depart(sg('08:40'))).toMatchObject({ departedAt: sg('08:12').toISOString(), outcome: 'NO_EFFECT' });
    expect(m.writePairs).not.toHaveBeenCalled();
    expect(m.pushJobUpdated).not.toHaveBeenCalled();
  });

  it('409s after Start, before 07:00, or without an open visit - and rolls back', async () => {
    m.readEarlyJob.mockResolvedValue(row({}, { startedAt: sg('08:00').toISOString() }));
    await expect(depart(sg('08:05'))).rejects.toMatchObject({ status: 409, message: 'This visit has already started — Depart comes before Start' });
    m.readEarlyJob.mockResolvedValue(row());
    await expect(depart(sg('06:50'))).rejects.toMatchObject({ status: 409, message: 'Depart opens at 07:00 on the job day (2026-10-14)' });
    m.readEarlyJob.mockResolvedValue(row({}, { ccrEmail: 'other@x.com', ccr: 'Other' }));
    await expect(depart(sg('08:05'))).rejects.toMatchObject({ status: 409, message: 'You have no open visit on this job' });
    expect(m.rollback).toHaveBeenCalledTimes(3);
  });
});
