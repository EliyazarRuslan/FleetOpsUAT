import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ sql: { NVarChar: () => 'NVarChar', Date: 'Date' } }));

const r = vi.hoisted(() => ({ filedEarlyJob25: vi.fn() }));
vi.mock('./earlyJobReport', () => ({ filedEarlyJob25: r.filedEarlyJob25 }));

import { loadEarlyJobs, toEarlyJobItem } from './earlyJobList';
import type { EarlyJobRow } from './earlyJobStore';

const sgIso = (hhmm: string) => new Date(`2026-10-14T${hhmm}:00+08:00`).toISOString();

const row = (over: Partial<EarlyJobRow> = {}): EarlyJobRow => ({
  jobId: 'job-1', jobRef: 'DTL0000412', vehicleNumber: 'GBF7285T', company: 'Acme', jobTime: '08:45',
  jobDate: '2026-10-14', timeSlot: '0930', status: 'IN_PROGRESS',
  pairsRaw: JSON.stringify([{ seq: 1, workshop: 'GBS', scope: 'Servicing', ccr: 'Ahmad Rizal', ccrEmail: 'ahmad@x.com', departedAt: sgIso('08:18'), startedAt: sgIso('09:02') }]),
  earlyJob: true, source: 'AUTO',
  latest: { decision: 'ON_TIME', mobileUserId: 'mu-1', note: null, decidedBy: 'Ahmad Rizal', decidedAt: sgIso('08:18'), eventAt: sgIso('08:18') },
  ...over,
});

describe('toEarlyJobItem', () => {
  it('builds the Command Center row from the early visit', () => {
    expect(toEarlyJobItem(row())).toEqual({
      jobId: 'job-1', jobRef: 'DTL0000412', vehicleNumber: 'GBF7285T', company: 'Acme', jobTime: '08:45',
      jobDate: '2026-10-14', state: 'ON_TIME', source: 'AUTO', jobClosed: false, jobStatus: 'IN_PROGRESS', taggable: true, retagBlockedReason: null, visitSeq: 1,
      ccrName: 'Ahmad Rizal', ccrEmail: 'ahmad@x.com', mobileUserId: 'mu-1',
      departedAt: sgIso('08:18'), departReportedAt: null, startedAt: sgIso('09:02'), departLabel: '12 min before 08:30',
      decidedBy: 'Ahmad Rizal', decidedAt: sgIso('08:18'), note: null,
    });
  });

  it('carries the phone tap time of an offline Depart on a LATE row', () => {
    const pairs = JSON.stringify([{ seq: 1, workshop: 'GBS', scope: 'S', ccr: 'A', ccrEmail: 'a@x.com', departedAt: sgIso('08:41'), departReportedAt: sgIso('08:20') }]);
    const item = toEarlyJobItem(row({ pairsRaw: pairs, latest: { ...row().latest!, decision: 'LATE' } }));
    expect(item).toMatchObject({ state: 'LATE', departReportedAt: sgIso('08:20'), departLabel: '11 min late' });
  });

  it('explains why a job outside 06:00-09:15 cannot be re-tagged', () => {
    expect(toEarlyJobItem(row({ jobTime: '10:00' })).retagBlockedReason).toBeTruthy();
  });

  it('shows an unassigned tagged job as SCHEDULED with no CCR', () => {
    const item = toEarlyJobItem(row({ pairsRaw: JSON.stringify([{ seq: 1, workshop: 'GBS', scope: 'S' }]), latest: null }));
    expect(item).toMatchObject({ state: 'SCHEDULED', ccrName: null, departedAt: null, departLabel: null });
  });
});

function executor(rows: Record<string, unknown>[]) {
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

const raw = (id: string, jobTime: string) => ({
  job_id: id, detail_id: null, vehicle_number: id, company: null, job_time: jobTime, job_date: '2026-10-14',
  time_slot: '0930', status: null, workshop_scopes: null, early_job: 1, early_job_source: 'AUTO',
  decision: null, mobile_user_id: null, note: null, decided_by_name: null, decided_at: null, event_at: null,
});

describe('loadEarlyJobs', () => {
  it("lists the day's tagged jobs and Traffic-untagged ones, earliest Job Time first", async () => {
    const { exec, inputs, sql } = executor([raw('b', '09:00'), raw('a', '07:30')]);
    const items = await loadEarlyJobs(exec, { date: '2026-10-14' });
    expect(items.map((i) => i.jobId)).toEqual(['a', 'b']);
    expect(inputs.date).toBe('2026-10-14');
    expect(sql()).toContain("(j.early_job = 1 OR (j.early_job = 0 AND j.early_job_source = 'TRAFFIC'))");
    expect(sql()).toContain("j.status NOT IN ('CANCELLED', 'FAILED')");
  });

  it('breaks Job Time ties by job id', async () => {
    const { exec } = executor([raw('z', '08:00'), raw('b', '08:00'), raw('m', '07:00')]);
    expect((await loadEarlyJobs(exec, { date: '2026-10-14' })).map((i) => i.jobId)).toEqual(['m', 'b', 'z']);
  });

  it('returns one job whatever its tag (drawer toggle)', async () => {
    const { exec, inputs, sql } = executor([raw('job-1', '10:00')]);
    const [item] = await loadEarlyJobs(exec, { jobId: 'job-1' });
    expect(item).toMatchObject({ state: 'SCHEDULED', taggable: false });
    expect(inputs.job_id).toBe('job-1');
    expect(sql()).toContain('j.id = @job_id');
  });

  it('rejects a malformed date', async () => {
    const { exec } = executor([]);
    await expect(loadEarlyJobs(exec, { date: '14/10/2026' })).rejects.toThrow('Invalid Early Job date');
  });
});

describe('a cancelled or failed job whose early 25 is filed', () => {
  const closed = (id: string, status: string) => ({ ...raw(id, '08:00'), status, decision: 'ON_TIME', early_job: 1 });

  it('stays on the list with jobClosed, the rest of the closed jobs are dropped', async () => {
    r.filedEarlyJob25.mockImplementation(async (_e: unknown, row: { jobId: string }) => row.jobId === 'keep');
    const { exec, sql } = executor([closed('keep', 'CANCELLED'), closed('drop', 'FAILED'), raw('open', '09:00')]);
    const items = await loadEarlyJobs(exec, { date: '2026-10-14' });
    expect(items.map((i) => i.jobId)).toEqual(['keep', 'open']);
    expect(items[0]).toMatchObject({ jobClosed: true, jobStatus: 'CANCELLED', state: 'ON_TIME' });
    expect(items[1]).toMatchObject({ jobClosed: false });
    expect(sql()).toContain("lg.decision IN ('ON_TIME', 'RESTORED')");
    expect(sql()).toContain("'FAILED'");
  });

  it('flags a closed job fetched by id', async () => {
    const { exec } = executor([closed('x', 'FAILED')]);
    expect((await loadEarlyJobs(exec, { jobId: 'x' }))[0]).toMatchObject({ jobClosed: true, jobStatus: 'FAILED' });
  });

  it('does not flag a closed job that no longer pays (auto-untagged or never tagged)', async () => {
    const untagged = { ...raw('u', '08:00'), status: 'CANCELLED', decision: 'UNTAGGED', early_job: 0 };
    const { exec } = executor([untagged]);
    expect((await loadEarlyJobs(exec, { jobId: 'u' }))[0]).toMatchObject({ jobClosed: false, jobStatus: 'CANCELLED' });
  });
});
