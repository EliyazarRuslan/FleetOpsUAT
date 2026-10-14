import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ hasEarlyJobSchema: vi.fn(), readEarlyJob: vi.fn() }));

vi.mock('@/lib/db', () => ({ sql: { NVarChar: () => 'NVarChar', Int: 'Int', Bit: 'Bit' } }));
vi.mock('./earlyJobStore', () => ({ hasEarlyJobSchema: m.hasEarlyJobSchema, readEarlyJob: m.readEarlyJob }));

import { earlyJobPaysForReport, findEarlyReport } from './earlyJobReport';

const latest = (decision: string, mobileUserId: string | null = 'mu-1') =>
  ({ decision, mobileUserId, note: null, decidedBy: null, decidedAt: null, eventAt: null });
const AHMAD = { seq: 1, workshop: 'GBS', scope: 'S', ccr: 'Ahmad', ccrEmail: 'ahmad@x.com' };
const row = (over: Record<string, unknown> = {}, pairs: unknown[] = [AHMAD, { seq: 2, workshop: 'GBS', scope: 'Return', ccr: 'Siti', ccrEmail: 'siti@x.com' }]) => ({
  jobId: 'job-1', jobRef: 'DTL1', vehicleNumber: null, company: null, jobTime: '08:45', jobDate: '2026-10-14',
  timeSlot: '0930', status: 'IN_PROGRESS', pairsRaw: JSON.stringify(pairs),
  earlyJob: true, source: 'AUTO', latest: latest('ON_TIME'), ...over,
});

function executor(rows: Record<string, unknown>[] = []) {
  const inputs: Record<string, unknown> = {};
  let text = '';
  const exec = {
    request: () => ({
      input(name: string, _t: unknown, v: unknown) { inputs[name] = v; return this; },
      query: async (q: string) => { text = q; return { recordset: rows }; },
    }),
  };
  return { exec: exec as never, inputs, sql: () => text };
}

const who = { visitSeq: 1 as number | null, mobileUserId: 'mu-1', email: 'ahmad@x.com' };

beforeEach(() => {
  vi.clearAllMocks();
  m.hasEarlyJobSchema.mockResolvedValue(true);
});

describe('earlyJobPaysForReport', () => {
  it('pays ON_TIME and RESTORED on the early visit for the early pair CCR (e-mail, any case)', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    expect(await earlyJobPaysForReport(executor().exec, 'job-1', who)).toBe(true);
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('RESTORED') }));
    expect(await earlyJobPaysForReport(executor().exec, 'job-1', { ...who, email: ' AHMAD@x.com ' })).toBe(true);
  });

  it('reads the state under the job lock (serialises with a Traffic decision)', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    await earlyJobPaysForReport(executor().exec, 'job-1', who);
    expect(m.readEarlyJob).toHaveBeenCalledWith(expect.anything(), 'job-1', { lock: true });
  });

  it('follows the CCR who departed: reassigned after ON_TIME, the new holder is stripped and the departed CCR keeps it', async () => {
    const reassigned = [{ ...AHMAD, ccr: 'Siti', ccrEmail: 'siti@x.com' }];
    m.readEarlyJob.mockResolvedValue(row({}, reassigned));
    expect(await earlyJobPaysForReport(executor().exec, 'job-1', { visitSeq: 1, mobileUserId: 'mu-2', email: 'siti@x.com' })).toBe(false);
    expect(await earlyJobPaysForReport(executor().exec, 'job-1', who)).toBe(true);
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('RESTORED') }, reassigned));
    expect(await earlyJobPaysForReport(executor().exec, 'job-1', { visitSeq: 1, mobileUserId: 'mu-2', email: 'siti@x.com' })).toBe(false);
    expect(await earlyJobPaysForReport(executor().exec, 'job-1', who)).toBe(true);
  });

  it('a legacy submit (no visitSeq) by a CCR who no longer holds the pair is stripped', async () => {
    m.readEarlyJob.mockResolvedValue(row({}, [{ ...AHMAD, ccr: 'Siti', ccrEmail: 'siti@x.com' }]));
    expect(await earlyJobPaysForReport(executor().exec, 'job-1', { ...who, visitSeq: null })).toBe(false);
  });

  it('strips when a paying log row names no CCR (cannot prove who departed)', async () => {
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('ON_TIME', null) }));
    expect(await earlyJobPaysForReport(executor().exec, 'job-1', who)).toBe(false);
  });

  it('does not pay SCHEDULED, LATE or a cancelled job', async () => {
    for (const over of [{ latest: null }, { latest: latest('LATE') }, { status: 'CANCELLED' }, { status: 'FAILED' }]) {
      m.readEarlyJob.mockResolvedValue(row(over));
      expect(await earlyJobPaysForReport(executor().exec, 'job-1', who)).toBe(false);
    }
  });

  it('two visits by the same CCR both ticking 25: only the early visit keeps it', async () => {
    m.readEarlyJob.mockResolvedValue(row({}, [AHMAD, { ...AHMAD, seq: 2, scope: 'Return' }]));
    expect(await earlyJobPaysForReport(executor().exec, 'job-1', { ...who, visitSeq: 1 })).toBe(true);
    expect(await earlyJobPaysForReport(executor().exec, 'job-1', { ...who, visitSeq: 2 })).toBe(false);
  });

  it('a forged visitSeq cannot move the $25 to another visit or CCR', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    expect(await earlyJobPaysForReport(executor().exec, 'job-1', { ...who, visitSeq: 2 })).toBe(false);
    expect(await earlyJobPaysForReport(executor().exec, 'job-1', { visitSeq: 2, mobileUserId: 'mu-2', email: 'siti@x.com' })).toBe(false);
    expect(await earlyJobPaysForReport(executor().exec, 'job-1', { visitSeq: 1, mobileUserId: 'mu-2', email: 'siti@x.com' })).toBe(false);
  });

  it('a legacy submit (no visitSeq) with two pairs by the caller is stripped', async () => {
    m.readEarlyJob.mockResolvedValue(row({}, [AHMAD, { ...AHMAD, seq: 2, scope: 'Return' }]));
    expect(await earlyJobPaysForReport(executor().exec, 'job-1', { ...who, visitSeq: null })).toBe(false);
  });

  it('strips the $25 on the early visit when the caller already has a 25 filed for a different visit', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    const taken = executor([{ id: 'r9' }]);
    expect(await earlyJobPaysForReport(taken.exec, 'job-1', { ...who, visitSeq: 1 })).toBe(false);
    expect(taken.inputs).toMatchObject({ job_id: 'job-1', mu: 'mu-1', seq: 1 });
    expect(taken.sql()).toMatch(/dr\.visit_seq <> @seq/);
    expect(await earlyJobPaysForReport(executor([]).exec, 'job-1', { ...who, visitSeq: 1 })).toBe(true);
  });

  it('a legacy submit with one pair pays only if no other filed report of the caller carries 25', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    const free = executor([]);
    expect(await earlyJobPaysForReport(free.exec, 'job-1', { ...who, visitSeq: null })).toBe(true);
    expect(free.inputs).toMatchObject({ job_id: 'job-1', mu: 'mu-1' });
    expect(free.sql()).toMatch(/failed_at IS NULL/);
    expect(free.sql()).toMatch(/%,25,%/);
    expect(await earlyJobPaysForReport(executor([{ id: 'r1' }]).exec, 'job-1', { ...who, visitSeq: null })).toBe(false);
  });

  it('is false before the migration ran', async () => {
    m.hasEarlyJobSchema.mockResolvedValue(false);
    expect(await earlyJobPaysForReport(executor().exec, 'job-1', who)).toBe(false);
  });
});

