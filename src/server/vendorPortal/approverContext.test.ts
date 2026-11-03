import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  query: vi.fn(),
  inputs: {} as Record<string, unknown>,
}));

vi.mock('@/lib/db', () => {
  const request = () => {
    const r = {
      input: (name: string, _t: unknown, v: unknown) => { m.inputs[name] = v; return r; },
      query: m.query,
    };
    return r;
  };
  return { getReadPool: vi.fn(async () => ({ request })), sql: { Int: 'Int' } };
});

import { CONTEXT_SQL, buildApproverContext, getApproverContext, latestDiff, statsOf, thresholdMeter } from './approverContext';

type Row = Record<string, unknown>;

const header = (o: Row = {}): Row => ({
  id: 5, quotation_ref: 'QT-5', kind: 'ORIGINAL', status: 'pending', revision: 1,
  subtotal: '640.00', tax_amount: '57.60', total_amount: '697.60', vendor_id: 'vnd_1',
  submitted_at: new Date('2026-10-18T02:00:00Z'), vehicle_number: ' SGP1234A ', vehicle_model: 'Corolla',
  customer_name: 'Acme Pte Ltd', vendor_name: 'Ace Motors', workshop_scopes: null,
  photo_urls: JSON.stringify(['/uploads/a.jpg', '/api/uploads/b.png', 'https://evil.example/x.jpg', '/uploads/v.pdf']),
  ...o,
});
const items: Row[] = [
  { id: 11, item_type: 'material', description: 'Pad', quantity: 2, unit_price: 200, total_price: 400, markup_factor: 1.5, customer_unit_price: 300, customer_total: 600, sort_order: 1 },
  { id: 12, item_type: 'labor', description: 'Labour', quantity: 2, unit_price: 120, total_price: 240, markup_factor: null, customer_unit_price: null, customer_total: null, sort_order: 2 },
];
const snap = (revision: number, lines: Row[], subtotal: number): Row => ({
  revision, snapshot_json: JSON.stringify({ lines, subtotal, taxAmount: 0, totalAmount: 0, notes: null }),
});
const counts: Row = { quotes: 10, approved: 6, rejected: 2 };

function sets(o: { header?: Row | null; snapshots?: Row[]; approvedOther?: number; counts?: Row; submit?: Row[]; ready?: Row[] } = {}): Row[][] {
  return [
    o.header === null ? [] : [o.header ?? header()],
    items,
    o.snapshots ?? [],
    [{ approved_other: o.approvedOther ?? 0 }],
    [o.counts ?? counts],
    o.submit ?? [{ median_hours: 5.25 }],
    o.ready ?? [{ median_hours: 49.96 }],
  ];
}

beforeEach(() => {
  m.query.mockReset();
  m.inputs = {};
});

describe('buildApproverContext — shape', () => {
  it('maps quotation, staff pricing, vehicle, customer, vendor stats and photos', () => {
    const ctx = buildApproverContext(sets())!;
    expect(ctx.quotation).toMatchObject({ id: 5, ref: 'QT-5', kind: 'ORIGINAL', status: 'PENDING', revision: 1, submittedAt: '2026-10-18T02:00:00.000Z' });
    expect(ctx.quotation.pricing.items.map((i) => [i.id, i.markupFactor, i.customerTotal])).toEqual([[11, 1.5, 600], [12, null, null]]);
    expect(ctx.quotation.pricing.vendorTotals).toEqual({ subtotal: 640, taxAmount: 57.6, totalAmount: 697.6 });
    expect(ctx.quotation.pricing.customerTotals).toBeNull();
    expect(ctx.vehicle).toEqual({ plate: 'SGP1234A', model: 'Corolla' });
    expect(ctx.customerName).toBe('Acme Pte Ltd');
    expect(ctx.vendor).toEqual({
      id: 'vnd_1', name: 'Ace Motors',
      stats90d: { quotes: 10, approvalRate: 0.75, medianHoursToSubmit: 5.3, medianHoursToReadyReturn: 50 },
    });
    expect(ctx.photos).toEqual(['/uploads/a.jpg', '/api/uploads/b.png']);
  });

  it('null when the quotation does not exist', () => {
    expect(buildApproverContext(sets({ header: null }))).toBeNull();
    expect(buildApproverContext([])).toBeNull();
  });

  it('vendor null for a non-vendor quotation', () => {
    expect(buildApproverContext(sets({ header: header({ vendor_id: null }) }))!.vendor).toBeNull();
  });
});

describe('statsOf', () => {
  it('approval rate null when nothing decided; medians null when no rows', () => {
    expect(statsOf({ quotes: 3, approved: 0, rejected: 0 }, undefined, { median_hours: null })).toEqual({
      quotes: 3, approvalRate: null, medianHoursToSubmit: null, medianHoursToReadyReturn: null,
    });
  });
  it('no counts row at all → zeros', () => {
    expect(statsOf(undefined, undefined, undefined).quotes).toBe(0);
  });
});

