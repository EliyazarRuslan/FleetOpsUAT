import { describe, it, expect } from 'vitest';
import {
  CALENDAR_PICK_VIEW,
  countsAsOpen,
  pastOpenCount,
  pastOpenTotal,
  addMonths,
  buildMonthGrid,
  dayAriaLabel,
  daysInMonth,
  fmtMonthLabel,
  isDayFull,
  isValidMonth,
  isWeekendColumn,
  monthEnd,
  monthOf,
  monthStart,
  slotFill,
  slotFillPct,
  summarizeMonth,
  type CalendarDay,
} from './calendar';

const CAPACITIES = { '0930': 9, '1130': 9, '1330': 7 };

const day = (date: string, bySlot: Record<string, number>, statuses?: Partial<CalendarDay['statuses']>): CalendarDay => ({
  date,
  total: Object.values(bySlot).reduce((a, b) => a + b, 0),
  bySlot,
  statuses: { completed: 0, outstanding: 0, cancelled: 0, ...statuses },
});

describe('month string helpers', () => {
  it.each(['2026-01', '2026-07', '2026-12'])('accepts %s', (m) => {
    expect(isValidMonth(m)).toBe(true);
  });

  it.each(['2026-00', '2026-13', '2026-7', '26-07', '2026-07-01', '', 'july'])('rejects %s', (m) => {
    expect(isValidMonth(m)).toBe(false);
  });

  it('reads the month off a date string', () => {
    expect(monthOf('2026-07-31')).toBe('2026-07');
  });

  it('bounds a month', () => {
    expect(monthStart('2026-07')).toBe('2026-07-01');
    expect(monthEnd('2026-07')).toBe('2026-07-31');
    expect(monthEnd('2026-02')).toBe('2026-02-28');
    expect(monthEnd('2028-02')).toBe('2028-02-29');
  });

  it('counts days including leap February', () => {
    expect(daysInMonth('2026-02')).toBe(28);
    expect(daysInMonth('2028-02')).toBe(29);
    expect(daysInMonth('2026-04')).toBe(30);
  });

  it('rolls the year when shifting months', () => {
    expect(addMonths('2026-07', 1)).toBe('2026-08');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-07', -13)).toBe('2025-06');
  });

  it('labels a month', () => {
    expect(fmtMonthLabel('2026-07')).toBe('July 2026');
  });
});

describe('buildMonthGrid', () => {
  it('starts on Monday and pads with the adjacent months', () => {
    // 1 July 2026 is a Wednesday → two leading days from June.
    const grid = buildMonthGrid('2026-07');
    expect(grid[0]).toEqual({ iso: '2026-06-29', day: 29, inMonth: false, weekday: 0 });
    expect(grid[1]).toEqual({ iso: '2026-06-30', day: 30, inMonth: false, weekday: 1 });
    expect(grid[2]).toEqual({ iso: '2026-07-01', day: 1, inMonth: true, weekday: 2 });
    expect(grid.at(-1)?.inMonth).toBe(false);
  });

  it('emits whole weeks and every day of the month exactly once', () => {
    for (const month of ['2026-01', '2026-02', '2026-07', '2028-02', '2026-11']) {
      const grid = buildMonthGrid(month);
      expect(grid.length % 7).toBe(0);
      const inMonth = grid.filter((c) => c.inMonth);
      expect(inMonth).toHaveLength(daysInMonth(month));
      expect(new Set(inMonth.map((c) => c.iso)).size).toBe(daysInMonth(month));
      expect(inMonth[0].iso).toBe(monthStart(month));
      expect(inMonth.at(-1)?.iso).toBe(monthEnd(month));
    }
  });

  it('fits a 28-day February starting on a Monday into exactly four rows', () => {
    // 1 February 2027 is a Monday — no padding needed either side.
    const grid = buildMonthGrid('2027-02');
    expect(grid).toHaveLength(28);
    expect(grid.every((c) => c.inMonth)).toBe(true);
  });

  it('marks Saturday and Sunday columns', () => {
    expect([0, 1, 2, 3, 4].map(isWeekendColumn)).toEqual([false, false, false, false, false]);
    expect([5, 6].map(isWeekendColumn)).toEqual([true, true]);
  });
});

describe('dayAriaLabel', () => {
  it('spells out the date and the job count', () => {
    expect(dayAriaLabel('2026-07-31', 7)).toBe('31 July 2026, 7 jobs');
    expect(dayAriaLabel('2026-07-31', 1)).toBe('31 July 2026, 1 job');
    expect(dayAriaLabel('2026-07-31', 0)).toBe('31 July 2026, no jobs');
  });
});