describe('findEarlyReport', () => {
  const early = { seq: 1, ccrEmail: 'Ahmad@x.com', mobileUserId: 'mu-1', ownPairs: 1, startedAt: null, completedAt: null };
  const hit = { id: 'rep-1', number_of_detail: 2, major_job_claim: '25', mobile_user_id: 'mu-1', email: 'ahmad@x.com', full_name: 'Ahmad' };

  it("only looks at the early CCR's report: joined to mobile_users by e-mail, early seq first, NULL seq only for a single-pair CCR", async () => {
    const { exec, inputs, sql } = executor([hit]);
    const found = await findEarlyReport(exec, 'job-1', early);
    expect(found).toMatchObject({ reportId: 'rep-1', numberOfDetail: 2, tier: '25', mobileUserId: 'mu-1' });
    expect(inputs).toMatchObject({ job_id: 'job-1', seq: 1, mu: 'mu-1', email: 'ahmad@x.com', single: 1 });
    const q = sql();
    expect(q).toMatch(/INNER JOIN mobile_users mu/);
    expect(q).toMatch(/dr\.mobile_user_id = @mu/);
    expect(q).toMatch(/LOWER\(mu\.email\) = @email/);
    expect(q).toMatch(/dr\.visit_seq = @seq/);
    expect(q).toMatch(/@single = 1 AND dr\.visit_seq IS NULL/);
    expect(q).toMatch(/failed_at IS NULL/);
    expect(q).toMatch(/ORDER BY CASE WHEN dr\.visit_seq = @seq THEN 0 ELSE 1 END, dr\.submitted_at DESC/);
  });

  it('refuses legacy NULL-seq reports when the CCR holds several pairs', async () => {
    const { exec, inputs } = executor([]);
    expect(await findEarlyReport(exec, 'job-1', { ...early, ownPairs: 2 })).toBeNull();
    expect(inputs.single).toBe(0);
  });

  it('falls back to the e-mail only when the departed CCR id is unknown', async () => {
    const { exec, inputs } = executor([hit]);
    await findEarlyReport(exec, 'job-1', { ...early, mobileUserId: null });
    expect(inputs.mu).toBeNull();
    expect(inputs.email).toBe('ahmad@x.com');
  });

  it('returns null without querying when the early pair has no CCR', async () => {
    const { exec, sql } = executor([hit]);
    expect(await findEarlyReport(exec, 'job-1', { ...early, ccrEmail: null, mobileUserId: null, ownPairs: 0 })).toBeNull();
    expect(sql()).toBe('');
  });
});