describe('threshold meter', () => {
  it('ORIGINAL compares only its own subtotal', () => {
    expect(thresholdMeter('ORIGINAL', 640, 900)).toEqual({
      kind: 'ORIGINAL', approvedSubtotalOnJob: 900, thisSubtotal: 640, basis: 640,
      threshold: 1000, processKey: 'GB_QUOTA', approver: 'CCE',
    });
  });
  it('SUPPLEMENTARY compares approved + this ($900 + $400 → Manager)', () => {
    expect(thresholdMeter('SUPPLEMENTARY', 400, 900)).toMatchObject({
      basis: 1300, processKey: 'GB_QUOTA_MGR', approver: 'Manager',
    });
  });
  it('exactly at the threshold stays with the CCE', () => {
    expect(thresholdMeter('ORIGINAL', 1000, 0).approver).toBe('CCE');
  });
  it('is wired from the header kind and other approved quotes', () => {
    const ctx = buildApproverContext(sets({ header: header({ kind: 'supplementary', subtotal: 400 }), approvedOther: 900 }))!;
    expect(ctx.quotation.kind).toBe('SUPPLEMENTARY');
    expect(ctx.threshold).toMatchObject({ basis: 1300, approver: 'Manager' });
    const orig = buildApproverContext(sets({ header: header({ subtotal: 400 }), approvedOther: 900 }))!;
    expect(orig.threshold).toMatchObject({ basis: 400, approver: 'CCE' });
  });
});

describe('revision diff', () => {
  const pad = { itemType: 'material', description: 'Pad', quantity: 2, unitPrice: 180 };
  const padNew = { ...pad, unitPrice: 200 };
  const labour = { itemType: 'labor', description: 'Labour', quantity: 2, unitPrice: 120 };

  it('null for a first revision (one priced snapshot)', () => {
    expect(buildApproverContext(sets({ snapshots: [snap(2, [padNew], 400)] }))!.diff).toBeNull();
    expect(latestDiff([])).toBeNull();
  });

  it('present when revision > 1: newest vs previous', () => {
    const ctx = buildApproverContext(sets({
      header: header({ revision: 4 }),
      snapshots: [snap(4, [padNew, labour], 640), snap(2, [pad], 360)],
    }))!;
    expect(ctx.diff).toEqual({
      fromRevision: 2, toRevision: 4,
      added: [labour], removed: [],
      changed: [{ description: 'Pad', itemType: 'material', field: 'unitPrice', from: 180, to: 200 }],
      subtotalDelta: 280,
    });
  });

  it('null when a snapshot is unreadable', () => {
    expect(latestDiff([{ revision: 3, snapshot_json: '{bad' }, snap(2, [pad], 360)])).toBeNull();
  });
});

describe('getApproverContext', () => {
  it('one read-pool round-trip, parameterised by quotation id and window', async () => {
    m.query.mockResolvedValue({ recordsets: sets() });
    const ctx = await getApproverContext(5, { canSetMarkup: true });
    expect(m.query).toHaveBeenCalledTimes(1);
    expect(m.query).toHaveBeenCalledWith(CONTEXT_SQL);
    expect(m.inputs).toEqual({ id: 5, days: 90 });
    expect(ctx?.quotation.id).toBe(5);
  });

  it('SQL stays bounded: medians in SQL, revisions TOP 2, vendor-scoped stats', () => {
    expect(CONTEXT_SQL).toContain('PERCENTILE_CONT(0.5)');
    expect(CONTEXT_SQL).toContain('SELECT TOP 2 revision, snapshot_json');
    expect(CONTEXT_SQL).toMatch(/s\.vendor_id = @vendorId AND s\.submitted_at >= @since/);
    expect(CONTEXT_SQL).not.toMatch(/\$\{/);
  });
});

describe('markupNeedsAttention', () => {
  it('true while a vendor-quote line has no markup', () => {
    expect(buildApproverContext(sets())!.markupNeedsAttention).toBe(true);
  });
  it('false once every line is priced, and for non-vendor quotes', () => {
    const priced = items.map((i) => ({ ...i, markup_factor: 1.3, customer_unit_price: 1, customer_total: 1 }));
    const all = sets();
    all[1] = priced;
    expect(buildApproverContext(all)!.markupNeedsAttention).toBe(false);
    expect(buildApproverContext(sets({ header: header({ vendor_id: null }) }))!.markupNeedsAttention).toBe(false);
  });
});

describe('customer pricing access', () => {
  const priced = () => {
    const all = sets();
    all[1] = items.map((i) => ({ ...i, markup_factor: 1.5, customer_unit_price: 300, customer_total: 600 }));
    return all;
  };
  it('with access: markup, customer prices and margin are present', () => {
    const ctx = buildApproverContext(priced(), { canSetMarkup: true })!;
    expect(ctx.canSetMarkup).toBe(true);
    expect(ctx.quotation.pricing.customerTotals).not.toBeNull();
    expect(ctx.quotation.pricing.margin).not.toBeNull();
  });
  it('without access: only vendor prices — markup, customer prices and margin are null', () => {
    const ctx = buildApproverContext(priced(), { canSetMarkup: false })!;
    expect(ctx.canSetMarkup).toBe(false);
    expect(ctx.markupNeedsAttention).toBe(false);
    expect(ctx.quotation.pricing.customerTotals).toBeNull();
    expect(ctx.quotation.pricing.margin).toBeNull();
    for (const i of ctx.quotation.pricing.items) {
      expect([i.markupFactor, i.customerUnitPrice, i.customerTotal]).toEqual([null, null, null]);
      expect(i.unitPrice).toBeGreaterThan(0);
    }
    expect(ctx.quotation.pricing.vendorTotals.subtotal).toBe(640);
  });
});
