import { describe, expect, it } from 'vitest';
import { cceLabel, cleanCce } from './cceDisplay';

describe('cleanCce', () => {
  it.each([null, undefined, '', '   ', '#N/A', '#n/a', ' N/A ', 'NA', '-', '—', '#REF!', 'null'])('treats %p as unassigned', (value) => {
    expect(cleanCce(value)).toBeNull();
  });

  it('keeps and trims real names', () => {
    expect(cleanCce('  Shirleen Chiu ')).toBe('Shirleen Chiu');
    expect(cleanCce('NAOMI')).toBe('NAOMI');
  });
});

describe('cceLabel', () => {
  it('falls back to Unassigned', () => {
    expect(cceLabel('#N/A')).toBe('Unassigned');
    expect(cceLabel('Ravi')).toBe('Ravi');
  });
});
