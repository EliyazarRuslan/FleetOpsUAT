import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/db', () => ({
  sql: { NVarChar: () => 'NVarChar', Date: 'Date' },
}));

import { loadEarlyStarts } from './earlyStartList';

// ISO UTC for a Singapore wall time on 13 Oct 2026.
const sg = (hhmm: string, day = 13) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(2026, 9, day, h - 8, m)).toISOString();
};

const pairs = (...ps: Record<string, unknown>[]) => JSON.stringify(ps);

const row = (over: Record<string, unknown> = {}) => ({
  report_id: 'rep-1', job_id: 'job-1', mobile_user_id: 'mu-1', visit_seq: 1,
  major_job_claim: null, number_of_detail: 1,
  detail_id: 'DTL0000412', vehicle_number: 'GBF7285T', company: 'Acme', time_slot: '0930',
  workshop_scopes: pairs({ workshop: 'MV Changi', scope: 'Servicing', seq: 1, ccrEmail: 'ccr@x.com', startedAt: sg('07:52'), completedAt: sg('09:40'), completed: true }),
  ccr_email: 'ccr@x.com', ccr_name: 'Ahmad Rizal',
  decision: null, note: null, decided_by_name: null, decided_at: null, requested_by_ccr: 0,
  ...over,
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

describe('loadEarlyStarts', () => {
  it('lists a pre-08:30 CCR visit as PENDING with minutes early', async () => {
    const { exec } = executor([row()]);
    const [item] = await loadEarlyStarts(exec, { date: '2026-10-13' });
    expect(item).toMatchObject({
      key: 'job-1:1:mu-1', state: 'PENDING', minutesEarly: 38, workshop: 'MV Changi',
      ccrName: 'Ahmad Rizal', reportId: 'rep-1', requestedByCcr: false,
    });
  });

  it('reads only effective, non-failed reports and binds the day', async () => {
    const { exec, inputs, sql } = executor([]);
    await loadEarlyStarts(exec, { date: '2026-10-13' });
    expect(inputs.date).toBe('2026-10-13');
    expect(sql()).toContain('superseded_at IS NULL');
    expect(sql()).toContain('failed_at IS NULL');
  });

  it('keeps only visits whose SGT Start falls on the requested day', async () => {
    const other = pairs({ seq: 1, ccrEmail: 'ccr@x.com', startedAt: sg('07:10', 12), completed: true });
    const { exec } = executor([row({ workshop_scopes: other })]);
    expect(await loadEarlyStarts(exec, { date: '2026-10-13' })).toEqual([]);
  });

  it('drops starts from 08:30, SRT recovery visits and rule-paid visits', async () => {
    const late = pairs({ seq: 1, startedAt: sg('08:31'), completed: true });
    const { exec } = executor([
      row({ report_id: 'a', workshop_scopes: late }),
      row({ report_id: 'b', detail_id: 'CRSR0000065', time_slot: 'BREAKDOWN' }),
      row({ report_id: 'c', major_job_claim: '40' }),
    ]);
    expect(await loadEarlyStarts(exec, { date: '2026-10-13' })).toEqual([]);
  });

  it('carries the latest decision and the CCR request flag, earliest Start first', async () => {
    const early = pairs({ seq: 1, startedAt: sg('06:40'), completed: true });
    const { exec } = executor([
      row({ report_id: 'r1', major_job_claim: '25', decision: 'AUTHORIZED', decided_by_name: 'Lee K', requested_by_ccr: 1 }),
      row({ report_id: 'r2', job_id: 'job-2', workshop_scopes: early, decision: 'DECLINED', note: 'Pressed at home' }),
    ]);
    const items = await loadEarlyStarts(exec, { date: '2026-10-13' });
    expect(items.map((i) => [i.jobId, i.state])).toEqual([['job-2', 'DECLINED'], ['job-1', 'AUTHORIZED']]);
    expect(items[1]).toMatchObject({ decidedBy: 'Lee K', requestedByCcr: true });
  });

  it('filters by job without a day check', async () => {
    const { exec, inputs } = executor([row()]);
    const items = await loadEarlyStarts(exec, { jobId: 'job-1' });
    expect(inputs.job_id).toBe('job-1');
    expect(items).toHaveLength(1);
  });
});
