import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/db', () => ({
  sql: {
    NVarChar: (n: number) => `NVarChar(${n})`,
    VarChar: (n: number) => `VarChar(${n})`,
    Int: 'Int', Bit: 'Bit', DateTime2: 'DateTime2', Date: 'Date', MAX: 'MAX',
  },
}));

import { EARLY_JOB_DDL, hasEarlyJobSchema, resetEarlyJobSchemaCache } from './earlyJobStore';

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
