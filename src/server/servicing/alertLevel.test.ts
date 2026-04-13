import { describe, it, expect } from 'vitest';
import { computeServicingAlertLevel } from './alertLevel';

const today = new Date('2026-04-10');

function daysFromToday(days: number): Date {
  return new Date(today.getTime() + days * 86_400_000);
}

describe('computeServicingAlertLevel', () => {
  it('returns NOT_DUE when > 21 days away', () => {
    const result = computeServicingAlertLevel(daysFromToday(22), today);
    expect(result.level).toBe('NOT_DUE');
    expect(result.color).toBe('green');
    expect(result.daysUntilDue).toBe(22);
  });

  it('returns NOT_DUE when 30 days away', () => {
    const result = computeServicingAlertLevel(daysFromToday(30), today);
    expect(result.level).toBe('NOT_DUE');
  });

  it('returns DUE_SOON at exactly 21 days', () => {
    const result = computeServicingAlertLevel(daysFromToday(21), today);
    expect(result.level).toBe('DUE_SOON');
    expect(result.color).toBe('yellow');
    expect(result.daysUntilDue).toBe(21);
  });

  it('returns DUE_SOON at 1 day', () => {
    const result = computeServicingAlertLevel(daysFromToday(1), today);
    expect(result.level).toBe('DUE_SOON');
    expect(result.daysUntilDue).toBe(1);
  });

  it('returns SERVICING_DUE at exactly 0 days (due today)', () => {
    const result = computeServicingAlertLevel(daysFromToday(0), today);
    expect(result.level).toBe('SERVICING_DUE');
    expect(result.color).toBe('orange');
    expect(result.daysUntilDue).toBe(0);
  });

  it('returns SERVICING_DUE at -13 days', () => {
    const result = computeServicingAlertLevel(daysFromToday(-13), today);
    expect(result.level).toBe('SERVICING_DUE');
    expect(result.daysUntilDue).toBe(-13);
  });

  it('returns OVERDUE at exactly -14 days', () => {
    const result = computeServicingAlertLevel(daysFromToday(-14), today);
    expect(result.level).toBe('OVERDUE');
    expect(result.color).toBe('red');
    expect(result.daysUntilDue).toBe(-14);
  });

  it('returns OVERDUE at -30 days', () => {
    const result = computeServicingAlertLevel(daysFromToday(-30), today);
    expect(result.level).toBe('OVERDUE');
    expect(result.daysUntilDue).toBe(-30);
  });
});
