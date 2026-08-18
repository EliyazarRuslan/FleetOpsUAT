import { describe, it, expect } from 'vitest';
import { clockToMin, minToClock, computeDay, resolveDayClocks, standardShift } from './calc';

const min = (h: number, m = 0) => h * 60 + m;

describe('clockToMin / minToClock', () => {
  it('round-trips valid clocks', () => {
    expect(clockToMin('08:30')).toBe(510);
    expect(clockToMin('23:59')).toBe(1439);
    expect(minToClock(510)).toBe('08:30');
    expect(minToClock(null)).toBe('');
  });
  it('rejects malformed clocks', () => {
    expect(clockToMin('8:30')).toBeNull();
    expect(clockToMin('24:00')).toBeNull();
    expect(clockToMin('')).toBeNull();
    expect(clockToMin(undefined)).toBeNull();
  });
});

describe('computeDay — mirrors the payroll template formulas', () => {
  it('normal weekday shift has no OT', () => {
    const d = computeDay({ weekday: 3, start: min(8, 30), end: min(17, 30), lessStandbyHours: 0 });
    expect(d.ot15).toBe(0);
    expect(d.ot20).toBe(0);
    expect(d.standby).toBe(false);
  });

  it('weekday evening OT lands in OT 1.5 (column H)', () => {
    const d = computeDay({ weekday: 2, start: min(8, 30), end: min(21, 0), lessStandbyHours: 0 });
    expect(d.ot15).toBe(3.5); // 17:30 → 21:00
    expect(d.ot20).toBe(0);
  });

  it('weekday early start before 08:30 counts OT 1.5 (column F)', () => {
    const d = computeDay({ weekday: 1, start: min(5, 0), end: min(17, 30), lessStandbyHours: 0 });
    expect(d.ot15).toBe(3.5); // 05:00 → 08:30
  });

  it('Saturday morning counts fully as OT 1.5 and marks Work Saturday (columns J + N)', () => {
    // The template's July sheet: Sat 08:30–12:30 → J41=4, N41=4, Q41=4.
    const d = computeDay({ weekday: 6, start: min(8, 30), end: min(12, 30), lessStandbyHours: 0 });
    expect(d.ot15).toBe(4);
    expect(d.workSaturday).toBe(4);
    expect(d.ot20).toBe(0);
  });

  it('Sunday hours land in OT 2.0 as end − start (column L cond2)', () => {
    const d = computeDay({ weekday: 7, start: min(9, 0), end: min(17, 0), lessStandbyHours: 0 });
    expect(d.ot20).toBe(8);
    expect(d.ot15).toBe(0);
  });

  it('off day (00:00/00:00) computes zero everywhere', () => {
    const d = computeDay({ weekday: 4, start: 0, end: 0, lessStandbyHours: 0 });
    expect(d.ot15).toBe(0);
    expect(d.ot20).toBe(0);
    expect(d.totalLessMeal).toBe(0);
  });

  it('standby flags when the day ends 23:30 or later', () => {
    const d = computeDay({ weekday: 5, start: min(8, 30), end: min(23, 30), lessStandbyHours: 0 });
    expect(d.standby).toBe(true);
  });

  it('lunch flag displays but never deducts (template quirk)', () => {
    const d = computeDay({ weekday: 3, start: min(8, 30), end: min(19, 30), lessStandbyHours: 0 });
    expect(d.lunchTaken).toBe(true);
    expect(d.totalLessMeal).toBe(d.ot15 + d.ot20); // no −0.5
  });

  it('dinner deduction only when start 00:00 and end ≥ 23:30 (empty-I45 quirk)', () => {
    const normal = computeDay({ weekday: 3, start: min(8, 30), end: min(23, 30), lessStandbyHours: 0 });
    expect(normal.dinnerTaken).toBe(false);
    const midnightStart = computeDay({ weekday: 3, start: 0, end: min(23, 30), lessStandbyHours: 0 });
    expect(midnightStart.dinnerTaken).toBe(true);
    expect(midnightStart.totalLessMeal).toBe(midnightStart.ot15 - 0.5);
  });

  it('less-standby hours subtract in the net total (column X)', () => {
    const d = computeDay({ weekday: 2, start: min(8, 30), end: min(20, 30), lessStandbyHours: 1 });
    expect(d.totalLessMeal).toBe(3);
    expect(d.totalNet).toBe(2);
  });
});

describe('standardShift', () => {
  it('gives the template config shifts', () => {
    expect(standardShift(1)).toEqual({ start: 510, end: min(17, 30) });
    expect(standardShift(6)).toEqual({ start: 510, end: min(12, 30) });
    expect(standardShift(7)).toEqual({ start: null, end: null });
  });
});

describe('resolveDayClocks', () => {
  it('activity without OT = the standard shift', () => {
    const r = resolveDayClocks({
      weekday: 2, hasActivity: true,
      reportStart: min(9, 15), reportEnd: min(16, 0), otStart: null, otEnd: null,
    });
    expect(r).toEqual({ start: 510, end: min(17, 30), otCapped: false });
  });

  it('evening OT extends the end; morning OT pulls the start', () => {
    const r = resolveDayClocks({
      weekday: 2, hasActivity: true,
      reportStart: null, reportEnd: null, otStart: min(17, 30), otEnd: min(21, 0),
    });
    expect(r.end).toBe(min(21, 0));
    expect(r.start).toBe(510);
    const early = resolveDayClocks({
      weekday: 2, hasActivity: true,
      reportStart: null, reportEnd: null, otStart: min(5, 0), otEnd: min(8, 30),
    });
    expect(early.start).toBe(min(5, 0));
    expect(early.end).toBe(min(17, 30));
  });

  it('no activity and no OT = day off', () => {
    const r = resolveDayClocks({
      weekday: 3, hasActivity: false,
      reportStart: min(9, 0), reportEnd: min(10, 0), otStart: null, otEnd: null,
    });
    expect(r).toEqual({ start: null, end: null, otCapped: false });
  });

  it('Sunday uses the OT pair, falling back to report clocks', () => {
    const ot = resolveDayClocks({
      weekday: 7, hasActivity: true,
      reportStart: min(10, 0), reportEnd: min(12, 0), otStart: min(9, 0), otEnd: min(15, 0),
    });
    expect(ot).toEqual({ start: min(9, 0), end: min(15, 0), otCapped: false });
    const reports = resolveDayClocks({
      weekday: 7, hasActivity: true,
      reportStart: min(10, 0), reportEnd: min(12, 0), otStart: null, otEnd: null,
    });
    expect(reports).toEqual({ start: min(10, 0), end: min(12, 0), otCapped: false });
  });

  it('past-midnight OT is capped at 23:59 and flagged', () => {
    const r = resolveDayClocks({
      weekday: 5, hasActivity: true,
      reportStart: null, reportEnd: null, otStart: min(22, 0), otEnd: min(1, 30),
    });
    expect(r.end).toBe(min(23, 59));
    expect(r.otCapped).toBe(true);
  });
});
