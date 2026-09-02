import { describe, expect, it } from 'vitest';
import { isNominatedLead, weekStartSg, type SrtWeekLead } from './srtWeekLead';

const lead = (over: Partial<SrtWeekLead> = {}): SrtWeekLead => ({
  weekStart: '2026-08-31',
  mobileUserId: 'mu_lead',
  webUserId: 15,
  name: 'Ken',
  email: 'ken@example.com',
  assignedBy: 'cce@example.com',
  ...over,
});

describe('weekStartSg', () => {
  it('returns the Monday of a mid-week SGT date', () => {
    // 2026-08-19 12:00 SGT (Wednesday)
    expect(weekStartSg(new Date('2026-08-19T04:00:00Z'))).toBe('2026-08-17');
  });

  it('returns the same day on a Monday', () => {
    // 2026-08-17 09:00 SGT (Monday)
    expect(weekStartSg(new Date('2026-08-17T01:00:00Z'))).toBe('2026-08-17');
  });

  it('keeps Sunday inside the running week (Monday-start)', () => {
    // 2026-08-23 12:00 SGT (Sunday) → still the week of the 17th
    expect(weekStartSg(new Date('2026-08-23T04:00:00Z'))).toBe('2026-08-17');
  });

  it('rolls over at SGT midnight, not UTC midnight', () => {
    // 2026-08-23 17:00 UTC = 2026-08-24 01:00 SGT (Monday) → new week
    expect(weekStartSg(new Date('2026-08-23T17:00:00Z'))).toBe('2026-08-24');
  });
});

describe('isNominatedLead', () => {
  it('matches the nominated mobile user id', () => {
    expect(isNominatedLead(lead(), { id: 'mu_lead', email: 'other@example.com' })).toBe(true);
  });

  it('matches the nominated email case-insensitively', () => {
    expect(isNominatedLead(lead(), { id: 'someone-else', email: 'Ken@Example.com' })).toBe(true);
  });

  it('does not match a different crew login', () => {
    expect(
      isNominatedLead(lead(), { id: 'mu_team', email: 'gbcrgoldbell@gmail.com' }),
    ).toBe(false);
  });
});
