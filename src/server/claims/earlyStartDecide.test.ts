import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  loadEarlyStarts: vi.fn(),
  runAmendment: vi.fn(),
  auditAmendment: vi.fn(),
  insertDecision: vi.fn(),
  recordJobAction: vi.fn(),
  queries: [] as string[],
  applockRc: 0,
  commit: vi.fn(),
  rollback: vi.fn(),
}));

vi.mock('@/lib/db', () => {
  class Transaction {
    begin = async () => {};
    commit = m.commit;
    rollback = m.rollback;
  }
  class Request {
    input() { return this; }
    async query(q: string) { m.queries.push(q); return { recordset: [{ rc: m.applockRc }] }; }
  }
  return {
    getPool: async () => ({}),
    sql: { Transaction, Request, NVarChar: () => 'NVarChar' },
  };
});
vi.mock('./earlyStartList', () => ({ loadEarlyStarts: m.loadEarlyStarts }));
vi.mock('./earlyStartStore', () => ({ ensureEarlyStartTable: async () => {}, insertDecision: m.insertDecision }));
vi.mock('@/server/detailing/amendReport', () => ({ runAmendment: m.runAmendment, auditAmendment: m.auditAmendment }));
vi.mock('@/server/detailing/jobActions', () => ({ recordJobAction: m.recordJobAction }));

import { decideEarlyStart, EarlyStartError } from './earlyStartDecide';
import type { EarlyStartItem } from './earlyStartList';

const item = (over: Partial<EarlyStartItem> = {}): EarlyStartItem => ({
  key: 'job-1:1:mu-1', jobId: 'job-1', jobRef: 'DTL1', vehicleNumber: 'GBF7285T', company: null,
  workshop: null, scope: null, visitSeq: 1, mobileUserId: 'mu-1', ccrName: 'Ahmad', ccrEmail: 'ahmad@x.com',
  startedAt: '2026-10-12T23:52:00.000Z', completedAt: null, minutesEarly: 38, state: 'PENDING',
  requestedByCcr: false, reportId: 'rep-1', numberOfDetail: 2, reportTier: null,
  decidedBy: null, decidedAt: null, note: null, ...over,
});

const actor = { userId: 7, email: 'lee@x.com', fullName: 'Lee K' };
const input = (over: Record<string, unknown> = {}) => ({
  jobId: 'job-1', visitSeq: 1, mobileUserId: 'mu-1', decision: 'AUTHORIZED' as const, note: null, actor, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.queries.length = 0;
  m.applockRc = 0;
  m.runAmendment.mockResolvedValue({ newId: 'rep-2', target: { id: 'rep-1' } });
  m.recordJobAction.mockResolvedValue(undefined);
  m.insertDecision.mockResolvedValue(undefined);
  m.commit.mockResolvedValue(undefined);
  m.rollback.mockResolvedValue(undefined);
});

/** First call (job lookup) → the visit; second (cap check by day) → that day's list. */
function lists(visit: EarlyStartItem, sameDay: EarlyStartItem[] = [visit]) {
  m.loadEarlyStarts.mockImplementation(async (_e: unknown, f: { jobId?: string }) => (f.jobId ? [visit] : sameDay));
}

describe('decideEarlyStart', () => {
  it('authorizes: amends the report with +$25, logs the decision on the new report, commits', async () => {
    lists(item());
    const res = await decideEarlyStart(input());
    expect(m.runAmendment).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      reportId: 'rep-1',
      actor: expect.objectContaining({ kind: 'WEB', userId: 7 }),
      patch: { numberOfDetail: 2, majorJobClaim: '25' },
      changeReason: expect.stringMatching(/Early start 07:52 \(before 08:30\) — \$25 authorized by Lee K/),
    }));
    expect(m.insertDecision).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ decision: 'AUTHORIZED', reportId: 'rep-2' }));
    expect(m.commit).toHaveBeenCalled();
    expect(m.auditAmendment).toHaveBeenCalled();
    expect(m.recordJobAction).toHaveBeenCalledWith(expect.objectContaining({ action: 'CLAIM_EARLY_START_AUTHORIZED' }));
    expect(res).toMatchObject({ changed: true, item: { state: 'AUTHORIZED', reportId: 'rep-2' } });
  });

  it('caps one early-start $25 per CCR per day', async () => {
    const other = item({ key: 'job-9:1:mu-1', jobId: 'job-9', state: 'AUTHORIZED', vehicleNumber: 'SBA1A' });
    lists(item(), [item(), other]);
    await expect(decideEarlyStart(input())).rejects.toThrow(/already has the early-start \$25.*SBA1A/);
    expect(m.runAmendment).not.toHaveBeenCalled();
    expect(m.rollback).toHaveBeenCalled();
  });

  it('serialises decisions per CCR-day with an app lock', async () => {
    lists(item());
    await decideEarlyStart(input());
    expect(m.queries.some((q) => q.includes('sp_getapplock'))).toBe(true);
  });

  it('refuses your own visit', async () => {
    lists(item({ ccrEmail: 'LEE@x.com' }));
    await expect(decideEarlyStart(input())).rejects.toMatchObject({ status: 403 });
  });

  it('409s a visit that is not an early start', async () => {
    m.loadEarlyStarts.mockResolvedValue([]);
    const err = await decideEarlyStart(input()).catch((e) => e);
    expect(err).toBeInstanceOf(EarlyStartError);
    expect(err.status).toBe(409);
  });

  it('declining a PENDING visit records the reason without touching money', async () => {
    lists(item());
    await decideEarlyStart(input({ decision: 'DECLINED', note: 'Pressed Start at home' }));
    expect(m.runAmendment).not.toHaveBeenCalled();
    expect(m.insertDecision).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ decision: 'DECLINED', note: 'Pressed Start at home', reportId: 'rep-1' }));
  });

  it('withdrawing an AUTHORIZED $25 amends it back out (claim amendment / Finance delta)', async () => {
    lists(item({ state: 'AUTHORIZED', reportTier: '25' }));
    await decideEarlyStart(input({ decision: 'DECLINED', note: 'Wrong CCR' }));
    expect(m.runAmendment).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      patch: { numberOfDetail: 2, majorJobClaim: null },
      changeReason: expect.stringContaining('withdrawn by Lee K: Wrong CCR'),
    }));
  });

  it('is a no-op when the visit already has that decision', async () => {
    lists(item({ state: 'AUTHORIZED', reportTier: '25' }));
    const res = await decideEarlyStart(input());
    expect(res.changed).toBe(false);
    expect(m.runAmendment).not.toHaveBeenCalled();
    expect(m.recordJobAction).not.toHaveBeenCalled();
  });
});
