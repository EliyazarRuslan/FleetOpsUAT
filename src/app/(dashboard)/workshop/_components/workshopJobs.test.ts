import { describe, expect, it } from 'vitest';
import { formatDurationDays, repairTypeLabel } from './workshopJobs';

describe('formatDurationDays', () => {
  it('shows "<1d" instead of "0.0d" under a day', () => {
    expect(formatDurationDays(0)).toBe('<1d');
    expect(formatDurationDays(0.04)).toBe('<1d');
    expect(formatDurationDays(0.99)).toBe('<1d');
  });
  it('shows one decimal between 1 and 10 days', () => {
    expect(formatDurationDays(1)).toBe('1.0d');
    expect(formatDurationDays(1.14)).toBe('1.1d');
    expect(formatDurationDays(9.94)).toBe('9.9d');
  });
  it('shows whole days from 10 days, including values that round up to 10', () => {
    expect(formatDurationDays(9.96)).toBe('10d');
    expect(formatDurationDays(12.4)).toBe('12d');
  });
  it('treats non-finite input as under a day', () => {
    expect(formatDurationDays(Number.NaN)).toBe('<1d');
  });
});

describe('repairTypeLabel', () => {
  it('uses sentence-case labels and falls back for unknown codes', () => {
    expect(repairTypeLabel('BODY_WORK')).toBe('Body work');
    expect(repairTypeLabel('LTA_INSPECTION')).toBe('LTA inspection');
    expect(repairTypeLabel('TYRE_CHANGE')).toBe('Tyre change');
  });
});
