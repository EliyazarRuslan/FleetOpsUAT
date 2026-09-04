import { describe, expect, it } from 'vitest';
import { recoveryIdleMinutes } from './recoveryIdle';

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
