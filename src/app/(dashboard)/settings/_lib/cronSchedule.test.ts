import { describe, expect, it } from 'vitest';
import { describeCron, nextCronRun, parseCron } from './cronSchedule';

describe('parseCron', () => {
  it('rejects anything that is not five valid fields', () => {
    expect(parseCron('0 2 * *')).toBeNull();
    expect(parseCron('61 2 * * *')).toBeNull();
    expect(parseCron('0 24 * * *')).toBeNull();
    expect(parseCron('x 2 * * *')).toBeNull();
    expect(parseCron('*/0 * * * *')).toBeNull();
  });
  it('accepts lists, ranges, steps and names', () => {
    expect(parseCron('0,30 8-18/2 1 JAN-MAR MON-FRI')).not.toBeNull();
    expect(parseCron('0 0 * * 7')?.dow.has(0)).toBe(true);
  });
});

describe('describeCron', () => {
  it.each([
    ['0 2 * * *', 'Every day at 02:00'],
    ['30 20 * * *', 'Every day at 20:30'],
    ['0 8,20 * * *', 'Every day at 08:00 and 20:00'],
    ['* * * * *', 'Every minute'],
    ['*/15 * * * *', 'Every 15 minutes'],
    ['5 * * * *', 'Every hour at :05'],
    ['0 */6 * * *', 'Every 6 hours at :00'],
    ['0 9 * * 1', 'Every Monday at 09:00'],
    ['0 9 * * 1-5', 'Every weekday at 09:00'],
    ['0 9 * * 0,6', 'Every Saturday and Sunday at 09:00'],
    ['0 6 1 * *', 'On day 1 of every month at 06:00'],
  ])('%s → %s', (expr, text) => {
    expect(describeCron(expr)).toBe(text);
  });
  it('falls back to a generic line for unusual shapes, and flags invalid ones', () => {
    expect(describeCron('0 9 1 JAN *')).toBe('Custom schedule');
    expect(describeCron('nope')).toBeNull();
  });
});

describe('nextCronRun', () => {
  // 2026-10-12 10:15 SGT = 02:15 UTC
  const from = new Date('2026-10-12T02:15:00Z');

  it('finds the next daily run later today in the job timezone', () => {
    expect(nextCronRun('30 20 * * *', from, 'Asia/Singapore')?.toISOString()).toBe('2026-10-12T12:30:00.000Z');
  });
  it('rolls over to tomorrow once today’s time has passed', () => {
    expect(nextCronRun('0 2 * * *', from, 'Asia/Singapore')?.toISOString()).toBe('2026-10-12T18:00:00.000Z');
  });
  it('never returns the current minute', () => {
    expect(nextCronRun('15 10 * * *', from, 'Asia/Singapore')?.toISOString()).toBe('2026-10-13T02:15:00.000Z');
  });
  it('handles steps', () => {
    expect(nextCronRun('*/20 * * * *', from, 'Asia/Singapore')?.toISOString()).toBe('2026-10-12T02:20:00.000Z');
  });
  it('honours day-of-week (2026-10-12 is a Monday)', () => {
    expect(nextCronRun('0 9 * * 3', from, 'Asia/Singapore')?.toISOString()).toBe('2026-10-14T01:00:00.000Z');
  });
  it('treats a restricted day-of-month OR day-of-week like cron does', () => {
    expect(nextCronRun('0 9 20 * 3', from, 'Asia/Singapore')?.toISOString()).toBe('2026-10-14T01:00:00.000Z');
  });
  it('uses the job timezone', () => {
    expect(nextCronRun('0 2 * * *', from, 'UTC')?.toISOString()).toBe('2026-10-13T02:00:00.000Z');
  });
  it('returns null for an invalid expression or timezone', () => {
    expect(nextCronRun('bad', from, 'Asia/Singapore')).toBeNull();
    expect(nextCronRun('0 2 * * *', from, 'Mars/Base')).toBeNull();
  });
  it('returns null for a date that never comes', () => {
    expect(nextCronRun('0 0 31 2 *', from, 'Asia/Singapore')).toBeNull();
  });
});
