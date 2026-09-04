import { describe, expect, it } from 'vitest';
import type { PayoutReport, PayoutRow, RosterCrewMember, RosterDay } from '@/lib/breakdownRoster/types';
import { payoutAmountColumns, payoutSheetRows, rosterSheetRows } from './payoutExport';

const CREW: RosterCrewMember[] = [
  { userId: 'u-yong', name: 'Yong', email: null, active: true },
  { userId: 'u-ken', name: 'Ken', email: null, active: true },
];

const emptyCells = (): PayoutRow['cells'] => ({
  1: { WEEKDAY: { days: 0, amount: 0 }, SAT: { days: 0, amount: 0 }, SUNPH: { days: 0, amount: 0 } },
  2: { WEEKDAY: { days: 0, amount: 0 }, SAT: { days: 0, amount: 0 }, SUNPH: { days: 0, amount: 0 } },
  3: { WEEKDAY: { days: 0, amount: 0 }, SAT: { days: 0, amount: 0 }, SUNPH: { days: 0, amount: 0 } },
});

function row(userId: string, name: string, patch: Partial<PayoutRow>): PayoutRow {
  return {
    userId,
    name,
    cells: emptyCells(),
    dutyAmount: 0,
    adjustments: 0,
    total: 0,
    workingDays: { WEEKDAY: 0, SAT: 0, SUNPH: 0 },
    ...patch,
  };
}

const yong = row('u-yong', 'Yong', {
  cells: {
    ...emptyCells(),
    1: { WEEKDAY: { days: 2, amount: 60 }, SAT: { days: 1, amount: 40 }, SUNPH: { days: 1, amount: 100 } },
  },
  dutyAmount: 200,
  adjustments: -20.5,
  total: 179.5,
  workingDays: { WEEKDAY: 2, SAT: 1, SUNPH: 1 },
});
const ken = row('u-ken', 'Ken', {
  cells: { ...emptyCells(), 2: { WEEKDAY: { days: 3, amount: 60 }, SAT: { days: 0, amount: 0 }, SUNPH: { days: 0, amount: 0 } } },
  dutyAmount: 60,
  total: 60,
  workingDays: { WEEKDAY: 3, SAT: 0, SUNPH: 0 },
});

const REPORT: PayoutReport = {
  month: '2026-02',
  from: '2026-02-01',
  to: '2026-02-04',
  rows: [ken, yong],
  missingDates: [],
};

describe('payoutSheetRows', () => {
  it('emits one row per person in report order with day-type-major amount columns', () => {
    const rows = payoutSheetRows(REPORT);
    expect(rows).toHaveLength(3);
    expect(Object.keys(rows[0])).toEqual([
      'Person',
      'Mon–Fri 1st', 'Mon–Fri 2nd', 'Mon–Fri 3rd',
      'Sat 1st', 'Sat 2nd', 'Sat 3rd',
      'Sun / PH 1st', 'Sun / PH 2nd', 'Sun / PH 3rd',
      'Days Mon–Fri', 'Days Sat', 'Days Sun / PH',
      'Duty $', 'Adjustments $', 'Total $',
    ]);
    expect(rows[0]).toMatchObject({ Person: 'Ken', 'Mon–Fri 2nd': 60, 'Duty $': 60, 'Adjustments $': 0, 'Total $': 60, 'Days Mon–Fri': 3 });
    expect(rows[1]).toMatchObject({ Person: 'Yong', 'Mon–Fri 1st': 60, 'Sat 1st': 40, 'Sun / PH 1st': 100, 'Adjustments $': -20.5, 'Total $': 179.5 });
  });

  it('closes with a Total footer summing every numeric column', () => {
    const footer = payoutSheetRows(REPORT).at(-1)!;
    expect(footer).toMatchObject({ Person: 'Total', 'Mon–Fri 1st': 60, 'Mon–Fri 2nd': 60, 'Duty $': 260, 'Adjustments $': -20.5, 'Total $': 239.5, 'Days Mon–Fri': 5 });
  });

  it('appends an unrostered-dates note when the month has gaps', () => {
    const rows = payoutSheetRows({ ...REPORT, missingDates: ['2026-02-03', '2026-02-04'] });
    expect(rows.at(-1)!.Person).toBe('Unrostered dates (2): 2026-02-03, 2026-02-04');
    expect(rows.at(-3)!.Person).toBe('Total');
  });

  it('exposes the amount column order for the UI/export to share', () => {
    expect(payoutAmountColumns()).toHaveLength(9);
    expect(payoutAmountColumns()[8]).toBe('Sun / PH 3rd');
  });
});

describe('rosterSheetRows', () => {
  const days: RosterDay[] = [
    { date: '2026-02-02', main: 'u-yong', standby2: 'u-ken', standby3: null, remarks: 'Farhan AL', source: 'IMPORT' },
    { date: '2026-02-01', main: 'u-yong', standby2: 'u-unknown', standby3: null, remarks: null, source: 'PLAN' },
  ];

  it('sorts by date, resolves crew names, falls back to the raw id and blanks empty slots', () => {
    const rows = rosterSheetRows(days, CREW);
    expect(rows).toEqual([
      { Day: 'Sunday', Date: '2026-02-01', Main: 'Yong', 'Standby 2': 'u-unknown', 'Standby 3': '', Remarks: '' },
      { Day: 'Monday', Date: '2026-02-02', Main: 'Yong', 'Standby 2': 'Ken', 'Standby 3': '', Remarks: 'Farhan AL' },
    ]);
  });

  it('tags public holidays on the weekday like the workbook', () => {
    const rows = rosterSheetRows(days, CREW, new Set(['2026-02-02']));
    expect(rows[1].Day).toBe('Monday (PH)');
  });
});
