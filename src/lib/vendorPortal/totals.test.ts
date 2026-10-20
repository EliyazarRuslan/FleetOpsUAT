import { describe, expect, it } from 'vitest';
import { LINE_TYPES, LINE_TYPE_LABELS, MAX_LINES, MAX_MONEY, priceLines, vendorLineSchema, vendorLinesSchema, type VendorLine } from './totals';

const line = (o: Partial<VendorLine> = {}): VendorLine => ({
  itemType: 'material',
  description: 'Brake pad',
  quantity: 1,
  unitPrice: 10,
  ...o,
});

describe('priceLines', () => {
  it('rounds half-up to cents (1.005 x 3)', () => {
    const r = priceLines([line({ quantity: 3, unitPrice: 1.005 })]);
    expect(r.lines[0].totalPrice).toBe(3.02);
  });

  it('rounds schema-valid half-cent products up (1.5 x 0.01)', () => {
    expect(priceLines([line({ quantity: 1.5, unitPrice: 0.01 })]).lines[0].totalPrice).toBe(0.02);
  });

  it('computes exact subtotal, GST and total', () => {
    const r = priceLines([
      line({ quantity: 2, unitPrice: 120.5 }),
      line({ itemType: 'labor', description: 'Labour', quantity: 1.5, unitPrice: 80 }),
      line({ itemType: 'other', description: 'Misc', quantity: 1, unitPrice: 35.25 }),
    ]);
    expect(r.lines.map((l) => l.totalPrice)).toEqual([241, 120, 35.25]);
    expect(r.lines.map((l) => l.sortOrder)).toEqual([1, 2, 3]);
    expect(r.subtotal).toBe(396.25);
    expect(r.taxAmount).toBe(35.66);
    expect(r.totalAmount).toBe(431.91);
  });

  it('does not mutate input', () => {
    const input = [line()];
    const snapshot = structuredClone(input);
    priceLines(input);
    expect(input).toEqual(snapshot);
    expect(input[0]).not.toHaveProperty('totalPrice');
  });
});

describe('vendorLinesSchema', () => {
  it('accepts valid lines', () => {
    expect(vendorLinesSchema.safeParse([line({ quantity: 1.5 })]).success).toBe(true);
  });
  it('rejects 3-dp unit price', () => {
    expect(vendorLineSchema.safeParse(line({ unitPrice: 1.005 })).success).toBe(false);
  });
  it('rejects 3-dp quantity', () => {
    expect(vendorLineSchema.safeParse(line({ quantity: 1.001 })).success).toBe(false);
  });
  it('rejects negative price and non-positive quantity', () => {
    expect(vendorLineSchema.safeParse(line({ unitPrice: -1 })).success).toBe(false);
    expect(vendorLineSchema.safeParse(line({ quantity: 0 })).success).toBe(false);
  });
  it('rejects blank description', () => {
    expect(vendorLineSchema.safeParse(line({ description: '   ' })).success).toBe(false);
  });
  it('rejects 0 lines and too many lines', () => {
    expect(vendorLinesSchema.safeParse([]).success).toBe(false);
    expect(vendorLinesSchema.safeParse(Array.from({ length: MAX_LINES + 1 }, () => line())).success).toBe(false);
    expect(vendorLinesSchema.safeParse(Array.from({ length: MAX_LINES }, () => line())).success).toBe(true);
  });
});

describe('line types', () => {
  it('use the quotation_items.item_type DB vocabulary, with display labels', () => {
    expect(LINE_TYPES).toEqual(['material', 'labor', 'service', 'other']);
    expect(LINE_TYPE_LABELS).toEqual({ material: 'Part', labor: 'Labour', service: 'Service', other: 'Other' });
    expect(vendorLineSchema.safeParse(line({ itemType: 'service' })).success).toBe(true);
    expect(vendorLineSchema.safeParse({ ...line(), itemType: 'PART' }).success).toBe(false);
  });
});

describe('vendorLineSchema — control characters', () => {
  it('turns C0 / DEL / C1 controls into spaces and trims', () => {
    const parsed = vendorLineSchema.parse({ itemType: 'material', description: '\u0085Brake\u007fpad\u009b\n', quantity: 1, unitPrice: 1 });
    expect(parsed.description).toBe('Brake pad');
  });
  it('a description of only control characters is rejected', () => {
    expect(vendorLineSchema.safeParse({ itemType: 'material', description: '\u0085\u0000', quantity: 1, unitPrice: 1 }).success).toBe(false);
  });
  it('keeps emoji and CJK (the PDF layer transliterates them)', () => {
    expect(vendorLineSchema.parse({ itemType: 'other', description: '刹车片 🔧', quantity: 1, unitPrice: 1 }).description).toBe('刹车片 🔧');
  });
});

describe('DECIMAL(12,2) caps', () => {
  it('rejects a line whose total overflows', () => {
    const r = vendorLineSchema.safeParse(line({ quantity: 99_999, unitPrice: 9_999_999.99 }));
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toBe('Line total too large');
  });
  it('accepts a line exactly at the limit', () => {
    expect(vendorLineSchema.safeParse(line({ quantity: 1000, unitPrice: 9_999_999.99 })).success).toBe(true);
    expect(MAX_MONEY).toBe(9_999_999_999.99);
  });
  it('rejects a quote whose GST-inclusive total overflows', () => {
    const lines = Array.from({ length: 2 }, () => line({ quantity: 1000, unitPrice: 5_000_000 }));
    const r = vendorLinesSchema.safeParse(lines);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toBe('Quote total too large');
  });
});
