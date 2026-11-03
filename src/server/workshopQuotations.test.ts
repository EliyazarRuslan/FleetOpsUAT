import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ query: vi.fn(), ready: vi.fn() }));
vi.mock('@/lib/db', () => {
  const request = () => {
    const r = { input: () => r, query: m.query };
    return r;
  };
  return { getPool: vi.fn(async () => ({ request })), getReadPool: vi.fn(), sql: { Int: 'Int', NVarChar: () => 'NVarChar' } };
});
vi.mock('@/server/vendorPortal/schema', () => ({ hasVendorPortalSchema: m.ready }));

import { getQuotationById, listQuotationsForJob } from './workshopQuotations';

const ROW = { id: 9, quotation_ref: 'Q-9', subtotal: 100, tax_amount: 9, total_amount: 109, status: 'PENDING' };
const sqlOf = (i: number) => String(m.query.mock.calls[i][0]);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('QuotationDto.revision', () => {
  it('selects q.revision when the vendor-portal schema is present', async () => {
    m.ready.mockResolvedValue(true);
    m.query.mockResolvedValueOnce({ recordset: [{ ...ROW, revision: 3 }] }).mockResolvedValueOnce({ recordset: [] });
    const dto = await getQuotationById(9);
    expect(sqlOf(0)).toMatch(/q\.revision/);
    expect(dto?.revision).toBe(3);
  });

  it('selects NULL (no missing-column error) on a DB without the vendor-portal schema', async () => {
    m.ready.mockResolvedValue(false);
    m.query.mockResolvedValueOnce({ recordset: [{ ...ROW, revision: null }] }).mockResolvedValueOnce({ recordset: [] });
    const dto = await getQuotationById(9);
    expect(sqlOf(0)).toMatch(/CAST\(NULL AS INT\) AS revision/);
    expect(sqlOf(0)).not.toMatch(/q\.revision/);
    expect(dto?.revision).toBeNull();
  });

  it('carries the revision on the job list too', async () => {
    m.ready.mockResolvedValue(true);
    m.query.mockResolvedValueOnce({ recordset: [{ ...ROW, revision: 2 }] }).mockResolvedValueOnce({ recordset: [] });
    const [dto] = await listQuotationsForJob('wj-1');
    expect(sqlOf(0)).toMatch(/q\.revision/);
    expect(dto.revision).toBe(2);
  });
});
