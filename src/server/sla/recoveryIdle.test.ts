import { describe, expect, it } from 'vitest';
import { recoveryIdleMinutes, sqlWallClockToInstant } from './recoveryIdle';

const MIN = 60_000;
const SGT_OFFSET_MIN = 480;

describe('recoveryIdleMinutes', () => {
  const utcNow = Date.parse('2026-09-01T01:15:00.000Z');
  const sgtNow = utcNow + SGT_OFFSET_MIN * MIN;

  it('does not add 8 hours to a Prisma UTC write from a few minutes ago', () => {
    const reportedAt = utcNow - 2 * MIN;
    expect(recoveryIdleMinutes(reportedAt, utcNow, sgtNow)).toBe(2);
  });

  it('keeps a GETDATE() SGT write from a few minutes ago on the SGT clock', () => {
    const reportedAt = sgtNow - 2 * MIN;
    expect(recoveryIdleMinutes(reportedAt, utcNow, sgtNow)).toBe(2);
  });

  it('ages a Prisma UTC write that is several hours old against UTC', () => {
    const reportedAt = utcNow - 90 * MIN;
    expect(recoveryIdleMinutes(reportedAt, utcNow, sgtNow)).toBe(90);
  });
});

describe('sqlWallClockToInstant', () => {
  const now = Date.UTC(2026, 9, 2, 7, 40, 0);

  it('keeps a UTC clock face that matches now', () => {
    const clock = new Date(2026, 9, 2, 7, 40, 0);
    expect(sqlWallClockToInstant(clock, now).toISOString()).toBe('2026-10-02T07:40:00.000Z');
  });

  it('shifts a Singapore wall clock that is 8 hours ahead back to the real instant', () => {
    const clock = new Date(2026, 9, 2, 15, 40, 0);
    expect(sqlWallClockToInstant(clock, now).toISOString()).toBe('2026-10-02T07:40:00.000Z');
  });
});
