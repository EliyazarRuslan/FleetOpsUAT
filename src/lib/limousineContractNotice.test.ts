import { describe, expect, it } from 'vitest';
import { contractDaysLeft, daysLeftText } from './limousineContractNotice';

describe('contract days left', () => {
  it('counts valid days to the last day, today included', () => {
    expect(contractDaysLeft('2026-11-30', '2026-11-26')).toBe(5);
    expect(contractDaysLeft('2026-11-26', '2026-11-26')).toBe(1);
    expect(contractDaysLeft('2026-12-09', '2026-11-26')).toBe(14);
    expect(daysLeftText(5)).toBe('5 days left');
    expect(daysLeftText(1)).toBe('Last day today');
  });
});
