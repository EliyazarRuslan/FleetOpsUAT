import { describe, expect, it } from 'vitest';
import { foldCce, type CceSource } from './cceFold';
import type { Window } from './types';

const WINDOW: Window = { from: '2026-09-01', to: '2026-09-03', grain: 'day', cat: 'all', month: '2026-09' };
const TODAY = '2026-09-02';

function job(over: Partial<CceSource> & { id: string }): CceSource {
  return {
    ref: `DT-${over.id}`,
    slot: '0930',
    status: 'PENDING',
    createdAt: '2026-09-01',
    updatedAt: '2026-09-01',
    vehicle: null,
    company: null,
    cce: 'Ben',
    cceEmail: 'ben@gbcr.com',
    crew: [],
    ...over,
  };
}

const row = (p: ReturnType<typeof foldCce>, name: string) => p.leaderboard.find((r) => r.name === name)!;

describe('foldCce', () => {
  it('falls back to Unassigned when no creator resolved', () => {
    const payload = foldCce([job({ id: '1', cce: null, cceEmail: null })], WINDOW, TODAY, {});
    expect(payload.leaderboard).toHaveLength(1);
    expect(payload.leaderboard[0]).toMatchObject({ name: 'Unassigned', email: null, month: 1 });
  });

  it('builds one manpower point per bucket with active CCE and average', () => {
    const payload = foldCce(
      [
        job({ id: '1', cce: 'Ben' }),
        job({ id: '2', cce: 'Ben' }),
        job({ id: '3', cce: 'Sam', cceEmail: 'sam@gbcr.com' }),
        job({ id: '4', cce: 'Ben', createdAt: '2026-09-02' }),
      ],
      WINDOW,
      TODAY,
      {},
    );
    expect(payload.manpower.map((m) => m.key)).toEqual(['2026-09-01', '2026-09-02', '2026-09-03']);
    expect(payload.manpower[0]).toMatchObject({ label: '1 Sep', activeCce: 2, jobs: 3, avgPerCce: 1.5 });
    expect(payload.manpower[1]).toMatchObject({ activeCce: 1, jobs: 1, avgPerCce: 1 });
    expect(payload.manpower[2]).toMatchObject({ activeCce: 0, jobs: 0, avgPerCce: 0 });
  });

  it('ranks the leaderboard by month volume with per-active-day average and today count', () => {
    const payload = foldCce(
      [
        job({ id: '1', cce: 'Ben' }),
        job({ id: '2', cce: 'Ben' }),
        job({ id: '3', cce: 'Ben', createdAt: '2026-09-02' }),
        job({ id: '4', cce: 'Sam', cceEmail: 'sam@gbcr.com', createdAt: '2026-09-02' }),
      ],
      WINDOW,
      TODAY,
      { Ben: 7 },
    );
    expect(payload.leaderboard.map((r) => r.name)).toEqual(['Ben', 'Sam']);
    expect(row(payload, 'Ben')).toMatchObject({
      month: 3, activeDays: 2, avgPerActiveDay: 1.5, today: 1, dispatched: 7, email: 'ben@gbcr.com',
    });
    expect(row(payload, 'Sam')).toMatchObject({ month: 1, activeDays: 1, avgPerActiveDay: 1, dispatched: 0 });
  });

  it('sparkline is 30 daily counts ending at window.to whatever the grain', () => {
    const payload = foldCce(
      [job({ id: '1', createdAt: '2026-08-20' }), job({ id: '2', createdAt: '2026-09-03' })],
      { ...WINDOW, grain: 'week' },
      TODAY,
      {},
    );
    const spark = payload.leaderboard[0].spark;
    expect(spark).toHaveLength(30);
    expect(spark[29]).toBe(1); // 2026-09-03 is window.to
    expect(spark[15]).toBe(1); // 2026-08-20
    expect(spark.reduce((a, b) => a + b, 0)).toBe(2);
  });

  it('matrix rows follow leaderboard order, cols are bucket labels', () => {
    const payload = foldCce(
      [job({ id: '1', cce: 'Ben' }), job({ id: '2', cce: 'Ben' }), job({ id: '3', cce: 'Sam', createdAt: '2026-09-03' })],
      WINDOW,
      TODAY,
      {},
    );
    expect(payload.matrix.rows).toEqual(['Ben', 'Sam']);
    expect(payload.matrix.cols).toEqual(['1 Sep', '2 Sep', '3 Sep']);
    expect(payload.matrix.matrix).toEqual([[2, 0, 0], [0, 0, 1]]);
  });

  it('drops creators whose only jobs fall outside the window', () => {
    const payload = foldCce(
      [job({ id: '1', cce: 'Ben' }), job({ id: '2', cce: 'Old', createdAt: '2026-08-20' })],
      WINDOW,
      TODAY,
      {},
    );
    expect(payload.leaderboard.map((r) => r.name)).toEqual(['Ben']);
    expect(payload.matrix.rows).toEqual(['Ben']);
  });

  it('honours the category filter', () => {
    const payload = foldCce(
      [job({ id: '1', cce: 'Ben', slot: 'BREAKDOWN' }), job({ id: '2', cce: 'Sam' })],
      { ...WINDOW, cat: 'recovery' },
      TODAY,
      {},
    );
    expect(payload.leaderboard.map((r) => r.name)).toEqual(['Ben']);
  });
});
