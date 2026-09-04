import { describe, expect, it } from 'vitest';
import jan26 from './__fixtures__/jan26.json';
import { computePayout, rateFor } from './payout';
import type { RosterAdjustment, RosterCrewMember, RosterDay, RosterRate } from './types';

const rate = (slot: 1 | 2 | 3, dayType: 'WEEKDAY' | 'SAT' | 'SUNPH', amount: number, extra: Partial<RosterRate> = {}): RosterRate => ({
  id: 0, slot, dayType, amount, effectiveFrom: '2026-01-01', effectiveTo: null, userId: null, note: null, ...extra,
});

/** The Jan 26 sheet's rules: 1st 30/40/100 (Ken 35/40/100), 2nd 20/30/50
 *  (Ken 25/30/50), 3rd $0 for everyone except Ken's "3rd – KEN" $20 weekday
 *  allowance (the sheet only ever computed a 3rd-slot row for Ken). */
const JAN26_RATES: RosterRate[] = [
  rate(1, 'WEEKDAY', 30), rate(1, 'SAT', 40), rate(1, 'SUNPH', 100),
  rate(1, 'WEEKDAY', 35, { userId: 'u-ken' }),
  rate(2, 'WEEKDAY', 20), rate(2, 'SAT', 30), rate(2, 'SUNPH', 50),
  rate(2, 'WEEKDAY', 25, { userId: 'u-ken' }),
  rate(3, 'WEEKDAY', 0), rate(3, 'SAT', 0), rate(3, 'SUNPH', 0),
  rate(3, 'WEEKDAY', 20, { userId: 'u-ken' }),
];
const CREW: RosterCrewMember[] = ['u-peter', 'u-yong', 'u-farhan', 'u-ken'].map((id) => ({ userId: id, name: id.slice(2), email: null, active: true }));

describe('rateFor', () => {
  it('prefers a personal override, then the latest general rate in force', () => {
    expect(rateFor(JAN26_RATES, 1, 'WEEKDAY', '2026-01-05', 'u-ken')).toBe(35);
    expect(rateFor(JAN26_RATES, 1, 'WEEKDAY', '2026-01-05', 'u-yong')).toBe(30);
    expect(rateFor(JAN26_RATES, 3, 'SAT', '2026-01-03', 'u-yong')).toBe(0);
    expect(rateFor(JAN26_RATES, 3, 'WEEKDAY', '2026-01-05', 'u-ken')).toBe(20);
    expect(rateFor([], 1, 'SAT', '2026-01-03', 'u-yong')).toBe(0);
  });
  it('respects effective windows', () => {
    const rates = [rate(3, 'WEEKDAY', 20, { effectiveTo: '2025-12-31', effectiveFrom: '2025-01-01' }), rate(3, 'WEEKDAY', 0, { effectiveFrom: '2026-01-01' })];
    expect(rateFor(rates, 3, 'WEEKDAY', '2025-06-02', 'x')).toBe(20);
    expect(rateFor(rates, 3, 'WEEKDAY', '2026-06-01', 'x')).toBe(0);
  });
});

describe('computePayout reproduces the Jan 26 workbook totals', () => {
  const report = computePayout({
    month: '2026-01',
    from: '2026-01-01',
    to: '2026-01-31',
    days: jan26.days as RosterDay[],
    rates: JAN26_RATES,
    holidays: new Set(jan26.holidays),
    adjustments: [],
    crew: CREW,
  });
  it('matches every person the sheet totals', () => {
    const totals = Object.fromEntries(report.rows.map((r) => [r.userId, r.total]));
    expect(totals).toEqual(jan26.workbookTotals);
  });
  it('matches the sheet duty counts (H2:L5) and per-slot amounts (L15:L32)', () => {
    const by = Object.fromEntries(report.rows.map((r) => [r.userId, r]));
    const count = (u: string, slot: 1 | 2 | 3) => Object.values(by[u].cells[slot]).reduce((s, c) => s + c.days, 0);
    const amount = (u: string, slot: 1 | 2 | 3) => Object.values(by[u].cells[slot]).reduce((s, c) => s + c.amount, 0);
    expect([count('u-peter', 1), count('u-peter', 2), count('u-peter', 3)]).toEqual([5, 0, 4]);
    expect([count('u-yong', 1), count('u-yong', 2), count('u-yong', 3)]).toEqual([12, 10, 5]);
    expect([count('u-farhan', 1), count('u-farhan', 2), count('u-farhan', 3)]).toEqual([7, 11, 7]);
    expect([count('u-ken', 1), count('u-ken', 2), count('u-ken', 3)]).toEqual([7, 10, 5]);
    expect([amount('u-yong', 1), amount('u-yong', 2)]).toEqual([520, 240]);
    expect([amount('u-ken', 1), amount('u-ken', 2), amount('u-ken', 3)]).toEqual([315, 335, 100]);
  });
  it('flags no missing dates for a fully rostered month', () => {
    expect(report.missingDates).toEqual([]);
  });
  it('applies signed adjustments for the month only', () => {
    const adj: RosterAdjustment[] = [
      { id: 1, periodMonth: '2026-01', userId: 'u-yong', amount: -300, reason: 'Mar 25 payout error recovery', createdBy: null, createdAt: '' },
      { id: 2, periodMonth: '2026-02', userId: 'u-yong', amount: 999, reason: 'other month', createdBy: null, createdAt: '' },
    ];
    const withAdj = computePayout({ month: '2026-01', from: '2026-01-01', to: '2026-01-31', days: jan26.days as RosterDay[], rates: JAN26_RATES, holidays: new Set(jan26.holidays), adjustments: adj, crew: CREW });
    const yong = withAdj.rows.find((r) => r.userId === 'u-yong')!;
    expect(yong.adjustments).toBe(-300);
    expect(yong.total).toBe(jan26.workbookTotals['u-yong'] - 300);
  });
});
