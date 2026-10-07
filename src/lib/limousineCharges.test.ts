import { describe, expect, it } from 'vitest';
import { amountToCents, CANCELLATION_PERCENTS, cancellationCents, formatSgd, isChargeLineReady, totalCents } from './limousineCharges';

describe('limousine charges', () => {
  it('parses SGD amounts to integer cents', () => {
    expect(amountToCents('12')).toBe(1200);
    expect(amountToCents('12.5')).toBe(1250);
    expect(amountToCents('0.07')).toBe(7);
    expect(amountToCents(' 80.10 ')).toBe(8010);
    for (const bad of ['', '-5', '1.234', 'abc', '123456789']) expect(amountToCents(bad)).toBeNull();
  });
  it('totals without float error and skips invalid lines', () => {
    expect(totalCents([{ amount: '0.1' }, { amount: '0.2' }])).toBe(30);
    expect(totalCents([{ amount: '80' }, { amount: 'x' }, { amount: '12.50' }])).toBe(9250);
  });
  it('formats as S$ with thousands separators', () => {
    expect(formatSgd(123450)).toBe('S$1,234.50');
    expect(formatSgd(7)).toBe('S$0.07');
  });
  it('bills 0%, 50% or 100% of the charges on a cancelled job, to the cent', () => {
    expect(cancellationCents(152500, 0)).toBe(0);
    expect(cancellationCents(152500, 50)).toBe(76250);
    expect(cancellationCents(152500, 100)).toBe(152500);
    expect(cancellationCents(1999, 50)).toBe(1000); // 9.995 → S$10.00 (half up)
    expect(CANCELLATION_PERCENTS).toEqual([0, 50, 100]);
  });
  it('requires a description only for Other', () => {
    expect(isChargeLineReady({ chargeType: 'PARKING', description: '', amount: '5' })).toBe(true);
    expect(isChargeLineReady({ chargeType: 'OTHER', description: ' ', amount: '5' })).toBe(false);
    expect(isChargeLineReady({ chargeType: 'OTHER', description: 'Child seat', amount: '5' })).toBe(true);
    expect(isChargeLineReady({ chargeType: 'BASE_FARE', description: '', amount: '' })).toBe(false);
  });
});
