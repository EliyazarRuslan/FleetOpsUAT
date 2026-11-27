import { describe, expect, it } from 'vitest';
import { buildMonthToDate, hoursByDay, monthToDateSpan, workingDaysIn, type MtdInput } from './limousineMonthToDate';
import { composeBookingNotes, formatDropoffTimeLine, formatJobTypeLines, formatPickupTimeLine, formatServiceTypeLine, formatTripLine } from './limousineTrip';

const job = (o: { date: string; end?: string; service?: 'DISPOSAL' | 'TRANSFER'; from?: string; to?: string; type?: 'IN_HOUSE' | 'OUTSOURCE'; driver?: string; car?: string; status?: string }) => ({
  assetnum: o.car ?? '',
  start_date: o.date,
  end_date: o.end ?? o.date,
  status: o.status ?? 'PENDING',
  notes: composeBookingNotes([
    formatServiceTypeLine(o.service ?? 'DISPOSAL'),
    formatPickupTimeLine(o.from ?? '09:00'),
    ...(o.to ? [formatDropoffTimeLine(o.to)] : []),
    formatTripLine('PICKUP', 'NON_AIRPORT', 'Orchard'),
    ...(o.type ? formatJobTypeLines(o.type, { driverName: o.driver, vehicleName: o.car, sourceName: 'Top Limo', vehicleType: '13-Seater' }) : []),
  ], undefined),
});

const base: MtdInput = { month: '2026-11', today: '2026-11-26', bookings: [], chauffeurJobs: [], drivers: [], cars: [], holidays: [], workshop: [] };

describe('span and working days', () => {
  it('counts Mon–Fri from the 1st to today (the target grows through the week)', () => {
    expect(monthToDateSpan('2026-11', '2026-11-26')).toEqual({ from: '2026-11-01', to: '2026-11-26' });
    expect(workingDaysIn('2026-11-01', '2026-11-26', [])).toBe(19);
    expect(workingDaysIn('2026-11-01', '2026-11-26', ['2026-11-09', '2026-11-08'])).toBe(18);
  });

  it('a past month runs to its last day; a future month has not started', () => {
    expect(monthToDateSpan('2026-10', '2026-11-26')).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(monthToDateSpan('2026-12', '2026-11-26').to).toBeNull();
  });

  it('splits hours across midnight', () => {
    expect(hoursByDay('2026-11-02', '22:00', '2026-11-03', '02:30')).toEqual([['2026-11-02', 2], ['2026-11-03', 2.5]]);
  });
});

describe('buildMonthToDate', () => {
  it('job mix: Inhouse / Outsource with share of the month-to-date total; Chauffeur jobs by In-House / Farm-Out', () => {
    const r = buildMonthToDate({
      ...base,
      bookings: [
        job({ date: '2026-11-03', to: '12:00', type: 'IN_HOUSE', driver: 'Zaki', car: 'PD2757B' }),
        job({ date: '2026-11-04', to: '12:00', type: 'OUTSOURCE' }),
        job({ date: '2026-11-05', to: '12:00', type: 'OUTSOURCE', status: 'CANCELLED' }),
        job({ date: '2026-11-27', to: '12:00', type: 'IN_HOUSE', driver: 'Zaki', car: 'PD2757B' }),
      ],
      chauffeurJobs: [
        { jobDate: '2026-11-10', startTime: '09:00', endTime: '17:00', driverName: 'Rasul', status: 'PENDING' },
        { jobDate: '2026-11-11', startTime: '09:00', endTime: '17:00', driverName: null, status: 'PENDING', jobType: 'OUTSOURCE' },
      ],
    });
    expect(r.totalJobs).toBe(4);
    expect(r.jobMix).toEqual([
      { key: 'IN_HOUSE', label: 'Inhouse', jobs: 2, percent: 50 },
      { key: 'OUTSOURCE', label: 'Outsource', jobs: 2, percent: 50 },
    ]);
    expect(r.drivers.map((d) => d.name)).toEqual(['Rasul', 'Zaki']);
  });

  it('driver % = hours to date ÷ (44 h/week × working days ÷ 5); listed drivers with no hours show 0%', () => {
    const r = buildMonthToDate({
      ...base,
      drivers: ['Faiz', 'zaki'],
      bookings: [job({ date: '2026-11-02', from: '08:00', to: '18:00', type: 'IN_HOUSE', driver: 'Zaki', car: 'PD2757B' })],
      chauffeurJobs: [{ jobDate: '2026-11-07', startTime: '09:00', endTime: '17:00', driverName: ' zaki ', status: 'PENDING' }],
    });
    expect(r.workingDays).toBe(19);
    expect(r.targetHours).toBe(167.2);
    expect(r.drivers).toEqual([
      { name: 'Faiz', hours: 0, percent: 0 },
      { name: 'Zaki', hours: 18, percent: 10.77 },
    ]);
  });

  it('a Transfer with no DO time counts as 1 hour (split across midnight); an entered DO time wins', () => {
    const r = buildMonthToDate({
      ...base,
      bookings: [
        job({ date: '2026-11-02', service: 'TRANSFER', from: '09:00', type: 'IN_HOUSE', driver: 'Zaki', car: 'PD2757B' }),
        job({ date: '2026-11-03', service: 'TRANSFER', from: '23:30', type: 'IN_HOUSE', driver: 'Zaki', car: 'PD2757B' }),
        job({ date: '2026-11-04', service: 'TRANSFER', from: '09:00', to: '09:30', type: 'IN_HOUSE', driver: 'Zaki', car: 'PD2757B' }),
      ],
    });
    expect(r.drivers).toEqual([{ name: 'Zaki', hours: 2.5, percent: expect.any(Number) }]);
  });

  it('car days by hours used (<4, 4–8, >8), workshop days, and days used ÷ working days', () => {
    const r = buildMonthToDate({
      ...base,
      cars: ['PD2757B', 'SNZ1071K'],
      carTypes: { PD2757B: '13-Seater' },
      bookings: [
        job({ date: '2026-11-02', from: '09:00', to: '11:00', type: 'IN_HOUSE', driver: 'A', car: 'PD2757B' }),
        job({ date: '2026-11-02', from: '13:00', to: '16:00', type: 'IN_HOUSE', driver: 'B', car: 'pd 2757b' }),
        job({ date: '2026-11-03', from: '08:00', to: '18:00', type: 'IN_HOUSE', driver: 'A', car: 'PD2757B' }),
        job({ date: '2026-11-04', service: 'TRANSFER', from: '09:00', type: 'IN_HOUSE', driver: 'A', car: 'PD2757B' }),
      ],
      workshop: [{ plate: 'PD2757B', from: '2026-11-04', to: '2026-11-06' }, { plate: 'SNZ1071K', from: '2026-11-20', to: null }],
    });
    expect(r.cars).toEqual([
      { plate: 'PD2757B', label: '13-Seater (PD2757B)', short: 1, medium: 1, long: 1, workshop: 2, totalDays: 3, percent: 15.79 },
      { plate: 'SNZ1071K', label: 'SNZ1071K', short: 0, medium: 0, long: 0, workshop: 5, totalDays: 0, percent: 0 },
    ]);
  });

  it('a month not yet started has no working days and nothing counted', () => {
    const r = buildMonthToDate({ ...base, month: '2026-12', bookings: [job({ date: '2026-12-02', to: '12:00', type: 'OUTSOURCE' })] });
    expect(r).toMatchObject({ to: null, workingDays: 0, totalJobs: 0, jobMix: [{ jobs: 0 }, { jobs: 0 }] });
  });
});
