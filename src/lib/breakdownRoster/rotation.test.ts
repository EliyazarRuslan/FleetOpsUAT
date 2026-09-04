import { describe, expect, it } from 'vitest';
import sep26 from './__fixtures__/sep26.json';
import { dateRange, dayTypeFor, dutyWeekStart, generateRotation, mergeGenerated, monthRange } from './rotation';
import type { RosterDay } from './types';

describe('rotation helpers', () => {
  it('classifies day types with the holiday set winning', () => {
    const ph = new Set(['2026-01-01']);
    expect(dayTypeFor('2026-01-01', ph)).toBe('SUNPH'); // Thursday, PH
    expect(dayTypeFor('2026-01-03', ph)).toBe('SAT');
    expect(dayTypeFor('2026-01-04', ph)).toBe('SUNPH');
    expect(dayTypeFor('2026-01-05', ph)).toBe('WEEKDAY');
  });
  it('anchors the duty week on Wednesday', () => {
    expect(dutyWeekStart('2026-09-02')).toBe('2026-09-02'); // Wed
    expect(dutyWeekStart('2026-09-08')).toBe('2026-09-02'); // Tue → previous Wed
    expect(dutyWeekStart('2026-09-09')).toBe('2026-09-09');
  });
  it('builds month ranges', () => {
    expect(monthRange('2026-09')).toEqual({ from: '2026-09-01', to: '2026-09-30' });
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(dateRange('2026-02-27', '2026-03-01')).toEqual(['2026-02-27', '2026-02-28', '2026-03-01']);
  });
  it('rejects a non-Wednesday anchor', () => {
    expect(() => generateRotation({ from: '2026-09-01', to: '2026-09-02', startWednesday: '2026-09-01', order: ['a', 'b', 'c'] })).toThrow(/Wednesday/);
  });
});

describe('generateRotation reproduces the workbook (Sep 26)', () => {
  it('matches Main / Standby 2 / Standby 3 for every rotation-driven day', () => {
    // 2 Sep 2026 (Wed): Yong / Ken / Farhan per the sheet.
    const gen = generateRotation({ from: '2026-09-02', to: '2026-09-28', startWednesday: '2026-09-02', order: ['u-yong', 'u-ken', 'u-farhan'] });
    const byDate = new Map(gen.map((g) => [g.date, g]));
    expect(sep26.days.find((d) => d.date === '2026-09-02')?.day).toBe('Wednesday');
    for (const d of sep26.days) {
      if (d.date < '2026-09-02' || d.date > '2026-09-28') continue; // Ali cover days at the edges are hand edits
      const g = byDate.get(d.date)!;
      expect([d.date, g.main, g.standby2, g.standby3]).toEqual([d.date, d.main, d.standby2, d.standby3]);
    }
  });
  it('keeps hand-edited rows unless overwrite is requested', () => {
    const existing: RosterDay[] = [{ date: '2026-09-02', main: 'x', standby2: 'y', standby3: 'z', remarks: null, source: 'PLAN' }];
    const gen = generateRotation({ from: '2026-09-02', to: '2026-09-03', startWednesday: '2026-09-02', order: ['a', 'b', 'c'] });
    expect(mergeGenerated(existing, gen, false).map((d) => d.date)).toEqual(['2026-09-03']);
    expect(mergeGenerated(existing, gen, true)).toHaveLength(2);
  });
});
