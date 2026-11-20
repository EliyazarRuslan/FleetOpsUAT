import { describe, expect, it } from 'vitest';
import { daysBetweenYmd, repeatEndDate, shiftYmd, withJobCode } from './limousineRepeat';
import { composeBookingNotes, formatJobCodeLine, formatPickupTimeLine, formatServiceTypeLine, jobCodeOf, parseLimousineNotes } from './limousineTrip';

describe('limousine repeat helpers', () => {
  it('shifts dates across month and year ends', () => {
    expect(shiftYmd('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftYmd('2028-02-28', 1)).toBe('2028-02-29');
    expect(daysBetweenYmd('2026-11-20', '2026-11-22')).toBe(2);
  });

  it('keeps the source span from the new start date', () => {
    expect(repeatEndDate('2026-11-20', '2026-11-20', '2026-12-01')).toBe('2026-12-01');
    expect(repeatEndDate('2026-11-20', '2026-11-22', '2026-12-31')).toBe('2027-01-02');
  });

  it('swaps only the Job code line, leaving the rest of the notes identical', () => {
    const notes = composeBookingNotes([formatJobCodeLine('7P0AAH'), formatServiceTypeLine('TRANSFER'), formatPickupTimeLine('14:05')], 'Meet at door 3');
    const copy = withJobCode(notes, '7P0AAI');
    expect(jobCodeOf(copy)).toBe('7P0AAI');
    expect(copy.replace('7P0AAI', '7P0AAH')).toBe(notes);
    expect(parseLimousineNotes(copy).pickupTime).toBe('14:05');
  });

  it('prepends a Job code line when the source had none', () => {
    const notes = composeBookingNotes([formatServiceTypeLine('TRANSFER')], undefined);
    expect(jobCodeOf(withJobCode(notes, '7P0AAI'))).toBe('7P0AAI');
  });
});

describe('repeated jobs and mileage', () => {
  it('drops the header mileage lines, keeping everything else', async () => {
    const { formatJobTypeLines, withoutMileageLines } = await import('./limousineTrip');
    const notes = composeBookingNotes([
      formatJobCodeLine('7P0AAH'), formatServiceTypeLine('TRANSFER'),
      ...formatJobTypeLines('IN_HOUSE', { driverName: 'Ali', vehicleName: 'SNZ1071K', startMileage: 100, endMileage: 150, vehicleType: 'AVF/D9' }),
    ], 'Check odometer at depot');
    const stripped = withoutMileageLines(notes);
    expect(parseLimousineNotes(stripped)).toMatchObject({ startMileage: null, endMileage: null, driverName: 'Ali', vehicleType: 'AVF/D9', notes: 'Check odometer at depot' });
    expect(stripped.split('\n')).toHaveLength(notes.split('\n').length - 2);
  });
});
