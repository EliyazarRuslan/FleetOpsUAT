import { describe, expect, it } from 'vitest';
import { foldIncentives, rosterOnlyMembers, type IncentivesSource } from './incentivesFold';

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

  it('exposes the ledger month total and the roster duty still to come, so the MTD tile can be reconciled with the donut', () => {
    const payload = foldIncentives({
      ...BASE,
      crew: [
        member({ name: 'Ali', recovery: 760, rosterDuty: 760, monthToDate: 300, projected: 760, futureRosterDuty: 460 }),
        member({ name: 'Bea', detailing: 40, recovery: 560, rosterDuty: 560, monthToDate: 160, projected: 600, futureRosterDuty: 440 }),
      ],
    });
    expect(payload.tiles.monthTotal).toBe(1360);
    expect(payload.tiles.plannedRosterDuty).toBe(900);
    expect(payload.tiles.totalMtd).toBe(460);
    // The donut's three slices add up to the same ledger month total.
    const { detailing, recovery, rosterDuty } = payload.split;
    expect(detailing + recovery + rosterDuty).toBe(payload.tiles.monthTotal);
  });

  it('treats a missing futureRosterDuty as 0', () => {
    expect(foldIncentives({ ...BASE, crew: [member({ name: 'Ali', recovery: 10 })] }).tiles.plannedRosterDuty).toBe(0);
  });
});

describe('rosterOnlyMembers', () => {
  const row = (userId: string, total: number) => ({ userId, name: `N-${userId}`, total });

  it('returns rostered crew the ledger list does not cover (e.g. deactivated mobile accounts)', () => {
    const extra = rosterOnlyMembers(new Set(['a', 'b']), [row('a', 760), row('x', 30), row('b', 560)]);
    expect(extra).toEqual([{ mobileUserId: 'x', name: 'N-x', total: 30 }]);
  });

  it('skips rows that pay nothing', () => {
    expect(rosterOnlyMembers(new Set(), [row('x', 0)])).toEqual([]);
  });

  it('keeps negative adjustment-only rows so the totals still reconcile', () => {
    expect(rosterOnlyMembers(new Set(), [row('x', -20)])).toEqual([{ mobileUserId: 'x', name: 'N-x', total: -20 }]);
  });
});
