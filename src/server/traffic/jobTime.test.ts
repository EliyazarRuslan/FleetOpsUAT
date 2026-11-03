import { afterEach, describe, expect, it } from 'vitest';
import { trafficJobTime } from './jobTime';

const ORIGINAL_TZ = process.env.TZ;

afterEach(() => {
  process.env.TZ = ORIGINAL_TZ;
});

describe('trafficJobTime', () => {
  it.each(['UTC', 'America/New_York', 'Asia/Singapore'])(
    'renders the Singapore wall time when the process runs in %s',
    (zone) => {
      process.env.TZ = zone;
      // 01:30 UTC is 09:30 in Singapore (UTC+08:00, no DST).
      expect(trafficJobTime(new Date('2026-10-11T01:30:00Z'))).toBe('09:30');
      // Late UTC evening crosses into the next Singapore morning.
      expect(trafficJobTime(new Date('2026-10-11T17:05:00Z'))).toBe('01:05');
    },
  );

  it('shows TBD when the job has no scheduled start', () => {
    expect(trafficJobTime(null)).toBe('TBD');
    expect(trafficJobTime(undefined)).toBe('TBD');
  });
});
