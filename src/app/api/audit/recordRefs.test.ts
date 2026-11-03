import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ sql: { NVarChar: () => 'NVarChar' } }));

import { auditRecordHref, idsByTable, recordLabel, refKey, resolveRecordRefs } from './recordRefs';

describe('recordLabel', () => {
  it('joins plate and reference', () => {
    expect(recordLabel({ plate: 'SGX1234A', ref: 'Q-1' })).toBe('SGX1234A · Q-1');
  });
  it('falls back to whichever half exists', () => {
    expect(recordLabel({ plate: 'SGX1234A', ref: null })).toBe('SGX1234A');
    expect(recordLabel({ plate: null, ref: 'BILL-9' })).toBe('BILL-9');
    expect(recordLabel(undefined)).toBeNull();
  });
});

describe('auditRecordHref', () => {
  it('links users to their user page', () => {
    expect(auditRecordHref('users', '12')).toBe('/settings/users/12');
  });
  it('links permission tables to their settings section', () => {
    expect(auditRecordHref('fc_field_permissions', 'cce::detailing')).toBe('/settings?section=access-control');
    expect(auditRecordHref('fc_form_field_rules', 'x')).toBe('/settings?section=required-fields');
  });
  it('links plate-keyed tables straight to vehicle history', () => {
    expect(auditRecordHref('fc_fleet_listing', 'FBQ7614U')).toBe('/vehicle-history?vehicle=FBQ7614U');
  });
  it('links resolved plates to vehicle history', () => {
    expect(auditRecordHref('fc_detailing_jobs', 'cm1', { plate: 'SGX 1 A', ref: null })).toBe('/vehicle-history?vehicle=SGX+1+A');
  });
  it('returns null when nothing is linkable', () => {
    expect(auditRecordHref('fc_customer_bills', '3', { plate: null, ref: 'B-3' })).toBeNull();
    expect(auditRecordHref(null, 'x')).toBeNull();
    expect(auditRecordHref('users', null)).toBeNull();
  });
});

describe('idsByTable', () => {
  it('groups distinct ids per known table and skips unknown / plate-keyed tables', () => {
    const groups = idsByTable([
      { record_table: 'fc_detailing_jobs', record_id: 'a' },
      { record_table: 'fc_detailing_jobs', record_id: 'a' },
      { record_table: 'fc_detailing_jobs', record_id: 'b' },
      { record_table: 'fc_fleet_listing', record_id: 'SGX1A' },
      { record_table: 'mystery', record_id: 'z' },
      { record_table: 'users', record_id: null },
    ]);
    expect([...groups]).toEqual([['fc_detailing_jobs', ['a', 'b']]]);
  });
});

describe('resolveRecordRefs', () => {
  function fakePool(recordset: unknown[], fail = false) {
    const inputs: Array<[string, unknown]> = [];
    const queries: string[] = [];
    const req = {
      input: vi.fn((name: string, _t: unknown, value: unknown) => { inputs.push([name, value]); return req; }),
      query: vi.fn(async (q: string) => { queries.push(q); if (fail) throw new Error('boom'); return { recordset }; }),
    };
    return { pool: { request: () => req } as never, inputs, queries };
  }

  it('binds every id as a parameter and maps results by table + id', async () => {
    const { pool, inputs, queries } = fakePool([{ rid: 'a', plate: ' SGX1A ', ref: null }]);
    const refs = await resolveRecordRefs(pool, [{ record_table: 'fc_detailing_jobs', record_id: "a'; DROP" }, { record_table: 'fc_detailing_jobs', record_id: 'a' }]);
    expect(inputs.map(([, v]) => v)).toEqual(["a'; DROP", 'a']);
    expect(queries[0]).toContain('IN (@r0, @r1)');
    expect(queries[0]).not.toContain('DROP');
    expect(refs.get(refKey('fc_detailing_jobs', 'a'))).toEqual({ plate: 'SGX1A', ref: null });
  });

  it('labels plate-keyed tables without a query', async () => {
    const { pool, queries } = fakePool([]);
    const refs = await resolveRecordRefs(pool, [{ record_table: 'fc_fleet_listing', record_id: 'FBQ7614U' }]);
    expect(queries).toHaveLength(0);
    expect(refs.get(refKey('fc_fleet_listing', 'FBQ7614U'))).toEqual({ plate: 'FBQ7614U', ref: null });
  });

  it('survives a failed lookup with no labels', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { pool } = fakePool([], true);
    const refs = await resolveRecordRefs(pool, [{ record_table: 'quotations', record_id: '1' }]);
    expect(refs.size).toBe(0);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
