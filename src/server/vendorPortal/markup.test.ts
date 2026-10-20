import { describe, it, expect, vi, beforeEach } from 'vitest';

type Rows = Record<string, unknown>[];

const m = vi.hoisted(() => ({
  calls: [] as { sql: string; inputs: Record<string, unknown> }[],
  order: [] as string[],
  quote: null as Record<string, unknown> | null,
  items: [] as Record<string, unknown>[],
  audit: vi.fn(async () => {}),
}));

vi.mock('@/lib/db', () => {
  class Request {
    inputs: Record<string, unknown> = {};
    input(name: string, _t: unknown, v: unknown) { this.inputs[name] = v; return this; }
    async query(q: string): Promise<{ recordset: Rows; rowsAffected: number[] }> {
      m.calls.push({ sql: q, inputs: this.inputs });
      if (q.includes('FROM quotations WITH (UPDLOCK')) return { recordset: m.quote ? [m.quote] : [], rowsAffected: [0] };
      if (q.includes('FROM quotation_items')) return { recordset: m.items, rowsAffected: [0] };
      return { recordset: [], rowsAffected: [1] };
    }
  }
  class Transaction {
    async begin() { m.order.push('begin'); }
    async commit() { m.order.push('commit'); }
    async rollback() { m.order.push('rollback'); }
  }
  const t = (name: string) => (...a: unknown[]) => ({ name, a });
  return {
    getPool: vi.fn(async () => ({})),
    sql: { Request, Transaction, Int: t('Int'), Decimal: t('Decimal') },
  };
});
vi.mock('@/server/audit', () => ({ logActionAudit: m.audit }));

import { MARKUP_MSG, MarkupError, setQuotationMarkup } from './markup';

const user = { userId: 7, email: 'cce@gb.com', role: 'cce', roles: ['cce'], branchId: null } as never;

const item = (o: Record<string, unknown>) => ({
  item_type: 'material', description: 'Brake pad', quantity: 1, unit_price: 10, total_price: 10,
  markup_factor: null, customer_unit_price: null, customer_total: null, sort_order: 1, ...o,
});

beforeEach(() => {
  m.calls = [];
  m.order = [];
  m.audit.mockClear();
  m.quote = { id: 5, quotation_ref: 'QT-5', vendor_id: 'vnd_1', status: 'PENDING', subtotal: 320.1, tax_amount: 28.81, total_amount: 348.91 };
  m.items = [
    item({ id: 11, quantity: 3, unit_price: 10.03, total_price: 30.09 }),
    item({ id: 12, item_type: 'labor', description: 'Labour', quantity: 1.5, unit_price: 193.34, total_price: 290.01, markup_factor: 1.3, customer_unit_price: 251.34, customer_total: 377.01, sort_order: 2 }),
  ];
});

async function errorOf(p: Promise<unknown>): Promise<MarkupError> {
  try {
    await p;
  } catch (e) {
    return e as MarkupError;
  }
  throw new Error('expected a MarkupError');
}

