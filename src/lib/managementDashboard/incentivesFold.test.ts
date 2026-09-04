import { describe, expect, it } from 'vitest';
import { foldIncentives, type IncentivesSource } from './incentivesFold';

function member(over: Partial<IncentivesSource['crew'][number]> & { name: string }) {
  return {
    mobileUserId: `m-${over.name}`,
    detailing: 0, recovery: 0, rosterDuty: 0, deductions: 0, monthToDate: 0, projected: 0,
    ...over,
  };
}

const BASE: IncentivesSource = { month: '2026-08', crew: [], trend: [], prevMonthTotal: 0 };

describe('foldIncentives', () => {
  it('totals each crew as detailing + recovery without double-counting roster duty', () => {
    const payload = foldIncentives({
      ...BASE,
      crew: [member({ name: 'Ali', detailing: 320.5, recovery: 480, rosterDuty: 180, deductions: 20 })],
    });
    expect(payload.crew[0]).toMatchObject({ name: 'Ali', total: 800.5, rosterDuty: 180 });
    expect(payload.split).toEqual({ detailing: 320.5, recovery: 300, rosterDuty: 180 });
    expect(payload.tiles.rosterShare).toBeCloseTo(180 / 800.5, 4);
  });

  it('sorts crew by total descending', () => {
    const payload = foldIncentives({
      ...BASE,
      crew: [
        member({ name: 'Ali', detailing: 100 }),
        member({ name: 'Bea', detailing: 300 }),
        member({ name: 'Cy', detailing: 200 }),
      ],
    });
    expect(payload.crew.map((c) => c.name)).toEqual(['Bea', 'Cy', 'Ali']);
  });

  it('tiles sum the pulse figures and carry the previous month', () => {
    const payload = foldIncentives({
      ...BASE,
      prevMonthTotal: 1500,
      crew: [
        member({ name: 'Ali', detailing: 100, recovery: 50, deductions: 10, monthToDate: 140, projected: 200 }),
        member({ name: 'Bea', detailing: 200, recovery: 0, deductions: 5, monthToDate: 195, projected: 260 }),
      ],
    });
    expect(payload.tiles).toMatchObject({
      totalMtd: 335, projectedMonthEnd: 460, prevMonthTotal: 1500, deductions: 15,
    });
    expect(payload.month).toBe('2026-08');
  });

  it('is 0-safe when nobody earned anything', () => {
    const payload = foldIncentives({ ...BASE, crew: [member({ name: 'Ali' })] });
    expect(payload.tiles.rosterShare).toBe(0);
    expect(payload.tiles.totalMtd).toBe(0);
    expect(payload.split).toEqual({ detailing: 0, recovery: 0, rosterDuty: 0 });
  });

  it('floors recovery-excluding-roster at zero when roster exceeds the recovery net', () => {
    const payload = foldIncentives({
      ...BASE,
      crew: [member({ name: 'Ali', recovery: 100, rosterDuty: 160 })],
    });
    expect(payload.split.recovery).toBe(0);
  });

  it('passes the trend through oldest first', () => {
    const trend = [
      { month: '2026-03', total: 1, detailing: 1, recovery: 0 },
      { month: '2026-04', total: 2, detailing: 2, recovery: 0 },
    ];
    expect(foldIncentives({ ...BASE, trend }).trend).toEqual(trend);
  });
});
