import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/db', () => ({
  sql: {
    NVarChar: (n: number) => `NVarChar(${n})`,
    VarChar: (n: number) => `VarChar(${n})`,
    Int: 'Int', Bit: 'Bit', DateTime2: 'DateTime2', Date: 'Date', MAX: 'MAX',
  },
}));

import {
  EARLY_JOB_DDL, earlyJobFrom, hasEarlyJobSchema, insertEarlyJobLog, insertLateIfScheduled, payingJobForCcrDay, readEarlyJob, readEarlyJobs,
  resetEarlyJobSchemaCache, setEarlyJobTag, toEarlyJobRow,
} from './earlyJobStore';

function probe(ready: number) {
  const query = vi.fn(async () => ({ recordset: [{ ready }] }));
  return { exec: { request: () => ({ input() { return this; }, query }) } as never, query };
}

beforeEach(() => resetEarlyJobSchemaCache());

describe('EARLY_JOB_DDL', () => {
  it('guards every statement so the migration can run again', () => {
    for (const statement of EARLY_JOB_DDL) expect(statement.trim()).toMatch(/^IF /);
  });

  it('adds the two job columns and the event time', () => {
    const all = EARLY_JOB_DDL.join('\n');
    expect(all).toContain('ADD early_job BIT NULL');
    expect(all).toContain('ADD early_job_source VARCHAR(10) NULL');
    expect(all).toContain('ADD event_at DATETIME2 NULL');
  });

  it('drops the v1 index before making mobile_user_id nullable', () => {
    const drop = EARLY_JOB_DDL.findIndex((s) => s.includes('DROP INDEX IX_fc_early_start_decisions_visit'));
    const alter = EARLY_JOB_DDL.findIndex((s) => s.includes('ALTER COLUMN mobile_user_id NVARCHAR(100) NULL'));
    expect(drop).toBeGreaterThanOrEqual(0);
    expect(drop).toBeLessThan(alter);
  });
});

describe('earlyJobFrom (hint is a fixed type, never free text)', () => {
  it('accepts no hint or the lock hint', () => {
    expect(earlyJobFrom()).toMatch(/FROM fc_detailing_jobs j\s+OUTER APPLY/);
    expect(earlyJobFrom(' WITH (UPDLOCK, HOLDLOCK)')).toMatch(/FROM fc_detailing_jobs j WITH \(UPDLOCK, HOLDLOCK\)\s+OUTER APPLY/);
  });

  it('rejects any other string at compile time', () => {
    // @ts-expect-error only '' | ' WITH (UPDLOCK, HOLDLOCK)' may be spliced into the SQL
    earlyJobFrom(' WITH (NOLOCK); DROP TABLE x');
  });
});

