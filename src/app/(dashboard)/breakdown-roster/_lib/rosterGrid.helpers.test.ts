import { describe, expect, it } from 'vitest';
import type { RosterDay } from '@/lib/breakdownRoster/types';
import {
  applyDayEdit,
  blankDay,
  buildRows,
  fmtShortDate,
  generateFormError,
  lastWednesdayOrder,
  nextRotation,
  rowTone,
  slotOptions,
  toDayInput,
  wednesdaysIn,
  weekDividerLabel,
} from './rosterGrid.helpers';

const day = (date: string, patch: Partial<RosterDay> = {}): RosterDay => ({ ...blankDay(date), ...patch });
const crew = [
  { userId: 'u-yong', name: 'Yong', email: null, active: true },
  { userId: 'u-ken', name: 'Ken', email: null, active: true },
];

describe('rowTone', () => {
  it('classifies holiday > weekend > weekday', () => {
    const holidays = new Set(['2026-09-07']); // a Monday
    expect(rowTone('2026-09-07', holidays)).toBe('holiday');
    expect(rowTone('2026-09-05', holidays)).toBe('weekend'); // Sat
    expect(rowTone('2026-09-06', holidays)).toBe('weekend'); // Sun
    expect(rowTone('2026-09-08', holidays)).toBe('weekday'); // Tue
  });
});

describe('labels', () => {
  it('formats short dates and duty-week bands without TZ drift', () => {
    expect(fmtShortDate('2026-09-02')).toBe('Wed 2 Sep');
    expect(weekDividerLabel('2026-09-04')).toBe('Duty week · Wed 2 Sep – Tue 8 Sep');
    expect(weekDividerLabel('2026-09-02')).toBe('Duty week · Wed 2 Sep – Tue 8 Sep');
  });
});

describe('buildRows', () => {
  it('yields one row per date, dividers on Wednesdays and the first day, today flagged', () => {
    const rows = buildRows({
      month: '2026-09',
      days: [day('2026-09-02', { main: 'u-yong' })],
      holidays: new Set(),
      today: '2026-09-04',
    });
    expect(rows).toHaveLength(30);
    expect(rows[0].date).toBe('2026-09-01');
    expect(rows[0].dividerLabel).not.toBeNull(); // first of month (a Tuesday) opens the partial week
    expect(rows[1].dividerLabel).toBe('Duty week · Wed 2 Sep – Tue 8 Sep');
    expect(rows[2].dividerLabel).toBeNull();
    expect(rows[1].day?.main).toBe('u-yong');
    expect(rows[2].day).toBeNull();
    expect(rows.find((r) => r.date === '2026-09-04')?.isToday).toBe(true);
    expect(rows.filter((r) => r.isToday)).toHaveLength(1);
    expect(rows[0].dayName).toBe('Tue');
    expect(rows[0].dayNum).toBe('01');
  });
});

describe('toDayInput / applyDayEdit', () => {
  it('lays staged fields over the cached row and nulls blanks', () => {
    const input = toDayInput('2026-09-02', day('2026-09-02', { main: 'u-yong', standby2: 'u-ken' }), { standby2: '', remarks: '  ' });
    expect(input).toEqual({ date: '2026-09-02', main: 'u-yong', standby2: null, standby3: null, remarks: null });
  });

  it('starts from a blank row when the date has none', () => {
    expect(toDayInput('2026-09-03', undefined, { main: 'u-ken', remarks: 'PH cover' })).toEqual({
      date: '2026-09-03', main: 'u-ken', standby2: null, standby3: null, remarks: 'PH cover',
    });
  });

  it('applyDayEdit returns a new payload and creates missing rows', () => {
    const data = { days: [day('2026-09-02', { main: 'u-yong' })], crew, holidays: [] };
    const edited = applyDayEdit(data, '2026-09-02', 'main', 'u-ken');
    expect(edited?.days[0].main).toBe('u-ken');
    expect(data.days[0].main).toBe('u-yong'); // immutable
    const created = applyDayEdit(data, '2026-09-03', 'standby2', 'u-ken');
    expect(created?.days).toHaveLength(2);
    expect(created?.days[1]).toMatchObject({ date: '2026-09-03', standby2: 'u-ken', source: 'PLAN' });
    expect(applyDayEdit(data, '2026-09-02', 'main', '')?.days[0].main).toBeNull();
    expect(applyDayEdit(undefined, '2026-09-02', 'main', 'x')).toBeUndefined();
  });
});

describe('slotOptions', () => {
  it('prepends none and keeps an unknown current id visible', () => {
    const opts = slotOptions(crew, 'u-legacy');
    expect(opts[0]).toEqual({ label: '— none —', value: '' });
    expect(opts.at(-1)).toEqual({ label: 'Unknown (u-legacy)', value: 'u-legacy' });
    expect(slotOptions(crew, 'u-ken')).toHaveLength(3);
  });
});

describe('rotation helpers', () => {
  it('lists the Wednesdays of a month', () => {
    expect(wednesdaysIn('2026-09')).toEqual(['2026-09-02', '2026-09-09', '2026-09-16', '2026-09-23', '2026-09-30']);
  });

  it('rotates the order forward one duty week', () => {
    expect(nextRotation(['a', 'b', 'c'])).toEqual(['b', 'c', 'a']);
  });

  it('finds the latest fully-staffed Wednesday', () => {
    const days = [
      day('2026-08-19', { main: 'a', standby2: 'b', standby3: 'c' }),
      day('2026-08-26', { main: 'b', standby2: 'c', standby3: 'a' }),
      day('2026-08-27', { main: 'b', standby2: 'c', standby3: 'a' }), // Thursday — ignored
    ];
    expect(lastWednesdayOrder(days)).toEqual(['b', 'c', 'a']);
    expect(lastWednesdayOrder([day('2026-08-26', { main: 'b' })])).toBeNull();
  });

  it('validates the generate form', () => {
    expect(generateFormError({ startWednesday: '2026-09-03', order: ['a', 'b', 'c'], overwrite: false })).toMatch(/Wednesday/);
    expect(generateFormError({ startWednesday: '2026-09-02', order: ['a', '', 'c'], overwrite: false })).toMatch(/every slot/);
    expect(generateFormError({ startWednesday: '2026-09-02', order: ['a', 'a', 'c'], overwrite: false })).toMatch(/different/);
    expect(generateFormError({ startWednesday: '2026-09-02', order: ['a', 'b', 'c'], overwrite: true })).toBeNull();
  });
});
