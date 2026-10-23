import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', () => ({ sql: {} }));
import { ACCIDENT_MANAGEMENT_DDL, hasAccidentManagementSchema, resetAccidentManagementSchemaCache } from './schema';
import {
  ACCIDENT_STATUSES, ATTACHMENT_KINDS, CLAIM_OUTCOMES, CLAIM_STATUSES, CLAIMING, COST_CLAIM_TYPES, COST_PAYERS,
  COST_TYPES, COVERAGES, EVENT_KINDS, REPORT_STATUSES, SEVERITIES,
} from '@/lib/accidents/vocabulary';

const exec = (ready: number) => {
  const query = vi.fn().mockResolvedValue({ recordset: [{ ready }] });
  return { exec: { request: () => ({ query }) }, query };
};
const find = (needle: string) => ACCIDENT_MANAGEMENT_DDL.find((s) => s.includes(needle)) ?? '';
const checkOf = (name: string) => {
  const stmt = find(`CONSTRAINT ${name} CHECK`);
  return stmt.match(new RegExp(`CONSTRAINT ${name} CHECK \\(([^\\n]*)\\)`))?.[1] ?? '';
};

describe('ACCIDENT_MANAGEMENT_DDL', () => {
  it('every statement is guarded (idempotent re-runs)', () => {
    for (const s of ACCIDENT_MANAGEMENT_DDL) expect(s).toMatch(/^\s*IF /);
  });

  it('starts by refusing to run without fc_accident_cases', () => {
    expect(ACCIDENT_MANAGEMENT_DDL[0]).toContain("OBJECT_ID('fc_accident_cases') IS NULL THROW");
  });

  it('never rewrites or drops existing data', () => {
    for (const s of ACCIDENT_MANAGEMENT_DDL) {
      expect(s).not.toMatch(/\bDROP\b|\bTRUNCATE\b|\bDELETE\b|\bUPDATE\b|ALTER COLUMN/i);
    }
  });

  it.each([
    'incident_no NVARCHAR(20) NULL', 'status NVARCHAR(20) NULL', 'severity NVARCHAR(10) NULL',
    'accident_at DATETIME2 NULL', 'notified_at DATETIME2 NULL', 'report_filed_at DATETIME2 NULL',
    'claim_submitted_at DATETIME2 NULL', 'surveyor_at DATETIME2 NULL', 'repair_approved_at DATETIME2 NULL',
    'vehicle_returned_at DATETIME2 NULL', 'cleared_at DATETIME2 NULL', 'insurer NVARCHAR(200) NULL',
    'policy_no NVARCHAR(100) NULL', 'coverage NVARCHAR(20) NULL', 'claiming NVARCHAR(20) NULL',
    'claim_status NVARCHAR(20) NULL', 'claim_outcome NVARCHAR(10) NULL', 'dispute_reason NVARCHAR(1000) NULL',
    'rental_agreement_no NVARCHAR(50) NULL', 'driver_name NVARCHAR(200) NULL', 'customer_id NVARCHAR(100) NULL',
    'workshop_job_id NVARCHAR(100) NULL',
  ])('adds fc_accident_cases.%s behind a COL_LENGTH guard', (column) => {
    const name = column.split(' ')[0];
    const stmt = find(`ALTER TABLE fc_accident_cases ADD ${column}`);
    expect(stmt).toContain(`COL_LENGTH('fc_accident_cases', '${name}') IS NULL`);
  });

  it('incident numbers are unique, legacy NULLs exempt', () => {
    const idx = find('UX_fc_accident_cases_incident_no ON');
    expect(idx).toContain('CREATE UNIQUE INDEX');
    expect(idx).toContain('WHERE incident_no IS NOT NULL');
  });

  it.each([
    ['CK_fc_accident_cases_status', ACCIDENT_STATUSES],
    ['CK_fc_accident_cases_severity', SEVERITIES],
    ['CK_fc_accident_cases_coverage', COVERAGES],
    ['CK_fc_accident_cases_claiming', CLAIMING],
    ['CK_fc_accident_cases_claim_status', CLAIM_STATUSES],
    ['CK_fc_accident_cases_claim_outcome', CLAIM_OUTCOMES],
    ['CK_fc_accident_costs_type', COST_TYPES],
    ['CK_fc_accident_costs_claim', COST_CLAIM_TYPES],
    ['CK_fc_accident_costs_payer', COST_PAYERS],
    ['CK_fc_accident_reports_status', REPORT_STATUSES],
    ['CK_fc_accident_events_kind', EVENT_KINDS],
    ['CK_fc_accident_attachments_kind', ATTACHMENT_KINDS],
  ])('%s lists every vocabulary value', (name, values) => {
    const check = checkOf(name);
    expect(check).not.toBe('');
    for (const v of values) expect(check).toContain(`'${v}'`);
  });

  it('legacy-row columns allow NULL in their CHECKs', () => {
    expect(checkOf('CK_fc_accident_cases_status')).toContain('status IS NULL OR');
    expect(checkOf('CK_fc_accident_cases_severity')).toContain('severity IS NULL OR');
  });

  it('money is DECIMAL(12,2) and never negative', () => {
    const costs = find('CREATE TABLE fc_accident_costs');
    expect(costs).toContain('amount DECIMAL(12,2) NOT NULL');
    expect(costs).toContain('CHECK (amount >= 0)');
  });

  it('child tables reference the case with a matching key type', () => {
    for (const t of ['fc_accident_costs', 'fc_accident_reports', 'fc_accident_events', 'fc_accident_attachments']) {
      const stmt = find(`CREATE TABLE ${t}`);
      expect(stmt).toContain('case_id NVARCHAR(100) NOT NULL');
      expect(stmt).toContain('REFERENCES fc_accident_cases(id)');
    }
  });

  it('reports keep NRIC encrypted, JSON valid, files under /uploads/ and offline-idempotent', () => {
    const r = find('CREATE TABLE fc_accident_reports');
    expect(r).toContain('driver_nric_enc VARBINARY(256) NULL');
    expect(r).toContain('nric_key_id VARCHAR(20) NULL');
    expect(r).toContain('ISJSON(form_data) = 1');
    expect(r).toMatch(/sketch_url IS NULL OR sketch_url LIKE '\/uploads\/%'/);
    expect(r).toMatch(/pdf_url IS NULL OR pdf_url LIKE '\/uploads\/%'/);
    expect(find('UX_fc_accident_reports_client ON')).toContain('WHERE client_report_id IS NOT NULL');
  });

  it('attachments: a file under /uploads/ or a link, never neither', () => {
    const a = find('CREATE TABLE fc_accident_attachments');
    expect(a).toMatch(/url IS NULL OR url LIKE '\/uploads\/%'/);
    expect(a).toContain('url IS NOT NULL OR link_url IS NOT NULL');
    expect(a).toContain('REFERENCES fc_accident_reports(id)');
  });

  it('events avoid the reserved words from / to', () => {
    const e = find('CREATE TABLE fc_accident_events');
    expect(e).toContain('from_value NVARCHAR(200) NULL');
    expect(e).toContain('to_value NVARCHAR(200) NULL');
    expect(find('IX_fc_accident_events_case ON')).toContain('(case_id, at)');
  });

  it('incident counter is keyed per year', () => {
    const c = find('CREATE TABLE fc_accident_incident_counters');
    expect(c).toContain('yr SMALLINT NOT NULL PRIMARY KEY');
    expect(c).toContain('last_no INT NOT NULL');
  });
});

