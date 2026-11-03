import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  hasEarlyJobSchema: vi.fn(),
  readEarlyJob: vi.fn(),
  setEarlyJobTag: vi.fn(),
  insertEarlyJobLog: vi.fn(),
  mobileUserIdByEmail: vi.fn(),
  lockCcrDay: vi.fn(),
  capConflict: vi.fn(),
  findEarlyReport: vi.fn(),
  runAmendment: vi.fn(),
  auditAmendment: vi.fn(),
  resolveVisitEligibility: vi.fn(),
  logEarlyJobHistory: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
}));

vi.mock('@/lib/db', () => {
  class Transaction { begin = async () => {}; commit = m.commit; rollback = m.rollback; }
  class Request {}
  return { getPool: async () => ({}), sql: { Transaction, Request, NVarChar: () => 'NVarChar', Date: 'Date' } };
});
vi.mock('./earlyJobStore', () => ({
  hasEarlyJobSchema: m.hasEarlyJobSchema, readEarlyJob: m.readEarlyJob, setEarlyJobTag: m.setEarlyJobTag,
  insertEarlyJobLog: m.insertEarlyJobLog, mobileUserIdByEmail: m.mobileUserIdByEmail,
  earlyJobFrom: () => '', toEarlyJobRow: vi.fn(),
}));
vi.mock('./earlyJobCap', async (orig) => ({
  ...(await orig<typeof import('./earlyJobCap')>()), lockCcrDay: m.lockCcrDay, capConflict: m.capConflict,
}));
vi.mock('./earlyJobReport', () => ({ findEarlyReport: m.findEarlyReport }));
vi.mock('./visitEligibility', () => ({ resolveVisitEligibility: m.resolveVisitEligibility }));
vi.mock('@/server/detailing/amendReport', () => ({ runAmendment: m.runAmendment, auditAmendment: m.auditAmendment }));
vi.mock('./earlyJobHistory', () => ({ logEarlyJobHistory: m.logEarlyJobHistory }));

import { decideEarlyJob } from './earlyJobDecide';

const sgIso = (hhmm: string) => new Date(`2026-10-14T${hhmm}:00+08:00`).toISOString();
const latest = (decision: string, mobileUserId: string | null = 'mu-1') =>
  ({ decision, mobileUserId, note: null, decidedBy: null, decidedAt: null, eventAt: null });
const row = (over: Record<string, unknown> = {}, pair: Record<string, unknown> = {}) => ({
  jobId: 'job-1', jobRef: 'DTL1', vehicleNumber: 'GBF7285T', company: null, jobTime: '08:45',
  jobDate: '2026-10-14', timeSlot: '0930', status: 'IN_PROGRESS',
  pairsRaw: JSON.stringify([{ seq: 1, workshop: 'GBS', scope: 'S', ccr: 'Ahmad', ccrEmail: 'ahmad@x.com', ...pair }]),
  earlyJob: true, source: 'AUTO', latest: null, ...over,
});
const REPORT = { reportId: 'rep-1', numberOfDetail: 1, tier: null as string | null, mobileUserId: 'mu-1', ccrEmail: 'ahmad@x.com', ccrName: 'Ahmad' };
const actor = { userId: 7, email: 'lee@x.com', fullName: 'Lee K' };
const decide = (action: 'UNTAG' | 'RESTORE' | 'RETAG', note: string | null = null) =>
  decideEarlyJob({ jobId: 'job-1', action, note, actor });

beforeEach(() => {
  vi.clearAllMocks();
  m.hasEarlyJobSchema.mockResolvedValue(true);
  m.capConflict.mockResolvedValue(null);
  m.findEarlyReport.mockResolvedValue(null);
  m.mobileUserIdByEmail.mockResolvedValue('mu-1');
  m.resolveVisitEligibility.mockResolvedValue({ allowed: null });
  m.runAmendment.mockResolvedValue({ newId: 'rep-2', target: { id: 'rep-1' } });
  m.commit.mockResolvedValue(undefined);
  m.rollback.mockResolvedValue(undefined);
});

