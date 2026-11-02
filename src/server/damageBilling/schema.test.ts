import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', () => ({ sql: {} }));
import { DAMAGE_BILLING_DDL, hasDamageBillingSchema, resetDamageBillingSchemaCache } from './schema';
import {
  ASSESSMENT_STATUSES, LINE_KINDS, PRICE_TABLES, RATE_CATEGORIES, RATE_PRICE_TABLES, RATE_UNITS,
} from '@/lib/damageBilling/types';

const exec = (ready: number) => {
  const query = vi.fn().mockResolvedValue({ recordset: [{ ready }] });
  return { exec: { request: () => ({ query }) }, query };
};
const find = (needle: string) => DAMAGE_BILLING_DDL.find((s) => s.includes(needle)) ?? '';
const checkOf = (name: string) => {
  const stmt = find(`CONSTRAINT ${name} CHECK`);
  return stmt.match(new RegExp(`CONSTRAINT ${name} CHECK \\(([^\\n]*)\\)`))?.[1] ?? '';
};

describe('DAMAGE_BILLING_DDL', () => {
  it('every statement is guarded (idempotent re-runs)', () => {
    for (const s of DAMAGE_BILLING_DDL) expect(s).toMatch(/^\s*IF /);
  });

  it('starts by refusing to run without the vehicle condition tables', () => {
    expect(DAMAGE_BILLING_DDL[0]).toContain("OBJECT_ID('fc_vehicle_conditions') IS NULL THROW");
  });

  it('is purely additive: never alters, rewrites or drops existing data', () => {
    for (const s of DAMAGE_BILLING_DDL) {
      expect(s).not.toMatch(/\bDROP\b|\bTRUNCATE\b|\bDELETE\b|\bUPDATE\b|\bALTER\b/i);
    }
  });

  it.each([
    ['CK_fc_damage_rates_category', RATE_CATEGORIES],
    ['CK_fc_damage_rates_price_table', RATE_PRICE_TABLES],
    ['CK_fc_damage_rates_unit', RATE_UNITS],
    ['CK_fc_damage_assessments_status', ASSESSMENT_STATUSES],
    ['CK_fc_damage_assessments_price_table', PRICE_TABLES],
    ['CK_fc_damage_assessment_lines_kind', LINE_KINDS],
  ])('%s lists every vocabulary value', (name, values) => {
    const check = checkOf(name);
    expect(check).not.toBe('');
    for (const v of values) expect(check).toContain(`'${v}'`);
  });

  it('assessments only take a concrete price table, rates may be ANY', () => {
    expect(checkOf('CK_fc_damage_assessments_price_table')).not.toContain("'ANY'");
    expect(checkOf('CK_fc_damage_rates_price_table')).toContain("'ANY'");
  });

  it('rate codes are unique and a NULL rate means "price needed"', () => {
    const r = find('CREATE TABLE fc_damage_rates');
    expect(r).toContain('CONSTRAINT UX_fc_damage_rates_code UNIQUE (code)');
    expect(r).toContain('rate DECIMAL(12,2) NULL');
    expect(r).toContain('CHECK (rate IS NULL OR rate >= 0)');
    expect(r).toContain('band_max >= band_min');
  });

  it('one assessment per condition, unique ref, optimistic concurrency', () => {
    const a = find('CREATE TABLE fc_damage_assessments');
    expect(a).toContain('condition_id NVARCHAR(100) NOT NULL');
    expect(a).toContain('CONSTRAINT UX_fc_damage_assessments_condition UNIQUE (condition_id)');
    expect(a).toContain('CONSTRAINT UX_fc_damage_assessments_ref UNIQUE (ref)');
    expect(a).toContain('REFERENCES fc_vehicle_conditions(id)');
    expect(a).toContain('row_version ROWVERSION NOT NULL');
    expect(a).toMatch(/status VARCHAR\(16\) NOT NULL CONSTRAINT DF_fc_damage_assessments_status DEFAULT 'DRAFT'/);
  });

  it('money is DECIMAL(12,2) and never negative', () => {
    const a = find('CREATE TABLE fc_damage_assessments');
    for (const col of ['subtotal', 'gst_amount', 'total']) {
      expect(a).toContain(`${col} DECIMAL(12,2) NOT NULL`);
      expect(a).toContain(`${col} >= 0`);
    }
    expect(a).toContain('gst_rate BETWEEN 0 AND 1');
    const l = find('CREATE TABLE fc_damage_assessment_lines');
    for (const col of ['unit_rate', 'engine_amount', 'amount']) {
      expect(l).toContain(`${col} DECIMAL(12,2) NULL`);
      expect(l).toContain(`${col} IS NULL OR ${col} >= 0`);
    }
  });

  it('PDF stays under /uploads/', () => {
    expect(find('CREATE TABLE fc_damage_assessments')).toMatch(/pdf_url IS NULL OR pdf_url LIKE '\/uploads\/%'/);
  });

  it('lines reference the assessment and keep their JSON id lists valid', () => {
    const l = find('CREATE TABLE fc_damage_assessment_lines');
    expect(l).toContain('assessment_id NVARCHAR(100) NOT NULL');
    expect(l).toContain('REFERENCES fc_damage_assessments(id)');
    expect(l).toContain('ISJSON(mark_ids) = 1');
    expect(l).toContain('ISJSON(panel_ids) = 1');
  });

  it('M5: send claim columns (#6) and the line rate code (#5)', () => {
    const a = find('CREATE TABLE fc_damage_assessments');
    for (const col of ['send_claimed_at DATETIME2 NULL', 'send_claimed_by INT NULL', 'mailed_at DATETIME2 NULL']) expect(a).toContain(col);
    expect(find('CREATE TABLE fc_damage_assessment_lines')).toContain('code VARCHAR(60) NULL');
  });

  it.each([
    ['IX_fc_damage_assessments_status ON', 'fc_damage_assessments (status'],
    ['IX_fc_damage_assessments_vehicle ON', 'fc_damage_assessments (vehicle_number'],
    ['IX_fc_damage_assessment_lines_assessment ON', 'fc_damage_assessment_lines (assessment_id'],
  ])('index %s is created behind a sys.indexes guard', (needle, cols) => {
    const idx = find(needle);
    expect(idx).toContain('sys.indexes');
    expect(idx).toContain(cols);
  });

  it('CCE options: one JSON row per assessment', () => {
    const o = find('CREATE TABLE fc_damage_assessment_options');
    expect(o).toContain('assessment_id NVARCHAR(100) NOT NULL PRIMARY KEY');
    expect(o).toContain('ISJSON(options) = 1');
    expect(o).toContain('REFERENCES fc_damage_assessments(id)');
  });

  it('ref counter (DMG-YYYY-NNNNN) is keyed per year and capped at 5 digits', () => {
    const c = find('CREATE TABLE fc_damage_assessment_counters');
    expect(c).toContain('yr SMALLINT NOT NULL PRIMARY KEY');
    expect(c).toContain('last_no INT NOT NULL');
    expect(c).toContain('last_no BETWEEN 0 AND 99999');
  });
});

