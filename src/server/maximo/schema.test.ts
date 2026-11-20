import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', () => ({ sql: {} }));
import { MAXIMO_SYNC_DDL, hasMaximoSyncSchema, maximoSyncTsql, resetMaximoSyncSchemaCache } from './schema';
import { LINK_ORIGINS, LOG_ACTIONS, SYNC_STATUSES } from '@/lib/maximo/types';

const exec = (ready: number) => {
  const query = vi.fn().mockResolvedValue({ recordset: [{ ready }] });
  return { exec: { request: () => ({ query }) }, query };
};
const find = (needle: string) => MAXIMO_SYNC_DDL.find((s) => s.includes(needle)) ?? '';
const checkOf = (name: string) => {
  const stmt = find(`CONSTRAINT ${name} CHECK`);
  return stmt.match(new RegExp(`CONSTRAINT ${name} CHECK \\(([^\\n]*)\\)`))?.[1] ?? '';
};
const listed = (check: string) => [...check.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);

describe('MAXIMO_SYNC_DDL', () => {
  it('every statement is guarded (idempotent re-runs)', () => {
    for (const s of MAXIMO_SYNC_DDL) expect(s).toMatch(/^\s*IF /);
  });

  it('statement 1 refuses to run without the vendor portal schema', () => {
    expect(MAXIMO_SYNC_DDL[0]).toBe(
      "IF COL_LENGTH('quotations', 'revision') IS NULL OR COL_LENGTH('workshop_jobs', 'vendor_id') IS NULL THROW 50000, 'vendor portal schema missing - run scripts/add-vendor-portal.ts first', 1;",
    );
  });

  it('is create-only: never alters, rewrites or drops existing data', () => {
    // String literals are stripped first: the LOG_ACTIONS vocabulary legitimately contains 'UPDATE'.
    for (const s of MAXIMO_SYNC_DDL) {
      const keywords = s.replace(/'[^']*'/g, "''");
      expect(keywords).not.toMatch(/\bDROP\b|\bTRUNCATE\b|\bDELETE\b|\bUPDATE\b|\bALTER\b/i);
    }
  });

  it('carries no dynamic SQL (the keyword scan above strips string literals)', () => {
    for (const s of MAXIMO_SYNC_DDL) expect(s).not.toMatch(/\bEXEC(UTE)?\b|\bsp_executesql\b/i);
  });

  it('uses SGT wall time, never UTC', () => {
    for (const s of MAXIMO_SYNC_DDL) expect(s).not.toContain('SYSUTCDATETIME');
    expect(find('CREATE TABLE fc_maximo_work_orders')).toContain('DEFAULT GETDATE()');
  });

  it('the sync status CHECK lists exactly SYNC_STATUSES', () => {
    expect(listed(checkOf('CK_fc_maximo_work_orders_status'))).toEqual([...SYNC_STATUSES]);
  });

  it('the origin CHECK allows NULL or exactly LINK_ORIGINS', () => {
    const check = checkOf('CK_fc_maximo_work_orders_origin');
    expect(check).toMatch(/^origin IS NULL OR origin IN /);
    expect(listed(check)).toEqual([...LINK_ORIGINS]);
  });

  it('the log action CHECK lists exactly LOG_ACTIONS', () => {
    expect(listed(checkOf('CK_fc_maximo_sync_log_action'))).toEqual([...LOG_ACTIONS]);
  });

  it('link table is keyed by job id with no foreign key', () => {
    const t = find('CREATE TABLE fc_maximo_work_orders');
    expect(t).toContain('workshop_job_id NVARCHAR(100) NOT NULL CONSTRAINT PK_fc_maximo_work_orders PRIMARY KEY');
    expect(t).toContain("sync_status VARCHAR(12) NOT NULL CONSTRAINT DF_fc_maximo_work_orders_status DEFAULT 'PENDING'");
    expect(t).toContain('pushed_subtotal DECIMAL(12,2) NULL');
    expect(t).toContain('pushed_total DECIMAL(12,2) NULL');
    expect(t).not.toMatch(/FOREIGN KEY|REFERENCES/);
  });

  it('log table has a bigint identity key and no foreign key', () => {
    const t = find('CREATE TABLE fc_maximo_sync_log');
    expect(t).toContain('id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_fc_maximo_sync_log PRIMARY KEY');
    expect(t).toContain('actor_user_id INT NULL');
    expect(t).not.toMatch(/FOREIGN KEY|REFERENCES/);
  });

  it('a Maximo work order is linked to at most one job (filtered unique index)', () => {
    const idx = find('UX_fc_maximo_work_orders_wo ON');
    expect(idx).toContain('sys.indexes');
    expect(idx).toContain('CREATE UNIQUE INDEX UX_fc_maximo_work_orders_wo');
    expect(idx).toContain('fc_maximo_work_orders (siteid, wonum) WHERE wonum IS NOT NULL');
  });

  it.each([
    ['IX_fc_maximo_work_orders_due ON', 'fc_maximo_work_orders (sync_status, next_attempt_at)'],
    ['IX_fc_maximo_sync_log_job ON', 'fc_maximo_sync_log (workshop_job_id, at DESC)'],
    ['IX_fc_maximo_sync_log_at ON', 'fc_maximo_sync_log (at DESC)'],
  ])('index %s is created behind a sys.indexes guard', (needle, cols) => {
    const idx = find(needle);
    expect(idx).toContain('sys.indexes');
    expect(idx).toContain(cols);
  });
});

