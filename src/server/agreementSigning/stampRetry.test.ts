import { describe, expect, it } from 'vitest';
import { stampRetryDue } from './stampRetry';

const NOW = Date.parse('2026-12-18T04:00:00Z');
const row = (stampStatus: 'pending' | 'failed' | 'done' | null, agoMs: number, status = 'signed' as const) =>
  ({ status, stampStatus, updatedAt: new Date(NOW - agoMs) });

describe('stampRetryDue', () => {
  it('retries a failed stamp from 30 s on', () => {
    expect(stampRetryDue(row('failed', 29_999), NOW)).toBe(false);
    expect(stampRetryDue(row('failed', 30_000), NOW)).toBe(true);
  });

  it('retries a pending stamp from 60 s on', () => {
    expect(stampRetryDue(row('pending', 59_999), NOW)).toBe(false);
    expect(stampRetryDue(row('pending', 60_000), NOW)).toBe(true);
  });

  it('never retries a done stamp or an unsigned row', () => {
    expect(stampRetryDue(row('done', 3_600_000), NOW)).toBe(false);
    expect(stampRetryDue({ status: 'awaiting', stampStatus: 'failed', updatedAt: new Date(0) }, NOW)).toBe(false);
  });
});
