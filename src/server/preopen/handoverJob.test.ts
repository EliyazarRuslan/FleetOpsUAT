import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  handoffRows: [] as Record<string, unknown>[],
  calls: [] as { sql: string; inputs: Record<string, unknown> }[],
  getReadPool: vi.fn(),
  getPool: vi.fn(),
}));

const pool = {
  request: () => {
    const inputs: Record<string, unknown> = {};
    const r = {
      input(name: string, _t: unknown, v: unknown) { inputs[name] = v; return r; },
      query: async (q: string) => {
        m.calls.push({ sql: q, inputs });
        return { recordset: q.includes('FROM jobs j') ? m.handoffRows : m.rows };
      },
    };
    return r;
  },
};

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Int: 'Int' },
}));

import { resolveHandoffDetailingJob, verifyHandoverJob } from './handoverJob';

const PAIRS = JSON.stringify([
  { workshop: 'Customer', scope: 'Open Rental', ccr: 'Ali Bin Abu', ccrEmail: 'ali@x' },
  { workshop: 'Customer', scope: 'Open Rental', ccr: 'Legacy Lim' },
]);
const OPEN_RENTAL_JOB = {
  id: 'job-1', vehicle_number: 'sba 1234a', job_type: 'Open Rental', job_scope: null, time_slot: 'OPEN_RENTAL',
  status: 'PENDING', workshop_scopes: PAIRS,
};

beforeEach(() => {
  vi.clearAllMocks();
  m.rows = [];
  m.handoffRows = [];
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
    expect(m.calls[0].sql).toContain('status');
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

  it.each(['COMPLETED', 'READY_RETURN', 'CANCELLED', 'FAILED', 'completed'])(
    'a finished job (%s) cannot key a handover: null', async (status) => {
      m.rows = [{ ...OPEN_RENTAL_JOB, status }];
      expect(await verifyHandoverJob('job-1', 'SBA1234A')).toBeNull();
    },
  );

  it.each([null, 'PENDING', 'IN_PROGRESS', 'WORKSHOP'])('a live job (%s) verifies', async (status) => {
    m.rows = [{ ...OPEN_RENTAL_JOB, status }];
    expect(await verifyHandoverJob('job-1', 'SBA1234A')).toBe('job-1');
  });

  describe('with an assignee (phone)', () => {
    it('the caller holds a pair by email (case-insensitive): the job id', async () => {
      m.rows = [OPEN_RENTAL_JOB];
      expect(await verifyHandoverJob('job-1', 'SBA1234A', { fullName: 'Someone Else', email: ' ALI@x ' })).toBe('job-1');
    });

    it('a legacy pair with no email matches on the name', async () => {
      m.rows = [OPEN_RENTAL_JOB];
      expect(await verifyHandoverJob('job-1', 'SBA1234A', { fullName: 'legacy lim', email: 'lim@x' })).toBe('job-1');
    });

    it('a pair with an email never matches on the name alone', async () => {
      m.rows = [OPEN_RENTAL_JOB];
      expect(await verifyHandoverJob('job-1', 'SBA1234A', { fullName: 'Ali Bin Abu', email: 'other@x' })).toBeNull();
    });

    it('a caller not assigned to the job: null', async () => {
      m.rows = [OPEN_RENTAL_JOB];
      expect(await verifyHandoverJob('job-1', 'SBA1234A', { fullName: 'Stranger', email: 'stranger@x' })).toBeNull();
    });

    it('the caller\'s only pair was flagged unsuccessful: null', async () => {
      m.rows = [{ ...OPEN_RENTAL_JOB, workshop_scopes: JSON.stringify([
        { workshop: 'Customer', scope: 'Open Rental', ccr: 'Ali Bin Abu', ccrEmail: 'ali@x', unsuccessful: true },
      ]) }];
      expect(await verifyHandoverJob('job-1', 'SBA1234A', { fullName: 'Ali Bin Abu', email: 'ali@x' })).toBeNull();
    });

    it('no pairs at all: null', async () => {
      m.rows = [{ ...OPEN_RENTAL_JOB, workshop_scopes: null }];
      expect(await verifyHandoverJob('job-1', 'SBA1234A', { fullName: 'Ali Bin Abu', email: 'ali@x' })).toBeNull();
    });
  });
});

describe('resolveHandoffDetailingJob (web Open Rentals jobs.id → Command Center job)', () => {
  const HANDOFF = { vehicle_number: 'SBA 1234A' };
  const RENTAL = { id: 'cdet9', job_type: 'Open Rental', job_scope: 'Rental', time_slot: 'OPEN_RENTAL' };

  it('blank, over-long id or blank plate: null with no query', async () => {
    expect(await resolveHandoffDetailingJob(null, 'SBA1234A')).toBeNull();
    expect(await resolveHandoffDetailingJob('  ', 'SBA1234A')).toBeNull();
    expect(await resolveHandoffDetailingJob('x'.repeat(101), 'SBA1234A')).toBeNull();
    expect(await resolveHandoffDetailingJob('jab12', ' ')).toBeNull();
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('a live handoff on the plate with one live rental job: that job\'s id, via parameterised read-pool queries', async () => {
    m.handoffRows = [HANDOFF];
    m.rows = [RENTAL];
    expect(await resolveHandoffDetailingJob(' jab12 ', 'SBA-1234A')).toBe('cdet9');
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.calls).toHaveLength(2);
    const [h, d] = m.calls;
    expect(h.inputs.id).toBe('jab12');
    expect(h.sql).toContain("j.job_type = 'OPEN_RENTAL_HANDOFF'");
    expect(h.sql).toContain("j.status IN ('PENDING','IN_PROGRESS')");
    expect(h.sql).not.toContain('jab12');
    expect(d.inputs.plate).toBe('SBA1234A');
    expect(d.sql).toContain('FROM fc_detailing_jobs');
    expect(d.sql).toContain("NOT IN ('COMPLETED', 'READY_RETURN', 'CANCELLED', 'FAILED')");
  });

  it('unknown or finished handoff: null, no detailing read', async () => {
    m.rows = [RENTAL];
    expect(await resolveHandoffDetailingJob('jab12', 'SBA1234A')).toBeNull();
    expect(m.calls).toHaveLength(1);
  });

  it('a handoff on another plate: null', async () => {
    m.handoffRows = [{ vehicle_number: 'SBZ9999Z' }];
    m.rows = [RENTAL];
    expect(await resolveHandoffDetailingJob('jab12', 'SBA1234A')).toBeNull();
  });

  it('no live rental job on the plate (only non-rental jobs): null', async () => {
    m.handoffRows = [HANDOFF];
    m.rows = [{ id: 'csvc', job_type: 'Servicing', job_scope: 'Full service', time_slot: '0930' }];
    expect(await resolveHandoffDetailingJob('jab12', 'SBA1234A')).toBeNull();
  });

  it('two live rental jobs on the plate: ambiguous, null', async () => {
    m.handoffRows = [HANDOFF];
    m.rows = [RENTAL, { ...RENTAL, id: 'cdet8' }];
    expect(await resolveHandoffDetailingJob('jab12', 'SBA1234A')).toBeNull();
  });
});
