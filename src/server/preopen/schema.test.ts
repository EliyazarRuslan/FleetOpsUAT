import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', () => ({ sql: {} }));
import { PREOPEN_QC_DDL, hasPreopenQcSchema, preopenQcTsql, resetPreopenQcSchemaCache } from './schema';
import {
  ACTION_CATEGORIES, ACTION_SOURCES, ACTION_STATUSES, CHECK_STATUSES, CONSUMED_KINDS, PREOPEN_EVENT_KINDS,
} from '@/lib/preopen/types';

const exec = (ready: number) => {
  const query = vi.fn().mockResolvedValue({ recordset: [{ ready }] });
  return { exec: { request: () => ({ query }) }, query };
};
const find = (needle: string) => PREOPEN_QC_DDL.find((s) => s.includes(needle)) ?? '';
const checkOf = (name: string) => {
  const stmt = find(`CONSTRAINT ${name} CHECK`);
  return stmt.match(new RegExp(`CONSTRAINT ${name} CHECK \\(([^\\n]*)\\)`))?.[1] ?? '';
};

describe('PREOPEN_QC_DDL', () => {
  it('every statement is guarded (idempotent re-runs)', () => {
    for (const s of PREOPEN_QC_DDL) expect(s).toMatch(/^\s*IF /);
  });

  it.each([
    [0, 'fc_vehicle_voucher_forms'],
    [1, 'fc_vehicle_conditions'],
    [2, 'fc_app_settings'],
  ])('statement %i refuses to run without %s', (index, table) => {
    expect(PREOPEN_QC_DDL[index]).toContain(`OBJECT_ID('${table}') IS NULL THROW`);
  });

  it('is purely additive: never alters, rewrites or drops existing data', () => {
    for (const s of PREOPEN_QC_DDL) {
      expect(s).not.toMatch(/\bDROP\b|\bTRUNCATE\b|\bDELETE\b|\bUPDATE\b|\bALTER\b/i);
    }
  });

  it.each([
    ['CK_fc_preopen_checks_status', CHECK_STATUSES],
    ['CK_fc_preopen_checks_consumed', CONSUMED_KINDS],
    ['CK_fc_preopen_actions_source', ACTION_SOURCES],
    ['CK_fc_preopen_actions_category', ACTION_CATEGORIES],
    ['CK_fc_preopen_actions_status', ACTION_STATUSES],
    ['CK_fc_preopen_events_kind', PREOPEN_EVENT_KINDS],
  ])('%s lists every vocabulary value', (name, values) => {
    const check = checkOf(name);
    expect(check).not.toBe('');
    for (const v of values) expect(check).toContain(`'${v}'`);
  });

  it('the event kind CHECK accepts SUPERSEDED (owner decision Q4)', () => {
    expect(checkOf('CK_fc_preopen_events_kind')).toContain("'SUPERSEDED'");
  });

  it('one check per voucher, unique ref, optimistic concurrency', () => {
    const c = find('CREATE TABLE fc_preopen_checks');
    expect(c).toContain('CONSTRAINT UX_fc_preopen_checks_voucher UNIQUE (voucher_id)');
    expect(c).toContain('CONSTRAINT UX_fc_preopen_checks_ref UNIQUE (ref)');
    expect(c).toContain('row_version ROWVERSION NOT NULL');
    expect(c).toContain('REFERENCES fc_vehicle_voucher_forms(id)');
    expect(c).toContain('REFERENCES fc_vehicle_conditions(id)');
    expect(c).toMatch(/status VARCHAR\(16\) NOT NULL CONSTRAINT DF_fc_preopen_checks_status DEFAULT 'SUBMITTED'/);
  });

  it('QC Log PDF stays in the private preopen-qc bucket', () => {
    expect(checkOf('CK_fc_preopen_checks_pdf')).toBe("qc_pdf_url IS NULL OR qc_pdf_url LIKE '/uploads/preopen-qc/%'");
  });

  it('actions reference the check and keep their mark id list valid JSON', () => {
    const a = find('CREATE TABLE fc_preopen_actions');
    expect(a).toContain('check_id NVARCHAR(100) NOT NULL');
    expect(a).toContain('REFERENCES fc_preopen_checks(id)');
    expect(a).toContain("mark_ids NVARCHAR(MAX) NOT NULL CONSTRAINT DF_fc_preopen_actions_marks DEFAULT N'[]'");
    expect(a).toContain('ISJSON(mark_ids) = 1');
  });

  it('derived actions are unique per field (filtered unique index)', () => {
    const idx = find('UX_fc_preopen_actions_field_ref ON');
    expect(idx).toContain('sys.indexes');
    expect(idx).toContain('CREATE UNIQUE INDEX UX_fc_preopen_actions_field_ref');
    expect(idx).toContain('fc_preopen_actions (check_id, field_ref) WHERE field_ref IS NOT NULL');
  });

  it('ref counter (POC-YYYY-NNNNN) is keyed per year and capped at 5 digits', () => {
    const c = find('CREATE TABLE fc_preopen_check_counters');
    expect(c).toContain('yr SMALLINT NOT NULL PRIMARY KEY');
    expect(c).toContain('last_no INT NOT NULL');
    expect(c).toContain('CHECK (last_no BETWEEN 0 AND 99999)');
  });

  it('events may have no check (an override with no check still records)', () => {
    const e = find('CREATE TABLE fc_preopen_events');
    expect(e).toContain('check_id NVARCHAR(100) NULL');
    expect(e).toContain('vehicle_number NVARCHAR(50) NOT NULL');
    expect(e).toContain('REFERENCES fc_preopen_checks(id)');
  });

  it.each([
    ['IX_fc_preopen_checks_plate ON', 'fc_preopen_checks (vehicle_number'],
    ['IX_fc_preopen_checks_status ON', 'fc_preopen_checks (status'],
    ['IX_fc_preopen_actions_check ON', 'fc_preopen_actions (check_id'],
    ['IX_fc_preopen_events_check ON', 'fc_preopen_events (check_id'],
    ['IX_fc_preopen_events_plate ON', 'fc_preopen_events (vehicle_number'],
  ])('index %s is created behind a sys.indexes guard', (needle, cols) => {
    const idx = find(needle);
    expect(idx).toContain('sys.indexes');
    expect(idx).toContain(cols);
  });
});

