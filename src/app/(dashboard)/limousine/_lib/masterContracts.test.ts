import { describe, expect, it } from 'vitest';
import { MASTER_CREDITS_MAX } from '@/lib/limousineAccountRates';
import { masterAccountLabel, masterPeriodOptionLabel, parseCreditsInput, singaporeDate } from './masterContracts';

describe('singaporeDate', () => {
  it('reads the calendar day in Singapore, not UTC', () => {
    expect(singaporeDate(new Date('2026-12-08T17:30:00Z'))).toBe('2026-12-09');
    expect(singaporeDate(new Date('2026-12-08T15:30:00Z'))).toBe('2026-12-08');
  });
});

describe('parseCreditsInput', () => {
  it('keeps digits, caps at the maximum, blank is none', () => {
    expect(parseCreditsInput('1a2')).toBe(12);
    expect(parseCreditsInput('')).toBeNull();
    expect(parseCreditsInput('9'.repeat(20))).toBe(Math.min(Number('9'.repeat(String(MASTER_CREDITS_MAX).length)), MASTER_CREDITS_MAX));
  });
});

describe('labels', () => {
  it('names an account by code, company, then person', () => {
    expect(masterAccountLabel({ account_code: 'GB01', company_name: 'GBCR', first_name: 'A', last_name: 'B' })).toBe('GB01');
    expect(masterAccountLabel({ account_code: null, company_name: '', first_name: 'Ali', last_name: 'Tan' })).toBe('Ali Tan');
    expect(masterAccountLabel({ company_name: '', first_name: '', last_name: '' })).toBe('Unnamed account');
  });
  it('reads a period, open-ended as Ongoing', () => {
    expect(masterPeriodOptionLabel({ effectiveFrom: '2026-11-01', effectiveTo: null })).toMatch(/ – Ongoing$/);
  });
});
