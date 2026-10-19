import { describe, it, expect, vi } from 'vitest';

const m = vi.hoisted(() => ({ query: vi.fn(), inputs: {} as Record<string, unknown> }));
vi.mock('@/lib/db', () => {
  const request = () => {
    const r = { input: (n: string, _t: unknown, v: unknown) => { m.inputs[n] = v; return r; }, query: m.query };
    return r;
  };
  return { getReadPool: vi.fn(async () => ({ request })), sql: { Int: 'Int' } };
});

import { STAFF_QUOTATION_SQL, getStaffQuotation, toStaffQuotation } from './staffQuotation';

const header = {
  id: 5, quotation_ref: 'QT-5', kind: 'supplementary', status: 'approved', revision: 3,
  subtotal: '100.00', tax_amount: '9.00', total_amount: '109.00', vendor_id: ' vnd_1 ',
  issued_at: new Date('2026-10-18T02:00:00Z'), vehicle_number: 'SGP1A', vehicle_model: null,
  customer_name: ' Acme ', vendor_name: 'Ace', job_ref: 'J-1',
};
const item = { id: 1, item_type: 'material', description: 'Pad', quantity: 1, unit_price: 100, total_price: 100, markup_factor: 1.3, customer_unit_price: 130, customer_total: 130 };

describe('staffQuotation', () => {
  it('maps the header and staff pricing', () => {
    const q = toStaffQuotation(header, [item])!;
    expect(q).toMatchObject({
      id: 5, ref: 'QT-5', kind: 'SUPPLEMENTARY', status: 'APPROVED', revision: 3, issuedAt: '2026-10-18T02:00:00.000Z',
      vendorId: 'vnd_1', vendorName: 'Ace', plate: 'SGP1A', model: null, customerName: 'Acme', jobRef: 'J-1',
    });
    expect(q.pricing.customerTotals).toEqual({ subtotal: 130, taxAmount: 11.7, totalAmount: 141.7 });
  });
  it('null when missing', () => {
    expect(toStaffQuotation(undefined, [])).toBeNull();
  });
  it('one round-trip by id', async () => {
    m.query.mockResolvedValue({ recordsets: [[header], [item]] });
    expect((await getStaffQuotation(5))?.id).toBe(5);
    expect(m.query).toHaveBeenCalledTimes(1);
    expect(m.query).toHaveBeenCalledWith(STAFF_QUOTATION_SQL);
    expect(m.inputs).toEqual({ id: 5 });
  });
});