describe('setQuotationMarkup', () => {
  it('locks the quotation row first, then reads items and writes one UPDATE', async () => {
    await setQuotationMarkup(user, 5, [{ itemId: 11, factor: 1.5 }]);
    expect(m.calls[0].sql).toContain('WITH (UPDLOCK, ROWLOCK)');
    expect(m.calls[1].sql).toContain('FROM quotation_items');
    expect(m.calls[2].sql).toContain('UPDATE qi');
    expect(m.calls[2].sql).toContain('WHERE qi.quotation_id = @id');
    expect(m.calls).toHaveLength(3);
    expect(m.order).toEqual(['begin', 'commit']);
  });

  it('computes customer prices server-side from stored quantity × unit price', async () => {
    const out = await setQuotationMarkup(user, 5, [{ itemId: 11, factor: 1.5 }, { itemId: 12, factor: 1.5 }]);
    const upd = m.calls[2].inputs;
    // 10.03 × 1.5 = 15.045 → 15.05; × 3 = 45.15
    expect(upd).toMatchObject({ id: 5, i0: 11, f0: 1.5, u0: 15.05, t0: 45.15 });
    // 193.34 × 1.5 = 290.01; × 1.5 = 435.015 → 435.02
    expect(upd).toMatchObject({ i1: 12, f1: 1.5, u1: 290.01, t1: 435.02 });
    expect(out.items.map((i) => [i.id, i.markupFactor, i.customerUnitPrice, i.customerTotal])).toEqual([
      [11, 1.5, 15.05, 45.15], [12, 1.5, 290.01, 435.02],
    ]);
    expect(out.vendorTotals).toEqual({ subtotal: 320.1, taxAmount: 28.81, totalAmount: 348.91 });
    expect(out.customerTotals).toEqual({ subtotal: 480.17, taxAmount: 43.22, totalAmount: 523.39 });
    expect(out.margin).toEqual({ amount: 160.07, percent: 50 });
  });

  it('keeps customer totals null while another line has no factor', async () => {
    m.items = [m.items[0], item({ id: 13, sort_order: 3 })];
    const out = await setQuotationMarkup(user, 5, [{ itemId: 11, factor: 1.3 }]);
    expect(out.customerTotals).toBeNull();
    expect(out.margin).toBeNull();
  });

  it('audits old → new factors after commit', async () => {
    await setQuotationMarkup(user, 5, [{ itemId: 11, factor: 1.3 }, { itemId: 12, factor: 1.5 }]);
    expect(m.audit).toHaveBeenCalledTimes(1);
    const [actor, entry] = m.audit.mock.calls[0] as unknown as [unknown, Record<string, string>];
    expect(actor).toBe(user);
    expect(entry).toMatchObject({ action: 'UPDATE', module: 'workshop', recordTable: 'quotations', recordId: '5', fieldName: 'markup_factor' });
    expect(JSON.parse(entry.oldValue)).toEqual({ 11: null, 12: 1.3 });
    expect(JSON.parse(entry.newValue)).toEqual({ 11: 1.3, 12: 1.5 });
    expect(entry.summary).toContain('QT-5');
  });

  it('404 when the quotation does not exist', async () => {
    m.quote = null;
    const e = await errorOf(setQuotationMarkup(user, 5, [{ itemId: 11, factor: 1.3 }]));
    expect([e.status, e.message]).toEqual([404, MARKUP_MSG.notFound]);
    expect(m.order).toEqual(['begin', 'rollback']);
  });

  it('409 for a non-vendor (legacy) quotation', async () => {
    m.quote = { ...m.quote, vendor_id: null };
    const e = await errorOf(setQuotationMarkup(user, 5, [{ itemId: 11, factor: 1.3 }]));
    expect([e.status, e.message]).toEqual([409, MARKUP_MSG.notVendor]);
  });

  it.each(['AWAITING_VENDOR', 'REJECTED', 'WITHDRAWN', 'draft'])('409 when status is %s', async (status) => {
    m.quote = { ...m.quote, status };
    const e = await errorOf(setQuotationMarkup(user, 5, [{ itemId: 11, factor: 1.3 }]));
    expect(e.status).toBe(409);
    expect(m.calls.some((c) => c.sql.includes('UPDATE qi'))).toBe(false);
  });

  it('accepts lower-case approved', async () => {
    m.quote = { ...m.quote, status: 'approved' };
    await expect(setQuotationMarkup(user, 5, [{ itemId: 11, factor: 1.3 }])).resolves.toBeTruthy();
  });

  it('400 when an item belongs to another quotation; nothing written, no audit', async () => {
    const e = await errorOf(setQuotationMarkup(user, 5, [{ itemId: 11, factor: 1.3 }, { itemId: 999, factor: 1.5 }]));
    expect([e.status, e.message]).toEqual([400, MARKUP_MSG.foreignItem]);
    expect(m.calls.some((c) => c.sql.includes('UPDATE qi'))).toBe(false);
    expect(m.audit).not.toHaveBeenCalled();
  });

  it('400 when a customer line total would overflow DECIMAL(12,2); nothing written', async () => {
    m.items = [item({ id: 11, quantity: 99_999, unit_price: 9_999_999.99, total_price: 0 })];
    const e = await errorOf(setQuotationMarkup(user, 5, [{ itemId: 11, factor: 1.5 }]));
    expect([e.status, e.message]).toEqual([400, 'Line total too large']);
    expect(m.calls.some((c) => c.sql.includes('UPDATE qi'))).toBe(false);
  });

  it('400 when the customer quote total would overflow; nothing written', async () => {
    m.items = Array.from({ length: 3 }, (_, i) => item({ id: 11 + i, quantity: 1000, unit_price: 3_000_000, total_price: 0 }));
    const e = await errorOf(setQuotationMarkup(user, 5, [11, 12, 13].map((itemId) => ({ itemId, factor: 1.5 as const }))));
    expect([e.status, e.message]).toEqual([400, 'Quote total too large']);
    expect(m.calls.some((c) => c.sql.includes('UPDATE qi'))).toBe(false);
  });
});
