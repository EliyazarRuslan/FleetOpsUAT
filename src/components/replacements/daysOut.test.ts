import { describe, expect, it } from 'vitest';
import { POOL_DAYS_OUT_ALERT_DAYS, computeDaysOut, daysOutLabel, isDaysOutOverdue, poolDaysOutClass } from './daysOut';

describe('pool days-out emphasis', () => {
  it('stays neutral up to and including the threshold', () => {
    expect(isDaysOutOverdue(POOL_DAYS_OUT_ALERT_DAYS)).toBe(false);
    expect(poolDaysOutClass(3)).not.toContain('danger');
  });
  it('turns red only past the threshold', () => {
    expect(isDaysOutOverdue(POOL_DAYS_OUT_ALERT_DAYS + 1)).toBe(true);
    expect(poolDaysOutClass(POOL_DAYS_OUT_ALERT_DAYS + 1)).toContain('danger');
  });
  it('treats a missing count as not overdue', () => {
    expect(isDaysOutOverdue(null)).toBe(false);
    expect(isDaysOutOverdue(undefined)).toBe(false);
  });
});

describe('computeDaysOut', () => {
  // 11 Oct 2026, 09:00 SGT
  const now = new Date('2026-10-11T01:00:00Z');

  it('is today minus Date Out in Singapore days', () => {
    expect(computeDaysOut('2026-10-01', { now })).toBe(10);
    expect(computeDaysOut('2026-10-11', { now })).toBe(0);
  });
  it('reads a timestamp on the Singapore calendar', () => {
    // 2026-09-30T16:30Z is 1 Oct 00:30 in Singapore
    expect(computeDaysOut('2026-09-30T16:30:00.000Z', { now })).toBe(10);
    expect(computeDaysOut(new Date('2026-09-30T16:30:00.000Z'), { now })).toBe(10);
  });
  it('is null when there is no Date Out', () => {
    expect(computeDaysOut(null, { now })).toBeNull();
    expect(computeDaysOut(undefined, { now })).toBeNull();
    expect(computeDaysOut('  ', { now })).toBeNull();
  });
  it('is null for invalid, epoch/1900 and future dates — never negative', () => {
    expect(computeDaysOut('not a date', { now })).toBeNull();
    expect(computeDaysOut('2026-13-45', { now })).toBeNull();
    expect(computeDaysOut('1900-01-01', { now })).toBeNull();
    expect(computeDaysOut('1970-01-01T00:00:00.000Z', { now })).toBeNull();
    expect(computeDaysOut('2026-10-12', { now })).toBeNull();
  });
  it('is hidden for Available vehicles', () => {
    expect(computeDaysOut('2026-10-01', { now, status: 'Available' })).toBeNull();
    expect(computeDaysOut('2026-10-01', { now, status: ' AVAILABLE ' })).toBeNull();
    expect(computeDaysOut('2026-10-01', { now, status: 'Short Term' })).toBe(10);
  });
});

describe('daysOutLabel', () => {
  const now = new Date('2026-10-11T01:00:00Z');
  it('renders the count with a unit or an em dash', () => {
    expect(daysOutLabel('2026-10-01', { now })).toBe('10d');
    expect(daysOutLabel('2026-10-01', { now, unit: ' days' })).toBe('10 days');
    expect(daysOutLabel(null, { now })).toBe('—');
    expect(daysOutLabel('2026-10-01', { now, status: 'Available' })).toBe('—');
  });
});
