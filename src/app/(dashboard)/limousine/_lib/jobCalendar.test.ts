import { describe, expect, it } from 'vitest';
import { ALL, DEFAULT_CALENDAR_FILTERS, driversOf, filterCalendarJobs, jobsOnDay, monthWeeks, packLanes, segmentOnDay, shiftMonth, weekDays, weekStart, type CalendarJob } from './jobCalendar';

const job = (over: Partial<CalendarJob>): CalendarJob => ({
  id: 'j', kind: 'limousine', jobCode: '7P0AAH', company: 'ACME', accountId: 'acc-acme', companyName: 'Acme Holdings Pte Ltd', status: 'ASSIGNED', farmOut: false, editable: true, driver: null, vehicle: null,
  startDate: '2026-11-25', startTime: '09:00', endDate: '2026-11-25', endTime: '11:30', ...over,
});

describe('calendar grids', () => {
  it('weeks run Monday to Sunday', () => {
    expect(weekStart('2026-11-25')).toBe('2026-11-23'); // Wednesday → Monday
    expect(weekStart('2026-11-29')).toBe('2026-11-23'); // Sunday stays in the same week
    expect(weekDays('2026-12-31')).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
  });

  it('a month is whole weeks covering every one of its days', () => {
    const weeks = monthWeeks('2026-11-25');
    expect(weeks[0][0]).toBe('2026-10-26');
    expect(weeks.at(-1)!.at(-1)).toBe('2026-12-06');
    expect(weeks.flat().filter((d) => d.startsWith('2026-11'))).toHaveLength(30);
    // February 2027 starts on a Monday — no leading days.
    expect(monthWeeks('2027-02-10')[0][0]).toBe('2027-02-01');
  });

  it('moves by month, clamping to the last day', () => {
    expect(shiftMonth('2027-01-31', 1)).toBe('2027-02-28');
    expect(shiftMonth('2026-12-15', 1)).toBe('2027-01-15');
    expect(shiftMonth('2026-01-15', -1)).toBe('2025-12-15');
  });
});

describe('to-scale day timeline', () => {
  it('places a same-day job by its minutes', () => {
    expect(segmentOnDay(job({}), '2026-11-25')).toMatchObject({ start: 540, end: 690, continuesBefore: false, continuesAfter: false, openEnded: false });
    expect(segmentOnDay(job({}), '2026-11-26')).toBeNull();
  });

  it('splits a job that runs past midnight across both days', () => {
    const late = job({ startTime: '22:00', endDate: '2026-11-26', endTime: '02:00' });
    expect(segmentOnDay(late, '2026-11-25')).toMatchObject({ start: 1320, end: 1440, continuesAfter: true });
    expect(segmentOnDay(late, '2026-11-26')).toMatchObject({ start: 0, end: 120, continuesBefore: true });
    // Same end date but end before start (chauffeur style) also means the next day.
    expect(segmentOnDay(job({ startTime: '22:00', endTime: '02:00' }), '2026-11-26')).toMatchObject({ start: 0, end: 120 });
  });

  it('fills the days between for a multi-day job, and draws open-ended jobs an hour long', () => {
    const disposal = job({ startTime: '09:00', endDate: '2026-11-27', endTime: '18:00' });
    expect(segmentOnDay(disposal, '2026-11-26')).toMatchObject({ start: 0, end: 1440, continuesBefore: true, continuesAfter: true });
    expect(segmentOnDay(job({ endTime: null }), '2026-11-25')).toMatchObject({ start: 540, end: 600, openEnded: true });
    expect(segmentOnDay(job({ startTime: null }), '2026-11-25')).toBeNull();
  });

  it('stacks overlapping jobs into lanes', () => {
    const segs = [
      job({ id: 'a', startTime: '09:00', endTime: '11:00' }),
      job({ id: 'b', startTime: '10:00', endTime: '12:00' }),
      job({ id: 'c', startTime: '11:00', endTime: '13:00' }),
    ].map((j) => segmentOnDay(j, '2026-11-25')!);
    const lanes = packLanes(segs);
    expect(lanes.map((l) => l.map((x) => x.segment.job.id))).toEqual([['a', 'c'], ['b']]);
  });
});

describe('calendar filters', () => {
  const jobs = [
    job({ id: 'a', driver: 'Ali', vehicle: 'SNZ1071K', company: 'ACME' }), job({ id: 'b', driver: ' ali ', vehicle: 'snz 1071k', company: 'acme', status: 'COMPLETED' }),
    job({ id: 'c', driver: 'Ben Tan', company: 'Beta', accountId: 'acc-beta', companyName: 'Beta Logistics', farmOut: true }),
    job({ id: 'd', driver: null, company: 'Beta', accountId: 'acc-beta', companyName: 'Beta Logistics', status: 'UNASSIGNED' }),
  ];
  const ids = (f: Partial<typeof DEFAULT_CALENDAR_FILTERS>) => filterCalendarJobs(jobs, { ...DEFAULT_CALENDAR_FILTERS, ...f }).map((j) => j.id);
  it('lists each driver once, A–Z', () => {
    expect(driversOf(jobs)).toEqual(['Ali', 'Ben Tan']);
  });
  it('filters by driver, company and status (ignoring case / spacing), together', () => {
    expect(ids({})).toEqual(['a', 'b', 'c', 'd']);
    expect(ids({ driver: 'ALI' })).toEqual(['a', 'b']);
    expect(ids({ vehicle: 'SNZ1071K' })).toEqual(['a', 'b']);
    expect(ids({ vehicle: 'PD2757B' })).toEqual([]);
    // Company search: typed text in the code or the company name, or a picked account.
    expect(ids({ companyText: 'beta' })).toEqual(['c', 'd']);
    expect(ids({ companyText: 'logist' })).toEqual(['c', 'd']);
    expect(ids({ companyText: 'holdings' })).toEqual(['a', 'b']);
    expect(ids({ companyText: 'zzz' })).toEqual([]);
    expect(ids({ companyText: 'whatever was shown', accountId: 'acc-beta' })).toEqual(['c', 'd']);
    expect(ids({ status: 'ASSIGNED' })).toEqual(['a']);
    expect(ids({ status: 'FARM_OUT' })).toEqual(['c']);
    expect(ids({ accountId: 'acc-acme', status: 'COMPLETED' })).toEqual(['b']);
    expect(ids({ driver: ALL, companyText: 'Beta', status: 'UNASSIGNED' })).toEqual(['d']);
  });
});

describe('jobs on a day', () => {
  it('lists jobs touching the day, earliest first, carry-overs at the top and untimed last', () => {
    const jobs = [
      job({ id: 'late', jobCode: '7P0AAJ', startTime: '15:00', endTime: '16:00' }),
      job({ id: 'none', jobCode: '7P0AAK', startTime: null, endTime: null }),
      job({ id: 'early', jobCode: '7P0AAI', startTime: '07:00', endTime: '08:00' }),
      job({ id: 'carry', jobCode: '7P0AAZ', startDate: '2026-11-24', startTime: '22:00', endTime: '02:00' }),
      job({ id: 'other', startDate: '2026-11-26', endDate: '2026-11-26' }),
    ];
    expect(jobsOnDay(jobs, '2026-11-25').map((j) => j.id)).toEqual(['carry', 'early', 'late', 'none']);
  });

  it('an end at exactly midnight does not spill onto the next day', () => {
    const j = job({ startTime: '20:00', endDate: '2026-11-26', endTime: '00:00' });
    expect(jobsOnDay([j], '2026-11-26')).toEqual([]);
    expect(segmentOnDay(j, '2026-11-26')).toBeNull();
  });
});