describe('hasDamageBillingSchema', () => {
  beforeEach(() => resetDamageBillingSchemaCache());

  it('false (and warns once) while the migration has not run', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { exec: e } = exec(0);
    expect(await hasDamageBillingSchema(e as never)).toBe(false);
    expect(await hasDamageBillingSchema(e as never)).toBe(false);
    expect(err).toHaveBeenCalledTimes(1);
    err.mockRestore();
  });

  it('false is not cached (picks the migration up without a restart)', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const query = vi.fn()
      .mockResolvedValueOnce({ recordset: [{ ready: 0 }] })
      .mockResolvedValueOnce({ recordset: [{ ready: 1 }] });
    const e = { request: () => ({ query }) };
    expect(await hasDamageBillingSchema(e as never)).toBe(false);
    expect(await hasDamageBillingSchema(e as never)).toBe(true);
    err.mockRestore();
  });

  it('true is cached', async () => {
    const { exec: e, query } = exec(1);
    expect(await hasDamageBillingSchema(e as never)).toBe(true);
    expect(await hasDamageBillingSchema(e as never)).toBe(true);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('probes every table and the last index', async () => {
    const { exec: e, query } = exec(1);
    await hasDamageBillingSchema(e as never);
    const probe = query.mock.calls[0][0] as string;
    for (const t of ['fc_damage_rates', 'fc_damage_assessments', 'fc_damage_assessment_lines', 'fc_damage_assessment_counters', 'fc_damage_assessment_options']) {
      expect(probe).toContain(`OBJECT_ID('${t}')`);
    }
    expect(probe).toContain('IX_fc_damage_assessment_lines_assessment');
  });
});
