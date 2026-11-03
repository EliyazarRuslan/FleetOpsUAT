import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ query: vi.fn(), schema: vi.fn(), inputs: {} as Record<string, unknown> }));
vi.mock('@/lib/db', () => {
  const request = () => {
    const r = { input: (n: string, _t: unknown, v: unknown) => { m.inputs[n] = v; return r; }, query: m.query };
    return r;
  };
  return { getReadPool: vi.fn(async () => ({ request })), sql: { Int: 'Int' } };
});
vi.mock('./schema', () => ({ hasVendorPortalSchema: m.schema }));

import { VENDOR_NOT_SET_SQL, listVendorNotSet } from './vendorNotSet';

beforeEach(() => {
  m.query.mockReset();
  m.schema.mockReset().mockResolvedValue(true);
  m.inputs = {};
});

describe('listVendorNotSet', () => {
  it('maps rows and bounds the query', async () => {
    m.query.mockResolvedValue({ recordset: [
      { id: 'wj1', vehicle_number: ' SGP1A ', workshop_name: 'abc motor', checked_in_at: new Date('2026-10-19T01:00:00Z') },
      { id: 'wj2', vehicle_number: null, workshop_name: '', checked_in_at: null },
    ] });
    expect(await listVendorNotSet()).toEqual([
      { workshopJobId: 'wj1', vehicleNumber: 'SGP1A', workshopName: 'abc motor', checkedInAt: '2026-10-19T01:00:00.000Z' },
      { workshopJobId: 'wj2', vehicleNumber: null, workshopName: null, checkedInAt: null },
    ]);
    expect(m.inputs).toEqual({ limit: 100 });
  });
  it('[] without the schema, no query', async () => {
    m.schema.mockResolvedValue(false);
    expect(await listVendorNotSet()).toEqual([]);
    expect(m.query).not.toHaveBeenCalled();
  });
  it('only vendor-less, planner-linked, open jobs with no quotation, newest first', () => {
    expect(VENDOR_NOT_SET_SQL).toContain('wj.vendor_id IS NULL');
    expect(VENDOR_NOT_SET_SQL).toContain('wj.job_id IS NOT NULL');
    expect(VENDOR_NOT_SET_SQL).toContain("NOT IN ('COMPLETED', 'CANCELLED')");
    expect(VENDOR_NOT_SET_SQL).toContain('NOT EXISTS (SELECT 1 FROM quotations q WHERE q.workshop_job_id = wj.id)');
    expect(VENDOR_NOT_SET_SQL).toContain('ORDER BY wj.checked_in_at DESC');
    expect(VENDOR_NOT_SET_SQL).toContain('TOP (@limit)');
  });
});
