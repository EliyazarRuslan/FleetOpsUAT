import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ payingJobForCcrDay: vi.fn(), rc: 0, queries: [] as string[], inputs: [] as unknown[] }));

vi.mock('@/lib/db', () => ({ sql: { NVarChar: () => 'NVarChar' } }));
vi.mock('./earlyJobStore', () => ({ payingJobForCcrDay: m.payingJobForCcrDay }));

import { capConflict, EarlyJobError, lockCcrDay } from './earlyJobCap';

const exec = {
  request: () => ({
    input(_n: string, _t: unknown, v: unknown) { m.inputs.push(v); return this; },
    async query(q: string) { m.queries.push(q); return { recordset: [{ rc: m.rc }] }; },
  }),
} as never;

beforeEach(() => { vi.clearAllMocks(); m.rc = 0; m.queries.length = 0; m.inputs.length = 0; });

describe('lockCcrDay (R4)', () => {
  it('takes a transaction applock per CCR per day', async () => {
    await lockCcrDay(exec, 'mu-1', '2026-10-14');
    expect(m.queries[0]).toContain('sp_getapplock');
    expect(m.inputs).toContain('early-job:mu-1:2026-10-14');
  });

  it('409s when the lock times out', async () => {
    m.rc = -1;
    await expect(lockCcrDay(exec, 'mu-1', '2026-10-14')).rejects.toMatchObject({ status: 409 });
  });

  it.each([-2, -3])('409s on applock code %i', async (rc) => {
    m.rc = rc;
    await expect(lockCcrDay(exec, 'mu-1', '2026-10-14')).rejects.toMatchObject({ status: 409 });
  });

  it('500s when no transaction held the lock (-999)', async () => {
    m.rc = -999;
    await expect(lockCcrDay(exec, 'mu-1', '2026-10-14')).rejects.toMatchObject({
      status: 500, message: 'lock not taken — no transaction',
    });
  });
});

describe('capConflict', () => {
  it('names the other paying job', async () => {
    m.payingJobForCcrDay.mockResolvedValue({ jobId: 'job-9', vehicleNumber: 'SBA1234X' });
    expect(await capConflict(exec, { mobileUserId: 'mu-1', day: '2026-10-14', jobId: 'job-1' }))
      .toBe('already has the early $25 on SBA1234X for 2026-10-14');
  });

  it('is null when the CCR is free', async () => {
    m.payingJobForCcrDay.mockResolvedValue(null);
    expect(await capConflict(exec, { mobileUserId: 'mu-1', day: '2026-10-14', jobId: 'job-1' })).toBeNull();
  });
});

describe('EarlyJobError', () => {
  it('carries an HTTP status', () => {
    expect(new EarlyJobError('nope', 403)).toMatchObject({ message: 'nope', status: 403, name: 'EarlyJobError' });
  });
});
