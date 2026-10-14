import { describe, expect, it } from 'vitest';
import { scheduleLabel } from './assignmentCard.helpers';

describe('scheduleLabel', () => {
  const date = '2026-10-13';

  it('shows every time shape as HH:MM', () => {
    expect(scheduleLabel({ detailDate: date, startTime: '0930', timeSlot: null })).toBe('Scheduled Tue, 13 Oct · 09:30');
    expect(scheduleLabel({ detailDate: date, startTime: '09:05', timeSlot: null })).toBe('Scheduled Tue, 13 Oct · 09:05');
    expect(scheduleLabel({ detailDate: date, startTime: '2:15 pm', timeSlot: null })).toBe('Scheduled Tue, 13 Oct · 14:15');
  });

  it('falls back to the slot, then to the date alone', () => {
    expect(scheduleLabel({ detailDate: date, startTime: '', timeSlot: 'AM' })).toBe('Scheduled Tue, 13 Oct · AM');
    expect(scheduleLabel({ detailDate: date, startTime: null, timeSlot: null })).toBe('Scheduled Tue, 13 Oct');
    expect(scheduleLabel({ detailDate: null, startTime: null, timeSlot: null })).toBeNull();
  });
});
