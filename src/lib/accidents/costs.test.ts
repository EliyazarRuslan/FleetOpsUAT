import { describe, expect, it } from 'vitest';
import { costInputSchema, costPatchSchema, legacyExcessLines, parseMoney } from './costs';

describe('parseMoney', () => {
  it.each([
    ['450', '450.00'], ['$1,234.5', '1234.50'], [' 12.34 ', '12.34'], [0, '0.00'], [99.999, null],
    ['MUTUAL SETTLEMENT $450 - BILLED ON 7/7/2026', null], ['-5', null], ['', null], ['1e3', null],
    ['10000000000', null], ['9999999999.99', '9999999999.99'],
  ])('%j → %j', (input, out) => expect(parseMoney(input as string | number)).toBe(out));
});

describe('costInputSchema', () => {
  const ok = { costType: 'REPAIR', claimType: 'OD', payer: 'INSURER', amount: '1,200.50' };

  it('normalises the amount to a DECIMAL(12,2) SGD string', () => {
    expect(costInputSchema.parse(ok).amount).toBe('1200.50');
    expect(costInputSchema.parse({ ...ok, amount: 80 }).amount).toBe('80.00');
  });

  it('rejects unknown enums, negative / over-precise amounts and extra keys', () => {
    expect(costInputSchema.safeParse({ ...ok, costType: 'BRIBE' }).success).toBe(false);
    expect(costInputSchema.safeParse({ ...ok, payer: 'ME' }).success).toBe(false);
    expect(costInputSchema.safeParse({ ...ok, amount: '-1' }).success).toBe(false);
    expect(costInputSchema.safeParse({ ...ok, amount: '1.005' }).success).toBe(false);
    expect(costInputSchema.safeParse({ ...ok, caseId: 'x' }).success).toBe(false);
  });

  it('bounds the free text', () => {
    expect(costInputSchema.safeParse({ ...ok, note: 'x'.repeat(501) }).success).toBe(false);
    expect(costInputSchema.parse({ ...ok, invoiceNo: ' INV-1 ' }).invoiceNo).toBe('INV-1');
  });

  it('patch accepts any subset but not nothing', () => {
    expect(costPatchSchema.safeParse({ amount: '5' }).success).toBe(true);
    expect(costPatchSchema.safeParse({}).success).toBe(false);
  });
});

describe('legacyExcessLines', () => {
  it('lists the old excess columns, with an amount only when the text is a plain number', () => {
    const lines = legacyExcessLines({
      excess_amount: 'MUTUAL SETTLEMENT $450 - BILLED ON 7/7/2026',
      tm_excess: '$500',
      customer_od_excess: null,
      windscreen_excess: 120,
      malaysia_excess: null,
    });
    expect(lines).toEqual([
      { column: 'excess_amount', label: 'Excess (legacy)', text: 'MUTUAL SETTLEMENT $450 - BILLED ON 7/7/2026', amount: null },
      { column: 'tm_excess', label: 'TM excess', text: '$500', amount: '500.00' },
      { column: 'windscreen_excess', label: 'Windscreen excess', text: '120', amount: '120.00' },
    ]);
  });
});
