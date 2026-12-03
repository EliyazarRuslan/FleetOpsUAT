import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', () => ({ sql: {} }));
import { SAME_TRIP_DDL, SAME_TRIP_LOCK_TIMEOUT_MS, __resetSameTripCache, hasSameTripColumn, sameTripPrintTsql } from './schema';

const exec = (ready: number) => {
  const query = vi.fn().mockResolvedValue({ recordset: [{ ready }] });
  return { exec: { request: () => ({ query }) } as never, query };
};

describe('SAME_TRIP_DDL', () => {
  it('is guarded, additive and adds the column plus a plain (unfiltered) index', () => {
    for (const s of SAME_TRIP_DDL) {
      expect(s).toMatch(/^SET LOCK_TIMEOUT \d+;\s*IF /);
      expect(s).not.toMatch(/\bDROP\b|\bTRUNCATE\b|\bDELETE\b|\bUPDATE\b/i);
    }
    const all = SAME_TRIP_DDL.join('\n');
    expect(all).toContain('same_trip_id NVARCHAR(100) NULL');
    expect(all).toContain('IX_fc_detailing_jobs_same_trip_id');
    expect(all).not.toContain('same_trip_id IS NOT NULL');
  });
});

describe('SAME_TRIP_DDL lock timeout (final review 8)', () => {
  it('every statement gives up after 10 s instead of queueing behind a long reader', () => {
    expect(SAME_TRIP_LOCK_TIMEOUT_MS).toBe(10000);
    for (const s of SAME_TRIP_DDL) expect(s.startsWith('SET LOCK_TIMEOUT 10000;')).toBe(true);
  });

  it('the --print-tsql text says off-peak and carries the lock timeout', () => {
    const text = sameTripPrintTsql();
    expect(text).toMatch(/off-peak/i);
    expect(text).toContain(':on error exit');
    expect(text.match(/SET LOCK_TIMEOUT 10000;/g)).toHaveLength(SAME_TRIP_DDL.length);
    expect(text.match(/^GO$/gm)).toHaveLength(SAME_TRIP_DDL.length);
  });
});

describe('hasSameTripColumn', () => {
  beforeEach(() => { vi.useFakeTimers(); __resetSameTripCache(); });
  afterEach(() => { vi.useRealTimers(); });

  it('is false until the column exists, then true', async () => {
    const off = exec(0);
    expect(await hasSameTripColumn(off.exec)).toBe(false);
    __resetSameTripCache();
    expect(await hasSameTripColumn(exec(1).exec)).toBe(true);
  });

  it('caches the answer for about five minutes', async () => {
    const e = exec(0);
    await hasSameTripColumn(e.exec);
    await hasSameTripColumn(e.exec);
    expect(e.query).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5 * 60 * 1000 + 1);
    await hasSameTripColumn(e.exec);
    expect(e.query).toHaveBeenCalledTimes(2);
  });
});
