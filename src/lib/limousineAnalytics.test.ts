import { describe, expect, it } from 'vitest';
import {
  composeBookingNotes,
  formatDropoffTimeLine,
  formatJobTypeLines,
  formatPickupTimeLine,
  formatServiceTypeLine,
} from './limousineTrip';
import { buildLimousineAnalytics } from './limousineAnalytics';

describe('buildLimousineAnalytics', () => {
  it('groups completed Limousine and Chauffeur job hours by month and driver/car', () => {
    const notes = composeBookingNotes([
      formatServiceTypeLine('DISPOSAL'),
      formatPickupTimeLine('09:00'),
      formatDropoffTimeLine('12:30'),
      ...formatJobTypeLines('IN_HOUSE', { driverName: 'Alex Tan', vehicleName: 'SBA1234A' }),
    ], undefined);

    const report = buildLimousineAnalytics(
      [{
        assetnum: 'SBA1234A',
        start_date: '2026-03-12',
        end_date: '2026-03-12',
        status: 'COMPLETED',
        notes,
      }],
      [{
        jobDate: '2026-03-15',
        startTime: '09:00',
        endTime: '17:00',
        driverName: ' alex   tan ',
        status: 'COMPLETED',
      }],
      new Date('2026-04-01T00:00:00Z'),
    );

    expect(report.drivers).toEqual([
      { month: '2026-03', name: 'Alex Tan', hours: 8, source: 'chauffeur' },
      { month: '2026-03', name: 'Alex Tan', hours: 3.5, source: 'limousine' },
      { month: '2026-03', name: 'Alex Tan', hours: 11.5, source: 'total' },
    ]);
    expect(report.cars).toEqual([
      { month: '2026-03', name: 'SBA1234A', hours: 3.5, source: 'car' },
    ]);
  });

  it('excludes non-completed jobs; a Transfer with no DO time counts as 1 hour', () => {
    const disposal = composeBookingNotes([
      formatServiceTypeLine('DISPOSAL'),
      formatPickupTimeLine('09:00'),
      formatDropoffTimeLine('12:00'),
      ...formatJobTypeLines('IN_HOUSE', { driverName: 'Alex', vehicleName: 'SBA1234A' }),
    ], undefined);
    const transfer = composeBookingNotes([
      formatServiceTypeLine('TRANSFER'),
      formatPickupTimeLine('09:00'),
      ...formatJobTypeLines('IN_HOUSE', { driverName: 'Alex', vehicleName: 'SBA1234A' }),
    ], undefined);

    const report = buildLimousineAnalytics([
      { assetnum: 'SBA1234A', start_date: '2026-03-12', end_date: '2026-03-12', status: 'PENDING', notes: disposal },
      { assetnum: 'SBA1234A', start_date: '2026-03-13', end_date: '2026-03-13', status: 'COMPLETED', notes: transfer },
    ], [], new Date('2026-04-01T00:00:00Z'));

    expect(report.drivers).toEqual([
      { month: '2026-03', name: 'Alex', hours: 1, source: 'limousine' },
      { month: '2026-03', name: 'Alex', hours: 1, source: 'total' },
    ]);
    expect(report.cars).toEqual([{ month: '2026-03', name: 'SBA1234A', hours: 1, source: 'car' }]);
  });

  it('includes a completed overnight Transfer in its pickup month, using the following-day end date', () => {
    const transfer = composeBookingNotes([
      formatServiceTypeLine('TRANSFER'),
      formatPickupTimeLine('22:00'),
      formatDropoffTimeLine('02:00'),
      ...formatJobTypeLines('IN_HOUSE', { driverName: 'Alex Tan', vehicleName: 'SBA1234A' }),
    ], undefined);
    const report = buildLimousineAnalytics([{
      assetnum: 'SBA1234A',
      start_date: '2026-03-31',
      end_date: '2026-04-01',
      status: 'COMPLETED',
      notes: transfer,
    }], [], new Date('2026-04-05T00:00:00Z'));

    expect(report.drivers).toEqual([
      { month: '2026-03', name: 'Alex Tan', hours: 4, source: 'limousine' },
      { month: '2026-03', name: 'Alex Tan', hours: 4, source: 'total' },
    ]);
    expect(report.cars).toEqual([
      { month: '2026-03', name: 'SBA1234A', hours: 4, source: 'car' },
    ]);
  });
});
