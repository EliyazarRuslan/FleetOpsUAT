import { describe, expect, it } from 'vitest';
import { startsInText, unassignedStartingSoon, type AlertCandidate } from './unassignedSoon';

const now = new Date('2026-12-07T08:00:00Z');
const at = (hoursFromNow: number) => new Date(now.getTime() + hoursFromNow * 3_600_000);
const job = (jobCode: string, start: Date | null, unassigned = true): AlertCandidate => ({ kind: 'limousine', id: jobCode, jobCode, start, unassigned });

describe('unassignedStartingSoon', () => {
  it('keeps Unassigned jobs starting within the next 24 hours, soonest first', () => {
    const jobs = [job('LATER', at(23.5)), job('SOON', at(1)), job('EDGE', at(24)), job('TOO-FAR', at(24.1))];
    expect(unassignedStartingSoon(jobs, now).map((j) => j.jobCode)).toEqual(['SOON', 'LATER', 'EDGE']);
  });
  it('leaves out assigned jobs, jobs already started and jobs with no start time', () => {
    const jobs = [job('ASSIGNED', at(2), false), job('STARTED', at(-0.5)), job('NO-TIME', null)];
    expect(unassignedStartingSoon(jobs, now)).toEqual([]);
  });
});

describe('startsInText', () => {
  it('reads minutes under an hour, else hours and padded minutes', () => {
    expect(startsInText(at(0.75), now)).toBe('in 45m');
    expect(startsInText(new Date(now.getTime() + (3 * 60 + 5) * 60_000), now)).toBe('in 3h 05m');
  });
});