describe('decideEarlyJob', () => {
  it('untags a scheduled job without a reason and remembers it was Traffic', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    const r = await decide('UNTAG');
    expect(r).toMatchObject({ changed: true, item: { state: 'UNTAGGED', decidedBy: 'Lee K', source: 'TRAFFIC' } });
    expect(m.setEarlyJobTag).toHaveBeenCalledWith(expect.anything(), 'job-1', false, 'TRAFFIC');
    expect(m.insertEarlyJobLog).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ decision: 'UNTAGGED', note: null }));
    expect(m.runAmendment).not.toHaveBeenCalled();
    expect(m.logEarlyJobHistory).toHaveBeenCalledWith(expect.objectContaining({ log: 'UNTAGGED' }));
  });

  it('restores a late job and amends the filed report +$25', async () => {
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('LATE') }, { departedAt: sgIso('08:41') }));
    m.findEarlyReport.mockResolvedValue(REPORT);
    const r = await decide('RESTORE', 'Traffic jam on PIE');
    expect(r.item.state).toBe('RESTORED');
    expect(m.lockCcrDay).toHaveBeenCalledWith(expect.anything(), 'mu-1', '2026-10-14');
    expect(m.runAmendment).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      reportId: 'rep-1',
      actor: { kind: 'WEB', userId: 7, email: 'lee@x.com', fullName: 'Lee K' },
      patch: { numberOfDetail: 1, majorJobClaim: '25' },
      changeReason: 'Early Job $25 added by Lee K: Traffic jam on PIE',
    }));
    expect(m.setEarlyJobTag).not.toHaveBeenCalled();
    expect(m.insertEarlyJobLog).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ decision: 'RESTORED', reportId: 'rep-2' }));
    expect(m.auditAmendment).toHaveBeenCalled();
  });

  it('restore leaves a filed $40 claim alone (higher amount wins) but still logs RESTORED', async () => {
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('LATE') }, { departedAt: sgIso('08:41') }));
    m.findEarlyReport.mockResolvedValue({ ...REPORT, tier: '40' });
    m.resolveVisitEligibility.mockResolvedValue({ allowed: 'claim40' });
    await decide('RESTORE', 'Traffic jam on PIE');
    expect(m.runAmendment).not.toHaveBeenCalled();
    expect(m.insertEarlyJobLog).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ decision: 'RESTORED', reportId: 'rep-1' }));
  });

  it('looks for the report of the early pair CCR, not any report on the job', async () => {
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('LATE') }, { departedAt: sgIso('08:41') }));
    await decide('RESTORE', 'Traffic jam on PIE');
    expect(m.findEarlyReport).toHaveBeenCalledWith(expect.anything(), 'job-1', expect.objectContaining({ seq: 1, ccrEmail: 'ahmad@x.com', mobileUserId: 'mu-1', ownPairs: 1 }));
  });

  it('RESTORE after a reassignment looks for the departed CCR\'s report, not the new holder\'s', async () => {
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('LATE', 'mu-1') }, { ccr: 'Siti', ccrEmail: 'siti@x.com', departedAt: sgIso('08:41') }));
    m.mobileUserIdByEmail.mockResolvedValue('mu-2');
    await decide('RESTORE', 'Traffic jam on PIE');
    expect(m.findEarlyReport).toHaveBeenCalledWith(expect.anything(), 'job-1', expect.objectContaining({ mobileUserId: 'mu-1', ownPairs: 0 }));
    expect(m.lockCcrDay).toHaveBeenCalledWith(expect.anything(), 'mu-1', '2026-10-14');
  });

  it('untag hands back the tier the rule still owes ($25 -> $12)', async () => {
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('ON_TIME') }, { departedAt: sgIso('08:10') }));
    m.findEarlyReport.mockResolvedValue({ ...REPORT, tier: '25' });
    m.resolveVisitEligibility.mockResolvedValue({ allowed: 'claim12' });
    await decide('UNTAG', 'Departed from home, not the office');
    expect(m.runAmendment.mock.calls[0][1].patch).toEqual({ numberOfDetail: 1, majorJobClaim: '12' });
  });

  it("evaluates the rule for the early pair on ITS day (completedAt in SGT), not the CCR's latest visit", async () => {
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('ON_TIME') }, {
      departedAt: sgIso('08:10'), startedAt: sgIso('08:40'), completedAt: '2026-10-12T17:30:00Z',
    }));
    m.findEarlyReport.mockResolvedValue({ ...REPORT, tier: '25' });
    await decide('UNTAG', 'Departed from home, not the office');
    expect(m.resolveVisitEligibility).toHaveBeenCalledWith(
      expect.anything(), 'job-1', { email: 'ahmad@x.com', name: 'Ahmad' }, 'COMPLETED',
      { seq: 1, startedAt: sgIso('08:40'), dayIso: '2026-10-13', early: false },
    );
  });

  it('falls back to the job date when the early pair has not completed', async () => {
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('LATE') }, { departedAt: sgIso('08:41') }));
    m.findEarlyReport.mockResolvedValue(REPORT);
    await decide('RESTORE', 'Traffic jam on PIE');
    expect(m.resolveVisitEligibility).toHaveBeenCalledWith(
      expect.anything(), 'job-1', expect.anything(), 'COMPLETED', { seq: 1, startedAt: null, dayIso: '2026-10-14', early: true },
    );
  });

  it('asks the rule about the report CCR, falling back to the early pair when the report has no e-mail', async () => {
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('ON_TIME') }, { departedAt: sgIso('08:10') }));
    m.findEarlyReport.mockResolvedValue({ ...REPORT, tier: '25', ccrEmail: null, ccrName: null });
    await decide('UNTAG', 'Departed from home, not the office');
    expect(m.resolveVisitEligibility).toHaveBeenCalledWith(expect.anything(), 'job-1', { email: 'ahmad@x.com', name: 'Ahmad' }, 'COMPLETED', expect.anything());
  });

  it('rolls back when the amendment fails: no log row, tag unchanged', async () => {
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('LATE') }, { departedAt: sgIso('08:41') }));
    m.findEarlyReport.mockResolvedValue(REPORT);
    m.runAmendment.mockRejectedValue(new Error('Claim already approved and paid'));
    await expect(decide('RESTORE', 'Traffic jam on PIE')).rejects.toThrow('Claim already approved');
    expect(m.rollback).toHaveBeenCalledTimes(1);
    expect(m.commit).not.toHaveBeenCalled();
    expect(m.insertEarlyJobLog).not.toHaveBeenCalled();
    expect(m.setEarlyJobTag).not.toHaveBeenCalled();
    expect(m.logEarlyJobHistory).not.toHaveBeenCalled();
  });

  it('lets Traffic untag a cancelled job that was filed with the 25: the amendment removes it', async () => {
    m.readEarlyJob.mockResolvedValue(row({ status: 'CANCELLED', latest: latest('ON_TIME') }, { departedAt: sgIso('08:10') }));
    m.findEarlyReport.mockResolvedValue({ ...REPORT, tier: '25' });
    const r = await decide('UNTAG', 'Job cancelled, paying the $25 no longer');
    expect(r.item.state).toBe('UNTAGGED');
    expect(m.runAmendment.mock.calls[0][1].patch).toEqual({ numberOfDetail: 1, majorJobClaim: null });
  });

  it('blocks a re-tag on a cancelled job', async () => {
    m.readEarlyJob.mockResolvedValue(row({ status: 'CANCELLED', earlyJob: false, source: 'TRAFFIC', latest: latest('UNTAGGED', null) }));
    await expect(decide('RETAG')).rejects.toMatchObject({ status: 409, message: 'Job is cancelled or closed' });
    expect(m.setEarlyJobTag).not.toHaveBeenCalled();
  });

  it('untags an on-time job with a reason and amends the $25 out', async () => {
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('ON_TIME') }, { departedAt: sgIso('08:10') }));
    m.findEarlyReport.mockResolvedValue({ ...REPORT, tier: '25' });
    await decide('UNTAG', 'Departed from home, not the office');
    expect(m.runAmendment.mock.calls[0][1].patch).toEqual({ numberOfDetail: 1, majorJobClaim: null });
  });

  it('re-tags a job that already departed on time straight to ON_TIME (cap-checked)', async () => {
    m.readEarlyJob.mockResolvedValue(row({ earlyJob: false, source: 'TRAFFIC', latest: latest('UNTAGGED', null) }, { departedAt: sgIso('08:10') }));
    m.mobileUserIdByEmail.mockResolvedValue('mu-1');
    const r = await decide('RETAG');
    expect(r.item.state).toBe('ON_TIME');
    expect(m.setEarlyJobTag).toHaveBeenCalledWith(expect.anything(), 'job-1', true, 'TRAFFIC');
    expect(m.capConflict).toHaveBeenCalledWith(expect.anything(), { mobileUserId: 'mu-1', day: '2026-10-14', jobId: 'job-1' });
  });

  it('refuses without a reason, on your own visit, over the cap, or after 09:15 — and rolls back', async () => {
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('LATE') }));
    await expect(decide('RESTORE')).rejects.toMatchObject({ status: 400, message: 'A reason is required' });
    await expect(decideEarlyJob({ jobId: 'job-1', action: 'UNTAG', note: null, actor: { ...actor, email: 'AHMAD@x.com' } }))
      .rejects.toMatchObject({ status: 403 });
    m.capConflict.mockResolvedValue('already has the early $25 on SBA1234X for 2026-10-14');
    await expect(decide('RESTORE', 'ok then')).rejects.toMatchObject({
      status: 409, message: 'Ahmad already has the early $25 on SBA1234X for 2026-10-14. Untag that one first.',
    });
    m.readEarlyJob.mockResolvedValue(row({ earlyJob: false, source: 'TRAFFIC', jobTime: '10:00' }));
    await expect(decide('RETAG')).rejects.toMatchObject({ status: 409 });
    expect(m.rollback).toHaveBeenCalledTimes(4);
    expect(m.runAmendment).not.toHaveBeenCalled();
  });
});
