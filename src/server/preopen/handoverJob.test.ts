import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  calls: [] as { sql: string; inputs: Record<string, unknown> }[],
  getReadPool: vi.fn(),
  getPool: vi.fn(),
}));

const pool = {
  request: () => {
    const inputs: Record<string, unknown> = {};
    const r = {
      input(name: string, _t: unknown, v: unknown) { inputs[name] = v; return r; },
      query: async (q: string) => { m.calls.push({ sql: q, inputs }); return { recordset: m.rows }; },
    };
    return r;
  },
};

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Int: 'Int' },
}));

import { verifyHandoverJob } from './handoverJob';

const OPEN_RENTAL_JOB = {
  id: 'job-1', vehicle_number: 'sba 1234a', job_type: 'Open Rental', job_scope: null, time_slot: 'OPEN_RENTAL',
};

beforeEach(() => {
  vi.clearAllMocks();
  m.rows = [];
  m.calls.length = 0;
  m.getReadPool.mockResolvedValue(pool);
});

describe('verifyHandoverJob', () => {
  it('a null or blank job id: null with no query', async () => {
    expect(await verifyHandoverJob(null, 'SBA1234A')).toBeNull();
    expect(await verifyHandoverJob('   ', 'SBA1234A')).toBeNull();
    expect(await verifyHandoverJob(undefined, 'SBA1234A')).toBeNull();
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('an over-long job id: null with no query', async () => {
    expect(await verifyHandoverJob('x'.repeat(101), 'SBA1234A')).toBeNull();
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('a blank plate: null with no query', async () => {
    expect(await verifyHandoverJob('job-1', '  ')).toBeNull();
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('a rental job on the same plate (normalised both sides): the job id, via one parameterised read-pool query', async () => {
    m.rows = [OPEN_RENTAL_JOB];
    expect(await verifyHandoverJob(' job-1 ', 'SBA-1234A')).toBe('job-1');
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0].inputs.id).toBe('job-1');
    expect(m.calls[0].sql).toContain('FROM fc_detailing_jobs');
    expect(m.calls[0].sql).toContain('WHERE id = @id');
    expect(m.calls[0].sql).not.toContain('job-1');
  });

  it('a rental lane job (scope mentions rental) also verifies', async () => {
    m.rows = [{ ...OPEN_RENTAL_JOB, job_type: 'Detailing', job_scope: 'Rental delivery', time_slot: 'RETURNS' }];
    expect(await verifyHandoverJob('job-1', 'SBA1234A')).toBe('job-1');
  });

  it('no such job: null', async () => {
    expect(await verifyHandoverJob('job-1', 'SBA1234A')).toBeNull();
  });

  it('a job on a different plate: null', async () => {
    m.rows = [{ ...OPEN_RENTAL_JOB, vehicle_number: 'SBZ9999Z' }];
    expect(await verifyHandoverJob('job-1', 'SBA1234A')).toBeNull();
  });

  it('a job with no plate: null', async () => {
    m.rows = [{ ...OPEN_RENTAL_JOB, vehicle_number: null }];
    expect(await verifyHandoverJob('job-1', 'SBA1234A')).toBeNull();
  });

  it('a non-rental job (servicing slot): null', async () => {
    m.rows = [{ ...OPEN_RENTAL_JOB, job_type: 'Servicing', job_scope: 'Full service', time_slot: '0930' }];
    expect(await verifyHandoverJob('job-1', 'SBA1234A')).toBeNull();
  });
});