describe('slot fill', () => {
  it.each([
    [0, 9, 'empty', 0],
    [4, 9, 'partial', 44],
    [9, 9, 'full', 100],
    [11, 9, 'over', 100],
  ])('%i of %i reads as %s at %i%%', (count, capacity, state, pct) => {
    expect(slotFill(count, capacity)).toBe(state);
    expect(slotFillPct(count, capacity)).toBe(pct);
  });

  it('treats any job against a zero capacity as over', () => {
    expect(slotFill(1, 0)).toBe('over');
    expect(slotFillPct(1, 0)).toBe(100);
    expect(slotFill(0, 0)).toBe('empty');
  });
});

describe('isDayFull', () => {
  it('needs every capped lane at or over its limit', () => {
    expect(isDayFull(day('2026-07-01', { '0930': 9, '1130': 9, '1330': 7 }), CAPACITIES)).toBe(true);
    expect(isDayFull(day('2026-07-01', { '0930': 9, '1130': 9, '1330': 6 }), CAPACITIES)).toBe(false);
    expect(isDayFull(day('2026-07-01', { '0930': 12, '1130': 9, '1330': 8 }), CAPACITIES)).toBe(true);
  });

  it('ignores uncapped lanes', () => {
    const d = day('2026-07-01', { '0930': 9, '1130': 9, '1330': 7, RETURNS: 0 });
    expect(isDayFull(d, CAPACITIES)).toBe(true);
  });

  it('is false when no capacities are known yet', () => {
    expect(isDayFull(day('2026-07-01', { '0930': 9 }), {})).toBe(false);
  });
});

describe('summarizeMonth', () => {
  it('totals jobs, finds the busiest day and counts full days', () => {
    const days = [
      day('2026-07-01', { '0930': 2, '1130': 1, '1330': 0 }),
      day('2026-07-02', { '0930': 9, '1130': 9, '1330': 7 }),
      day('2026-07-03', { '0930': 3, '1130': 0, '1330': 0 }),
    ];
    expect(summarizeMonth(days, CAPACITIES)).toEqual({
      totalJobs: 31,
      busiestDate: '2026-07-02',
      busiestTotal: 25,
      daysAtCapacity: 1,
    });
  });

  it('keeps the earliest date on a tie', () => {
    const days = [
      day('2026-07-01', { '0930': 4 }),
      day('2026-07-08', { '0930': 4 }),
    ];
    expect(summarizeMonth(days, CAPACITIES).busiestDate).toBe('2026-07-01');
  });

  it('reports an empty month as empty', () => {
    expect(summarizeMonth([], CAPACITIES)).toEqual({
      totalJobs: 0,
      busiestDate: null,
      busiestTotal: 0,
      daysAtCapacity: 0,
    });
  });
});

describe('past open jobs', () => {
  const day = (date: string, open: number): CalendarDay => ({
    date, total: open, bySlot: {}, statuses: { completed: 0, outstanding: open, cancelled: 0, open },
  });

  it('counts a job as still open unless finished, cancelled, failed, ready to return or wait-listed', () => {
    expect(countsAsOpen('PENDING', '0930')).toBe(true);
    expect(countsAsOpen(null, '1130')).toBe(true);
    expect(countsAsOpen('IN_PROGRESS', 'BREAKDOWN')).toBe(true);
    expect(countsAsOpen('completed', '0930')).toBe(false);
    expect(countsAsOpen('CANCELLED', '0930')).toBe(false);
    expect(countsAsOpen('FAILED', '0930')).toBe(false);
    expect(countsAsOpen('READY_RETURN', '0930')).toBe(false);
    expect(countsAsOpen('PENDING', 'WAITLIST')).toBe(false);
  });

  it('flags only days before today', () => {
    expect(pastOpenCount(day('2026-10-01', 3), '2026-10-12')).toBe(3);
    expect(pastOpenCount(day('2026-10-12', 3), '2026-10-12')).toBe(0);
    expect(pastOpenCount(day('2026-10-13', 3), '2026-10-12')).toBe(0);
    expect(pastOpenCount(undefined, '2026-10-12')).toBe(0);
  });

  it('treats a payload without the open count as none', () => {
    const legacy: CalendarDay = { date: '2026-10-01', total: 2, bySlot: {}, statuses: { completed: 0, outstanding: 2, cancelled: 0 } };
    expect(pastOpenCount(legacy, '2026-10-12')).toBe(0);
  });

  it('sums past open jobs across the month', () => {
    expect(pastOpenTotal([day('2026-10-01', 2), day('2026-10-05', 1), day('2026-10-20', 4)], '2026-10-12')).toBe(3);
  });

  it('mentions past open jobs in the day label', () => {
    expect(dayAriaLabel('2026-10-01', 4, 2)).toBe('1 October 2026, 4 jobs, 2 still open');
    expect(dayAriaLabel('2026-10-01', 4)).toBe('1 October 2026, 4 jobs');
  });

  it('opens a picked day on the Board, as the legend says', () => {
    expect(CALENDAR_PICK_VIEW).toBe('kanban');
  });
});