describe('hasAccidentManagementSchema', () => {
  beforeEach(() => resetAccidentManagementSchemaCache());

  it('false (and warns once) while the migration has not run', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { exec: e } = exec(0);
    expect(await hasAccidentManagementSchema(e as never)).toBe(false);
    expect(await hasAccidentManagementSchema(e as never)).toBe(false);
    expect(err).toHaveBeenCalledTimes(1);
    err.mockRestore();
  });

  it('true is cached', async () => {
    const { exec: e, query } = exec(1);
    expect(await hasAccidentManagementSchema(e as never)).toBe(true);
    expect(await hasAccidentManagementSchema(e as never)).toBe(true);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('probes every table, the last added column and the last index', async () => {
    const { exec: e, query } = exec(1);
    await hasAccidentManagementSchema(e as never);
    const probe = query.mock.calls[0][0] as string;
    for (const t of ['fc_accident_costs', 'fc_accident_reports', 'fc_accident_events', 'fc_accident_attachments', 'fc_accident_incident_counters']) {
      expect(probe).toContain(`OBJECT_ID('${t}')`);
    }
    expect(probe).toContain("COL_LENGTH('fc_accident_cases', 'workshop_job_id')");
    expect(probe).toContain('IX_fc_accident_attachments_case');
  });
});