describe('hasMaximoSyncSchema', () => {
  beforeEach(() => resetMaximoSyncSchemaCache());

  it('false (and logs once) while the migration has not run', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { exec: e } = exec(0);
    expect(await hasMaximoSyncSchema(e as never)).toBe(false);
    expect(await hasMaximoSyncSchema(e as never)).toBe(false);
    expect(err).toHaveBeenCalledTimes(1);
    expect(err.mock.calls[0][0]).toContain('[maximo] schema missing');
    expect(err.mock.calls[0][0]).toContain('scripts/add-maximo-sync.ts');
    err.mockRestore();
  });

  it('false is not cached (picks the migration up without a restart)', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const query = vi.fn()
      .mockResolvedValueOnce({ recordset: [{ ready: 0 }] })
      .mockResolvedValueOnce({ recordset: [{ ready: 1 }] });
    const e = { request: () => ({ query }) };
    expect(await hasMaximoSyncSchema(e as never)).toBe(false);
    expect(await hasMaximoSyncSchema(e as never)).toBe(true);
    err.mockRestore();
  });

  it('true is cached (second call makes no query)', async () => {
    const { exec: e, query } = exec(1);
    expect(await hasMaximoSyncSchema(e as never)).toBe(true);
    expect(await hasMaximoSyncSchema(e as never)).toBe(true);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('probes both tables, the unique index and the vendor portal column in one query', async () => {
    const { exec: e, query } = exec(1);
    await hasMaximoSyncSchema(e as never);
    expect(query).toHaveBeenCalledTimes(1);
    const probe = query.mock.calls[0][0] as string;
    expect(probe).toContain("OBJECT_ID('fc_maximo_work_orders')");
    expect(probe).toContain("OBJECT_ID('fc_maximo_sync_log')");
    expect(probe).toContain('UX_fc_maximo_work_orders_wo');
    expect(probe).toContain("COL_LENGTH('quotations', 'revision') IS NOT NULL");
  });
});

describe('maximoSyncTsql (--print-tsql for SSMS)', () => {
  const script = maximoSyncTsql();

  it('starts with the SQLCMD header and :on error exit before any batch', () => {
    const lines = script.split('\n');
    expect(lines[0]).toMatch(/SQLCMD mode ON/i);
    expect(lines[1]).toBe(':on error exit');
    expect(script.indexOf(':on error exit')).toBeLessThan(script.indexOf('THROW'));
  });

  it('has one GO line per DDL statement, in order', () => {
    expect(script.split('\n').filter((l) => l === 'GO')).toHaveLength(MAXIMO_SYNC_DDL.length);
    const body = script.split('\n').slice(2).join('\n');
    expect(body).toBe(MAXIMO_SYNC_DDL.map((s) => `${s}\nGO`).join('\n'));
  });
});
