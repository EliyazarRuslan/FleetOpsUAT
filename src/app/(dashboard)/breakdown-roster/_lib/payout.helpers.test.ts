import { describe, expect, it } from 'vitest';
import { formatCurrency } from '@/lib/utils';
import type { PayoutRow, RosterAdjustment } from '@/lib/breakdownRoster/types';
import { adjustmentFormError, fmtSigned, groupAdjustments, missingDatesMessage, parseSignedAmount, payoutProjection, payoutTotals } from './payout.helpers';

const cell = (days: number, amount: number) => ({ days, amount });
const row = (userId: string, dutyAmount: number, adjustments: number): PayoutRow => ({
  userId,
  name: userId,
  cells: {
    1: { WEEKDAY: cell(5, 150), SAT: cell(1, 40), SUNPH: cell(0, 0) },
    2: { WEEKDAY: cell(2, 40), SAT: cell(0, 0), SUNPH: cell(1, 50) },
    3: { WEEKDAY: cell(0, 0), SAT: cell(0, 0), SUNPH: cell(0, 0) },
  },
  dutyAmount,
  adjustments,
  total: dutyAmount + adjustments,
  workingDays: { WEEKDAY: 7, SAT: 1, SUNPH: 1 },
});

describe('payoutTotals', () => {
  it('sums day counts and money with 2dp rounding', () => {
    const t = payoutTotals([row('a', 280.1, -10.05), row('b', 100.2, 0)]);
    expect(t.days[1].WEEKDAY).toBe(10);
    expect(t.days[2].SUNPH).toBe(2);
    expect(t.dutyAmount).toBe(380.3);
    expect(t.adjustments).toBe(-10.05);
    expect(t.total).toBe(370.25);
  });
});

describe('missingDatesMessage', () => {
  it('handles singular, plural and truncation', () => {
    expect(missingDatesMessage(['2026-09-01'])).toBe('1 date has no roster row: Tue 1 Sep');
    expect(missingDatesMessage(['2026-09-01', '2026-09-02'])).toBe('2 dates have no roster row: Tue 1 Sep, Wed 2 Sep');
    const eight = Array.from({ length: 8 }, (_, i) => `2026-09-0${i + 1}`);
    expect(missingDatesMessage(eight)).toMatch(/^8 dates have no roster row: .* \+2 more$/);
  });
});

describe('adjustments', () => {
  const adj = (id: number, userId: string): RosterAdjustment => ({ id, userId, periodMonth: '2026-09', amount: 5, reason: 'r', createdBy: null, createdAt: '' });

  it('groups per person in order', () => {
    const g = groupAdjustments([adj(1, 'a'), adj(2, 'b'), adj(3, 'a')]);
    expect([...g.keys()]).toEqual(['a', 'b']);
    expect(g.get('a')?.map((x) => x.id)).toEqual([1, 3]);
  });

  it('parses signed amounts', () => {
    expect(parseSignedAmount('-15.006')).toBe(-15.01);
    expect(parseSignedAmount(' 20 ')).toBe(20);
    expect(parseSignedAmount('0')).toBeNull();
    expect(parseSignedAmount('abc')).toBeNull();
  });

  it('validates the form', () => {
    expect(adjustmentFormError({ userId: '', amount: '5', reason: 'ok!' })).toMatch(/who/);
    expect(adjustmentFormError({ userId: 'a', amount: '0', reason: 'ok!' })).toMatch(/non-zero/);
    expect(adjustmentFormError({ userId: 'a', amount: '5', reason: 'no' })).toMatch(/reason/);
    expect(adjustmentFormError({ userId: 'a', amount: '5', reason: 'x'.repeat(301) })).toMatch(/too long/);
    expect(adjustmentFormError({ userId: 'a', amount: '-5', reason: 'payout error Aug' })).toBeNull();
  });

  it('formats signed money', () => {
    expect(fmtSigned(20, formatCurrency)).toBe('+SGD 20.00');
    expect(fmtSigned(-15, formatCurrency)).toBe('-SGD 15.00');
    expect(fmtSigned(0.001, formatCurrency)).toBe('SGD 0.00');
    expect(fmtSigned(0.005, formatCurrency)).toBe('+SGD 0.01');
    expect(fmtSigned(-0.001, formatCurrency)).toBe('SGD 0.00');
    expect(fmtSigned(0, formatCurrency)).toBe('SGD 0.00');
  });
});

describe('payoutProjection', () => {
  it('is final once the whole month is in the past', () => {
    expect(payoutProjection('2026-09-01', '2026-09-30', '2026-10-12')).toEqual({ projected: false, futureDays: 0 });
  });
  it('is projected while days are still to come, counting today as to come', () => {
    expect(payoutProjection('2026-10-01', '2026-10-31', '2026-10-12')).toEqual({ projected: true, futureDays: 20 });
  });
  it('is fully projected for a future month', () => {
    expect(payoutProjection('2026-11-01', '2026-11-30', '2026-10-12')).toEqual({ projected: true, futureDays: 30 });
  });
});
