import { describe, expect, it } from 'vitest';
import { daysLeftNumber, fixKnownTypos, fmtDaysLeft } from './fleetDisplay';

describe('fmtDaysLeft', () => {
  it('formats whole and decimal day counts', () => {
    expect(fmtDaysLeft(197)).toBe('197d');
    expect(fmtDaysLeft('197.0')).toBe('197d');
    expect(fmtDaysLeft('-3')).toBe('-3d');
    expect(fmtDaysLeft(0)).toBe('0d');
  });
  it('shows a dash for blanks and spreadsheet errors, never "#N/Ad"', () => {
    expect(fmtDaysLeft('#N/A')).toBe('—');
    expect(fmtDaysLeft('')).toBe('—');
    expect(fmtDaysLeft(null)).toBe('—');
    expect(fmtDaysLeft(undefined)).toBe('—');
    expect(fmtDaysLeft('abc')).toBe('—');
  });
});

describe('daysLeftNumber', () => {
  it('is the number, or null when it is not one', () => {
    expect(daysLeftNumber('-4')).toBe(-4);
    expect(daysLeftNumber('#N/A')).toBeNull();
    expect(daysLeftNumber('  ')).toBeNull();
  });
});

describe('fixKnownTypos', () => {
  it('corrects "competed" to "completed", keeping the first letter case', () => {
    expect(fixKnownTypos('Repair competed')).toBe('Repair completed');
    expect(fixKnownTypos('Competed on 2 Oct')).toBe('Completed on 2 Oct');
    expect(fixKnownTypos('COMPETED')).toBe('COMPLETED');
  });
  it('leaves other words alone', () => {
    expect(fixKnownTypos('competition entry')).toBe('competition entry');
    expect(fixKnownTypos(null)).toBe('');
  });
});