describe('hasPreopenQcSchema', () => {
  beforeEach(() => resetPreopenQcSchemaCache());

  it('false (and warns once) while the migration has not run', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { exec: e } = exec(0);
    expect(await hasPreopenQcSchema(e as never)).toBe(false);
    expect(await hasPreopenQcSchema(e as never)).toBe(false);
    expect(err).toHaveBeenCalledTimes(1);
    expect(err.mock.calls[0][0]).toContain('[preopen] schema missing');
    err.mockRestore();
  });

  it('false is not cached (picks the migration up without a restart)', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const query = vi.fn()
      .mockResolvedValueOnce({ recordset: [{ ready: 0 }] })
      .mockResolvedValueOnce({ recordset: [{ ready: 1 }] });
    const e = { request: () => ({ query }) };
    expect(await hasPreopenQcSchema(e as never)).toBe(false);
    expect(await hasPreopenQcSchema(e as never)).toBe(true);
    err.mockRestore();
  });

  it('true is cached', async () => {
    const { exec: e, query } = exec(1);
    expect(await hasPreopenQcSchema(e as never)).toBe(true);
    expect(await hasPreopenQcSchema(e as never)).toBe(true);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('probes every table and the last index', async () => {
    const { exec: e, query } = exec(1);
    await hasPreopenQcSchema(e as never);
    const probe = query.mock.calls[0][0] as string;
    for (const t of ['fc_preopen_check_counters', 'fc_preopen_checks', 'fc_preopen_actions', 'fc_preopen_events']) {
      expect(probe).toContain(`OBJECT_ID('${t}')`);
    }
    expect(probe).toContain('IX_fc_preopen_events_plate');
  });
});

describe('preopenQcTsql (--print-tsql for SSMS)', () => {
  const script = preopenQcTsql();

  // A THROW ends only its own GO batch; without SQLCMD ':on error exit' SSMS
  // runs the CREATEs after a failed prerequisite guard (partial schema).
  it('stops at the first error: SQLCMD header and :on error exit before any batch', () => {
    const lines = script.split('\n');
    expect(lines[0]).toMatch(/SQLCMD mode ON/i);
    expect(lines[1]).toBe(':on error exit');
    expect(script.indexOf(':on error exit')).toBeLessThan(script.indexOf('THROW'));
  });

  it('prints every DDL statement, in order, each as its own GO batch', () => {
    const body = script.split('\n').slice(2).join('\n');
    expect(body).toBe(PREOPEN_QC_DDL.map((s) => `${s}\nGO`).join('\n'));
  });
});
