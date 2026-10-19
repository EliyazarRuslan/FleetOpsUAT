import { describe, expect, it } from 'vitest';
import { MAX_LINES, priceLines, vendorLineSchema, vendorLinesSchema, type VendorLine } from './totals';

const line = (o: Partial<VendorLine> = {}): VendorLine => ({
  itemType: 'PART',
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
      line({ itemType: 'LABOUR', description: 'Labour', quantity: 1.5, unitPrice: 80 }),
      line({ itemType: 'OTHER', description: 'Misc', quantity: 1, unitPrice: 35.25 }),
    ]);
    expect(r.lines.map((l) => l.totalPrice)).toEqual([241, 120, 35.25]);
    expect(r.lines.map((l) => l.sortOrder)).toEqual([1, 2, 3]);
    expect(r.subtotal).toBe(396.25);
    expect(r.taxAmount).toBe(35.66);
    expect(r.totalAmount).toBe(431.91);
  });

  it('does not mutate input', () => {
    const input = [line()];
    const snapshot = JSON.parse(JSON.stringify(input));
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