describe('hasEarlyJobSchema', () => {
  it('caches a positive probe', async () => {
    const { exec, query } = probe(1);
    expect(await hasEarlyJobSchema(exec)).toBe(true);
    expect(await hasEarlyJobSchema(exec)).toBe(true);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('re-probes while the columns are missing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { exec, query } = probe(0);
    expect(await hasEarlyJobSchema(exec)).toBe(false);
    expect(await hasEarlyJobSchema(exec)).toBe(false);
    expect(query).toHaveBeenCalledTimes(2);
    vi.mocked(console.error).mockRestore();
  });
});

function recorder(rows: Record<string, unknown>[] = []) {
  const calls: { sql: string; inputs: Record<string, unknown> }[] = [];
  const exec = {
    request: () => {
      const inputs: Record<string, unknown> = {};
      const req = {
        input(name: string, _t: unknown, v: unknown) { inputs[name] = v; return req; },
        async query(q: string) { calls.push({ sql: q, inputs }); return { recordset: rows }; },
      };
      return req;
    },
  };
  return { exec: exec as never, calls };
}

const RAW = {
  job_id: 'job-1', detail_id: 'DTL0000412', vehicle_number: 'GBF7285T', company: 'Acme', job_time: '08:45',
  job_date: '2026-10-14', time_slot: '0930', status: 'IN_PROGRESS', workshop_scopes: '[]',
  early_job: true, early_job_source: 'AUTO',
  decision: 'LATE', mobile_user_id: 'mu-1', note: null, decided_by_name: 'Ahmad',
  decided_at: new Date('2026-10-14T00:45:00Z'), event_at: new Date('2026-10-14T00:41:00Z'),
};

describe('toEarlyJobRow', () => {
  it('maps the job and its latest Early Job row', () => {
    expect(toEarlyJobRow(RAW)).toEqual({
      jobId: 'job-1', jobRef: 'DTL0000412', vehicleNumber: 'GBF7285T', company: 'Acme', jobTime: '08:45',
      jobDate: '2026-10-14', timeSlot: '0930', status: 'IN_PROGRESS', pairsRaw: '[]',
      earlyJob: true, source: 'AUTO',
      latest: {
        decision: 'LATE', mobileUserId: 'mu-1', note: null, decidedBy: 'Ahmad',
        decidedAt: '2026-10-14T00:45:00.000Z', eventAt: '2026-10-14T00:41:00.000Z',
      },
    });
  });

  it('reads a never-evaluated job and ignores v1 decision values', () => {
    const row = toEarlyJobRow({ ...RAW, early_job: null, early_job_source: null, decision: 'AUTHORIZED' });
    expect(row.earlyJob).toBeNull();
    expect(row.source).toBeNull();
    expect(row.latest).toBeNull();
  });

  it('reads an mssql bit returned as 0/1', () => {
    expect(toEarlyJobRow({ ...RAW, early_job: 0 }).earlyJob).toBe(false);
  });
});

describe('readEarlyJob / readEarlyJobs', () => {
  it('locks the job row when asked', async () => {
    const { exec, calls } = recorder([RAW]);
    const row = await readEarlyJob(exec, 'job-1', { lock: true });
    expect(row?.jobId).toBe('job-1');
    expect(calls[0].sql).toContain('fc_detailing_jobs j WITH (UPDLOCK, HOLDLOCK)');
    expect(calls[0].sql).toContain("d.decision IN ('TAGGED', 'UNTAGGED', 'ON_TIME', 'LATE', 'RESTORED')");
    expect(calls[0].inputs.job_id).toBe('job-1');
  });

  it('returns null for a missing job', async () => {
    const { exec } = recorder([]);
    expect(await readEarlyJob(exec, 'nope')).toBeNull();
  });

  it('binds every id and skips the query for an empty list', async () => {
    const { exec, calls } = recorder([RAW]);
    expect(await readEarlyJobs(exec, [])).toEqual([]);
    expect(calls).toHaveLength(0);
    await readEarlyJobs(exec, ['a', 'b']);
    expect(calls[0].sql).toContain('j.id IN (@j0, @j1)');
    expect(calls[0].inputs).toMatchObject({ j0: 'a', j1: 'b' });
  });
});

describe('writes', () => {
  it('appends a log row with every column bound', async () => {
    const { exec, calls } = recorder();
    const eventAt = new Date('2026-10-14T00:12:00Z');
    await insertEarlyJobLog(exec, {
      jobId: 'job-1', visitSeq: 1, mobileUserId: 'mu-1', reportId: null, decision: 'ON_TIME',
      note: null, eventAt, email: 'ahmad@x.com', name: 'Ahmad',
    });
    expect(calls[0].sql).toContain('INSERT INTO fc_early_start_decisions');
    expect(calls[0].inputs).toMatchObject({ job_id: 'job-1', visit_seq: 1, mobile_user_id: 'mu-1', decision: 'ON_TIME', event_at: eventAt, email: 'ahmad@x.com' });
  });

  it('sets the tag bit and its source', async () => {
    const { exec, calls } = recorder();
    await setEarlyJobTag(exec, 'job-1', false, 'TRAFFIC');
    expect(calls[0].sql).toContain('SET early_job = @tagged, early_job_source = @source');
    expect(calls[0].inputs).toMatchObject({ job_id: 'job-1', tagged: false, source: 'TRAFFIC' });
  });
});

describe('insertLateIfScheduled', () => {
  const row = {
    jobId: 'job-1', visitSeq: 1, mobileUserId: 'mu-1', reportId: null, decision: 'LATE' as const,
    note: 'Started without Depart', eventAt: new Date('2026-10-14T00:05:00Z'), email: 'r@x.com', name: 'Ravi',
  };

  it('inserts in one statement guarded by the latest decision, and reports the row', async () => {
    const { exec, calls } = recorder([{ n: 1 }]);
    expect(await insertLateIfScheduled(exec, row)).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].sql).toMatch(/INSERT INTO fc_early_start_decisions[\s\S]*SELECT[\s\S]*WHERE/);
    expect(calls[0].sql).toContain('UPDLOCK, HOLDLOCK');
    expect(calls[0].sql).toContain("= 'TAGGED'");
    expect(calls[0].inputs).toMatchObject({ job_id: 'job-1', decision: 'LATE', note: 'Started without Depart' });
  });

  it('reports false when the job was already settled', async () => {
    expect(await insertLateIfScheduled(recorder([{ n: 0 }]).exec, row)).toBe(false);
  });
});

describe('payingJobForCcrDay', () => {
  it("finds the CCR's other paying Early Job that day", async () => {
    const { exec, calls } = recorder([{ id: 'job-9', vehicle_number: 'SBA1234X' }]);
    expect(await payingJobForCcrDay(exec, { mobileUserId: 'mu-1', day: '2026-10-14', excludeJobId: 'job-1' }))
      .toEqual({ jobId: 'job-9', vehicleNumber: 'SBA1234X' });
    expect(calls[0].sql).toContain("lg.decision IN ('ON_TIME', 'RESTORED')");
    expect(calls[0].inputs).toMatchObject({ mu: 'mu-1', day: '2026-10-14', job_id: 'job-1' });
  });
});
