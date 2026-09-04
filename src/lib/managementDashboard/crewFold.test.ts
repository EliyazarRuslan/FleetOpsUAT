import { describe, expect, it } from 'vitest';
import { foldCrew, type CrewSource } from './crewFold';
import type { Window } from './types';

const WINDOW: Window = { from: '2026-09-01', to: '2026-09-03', grain: 'day', cat: 'all', month: '2026-09' };

function crew(over: Partial<CrewSource> & { mobileUserId: string; name: string }): CrewSource {
  return {
    assigned: [], completed: [], failedJobIds: [], workedDays: 0, otHours: 0, ...over,
  };
}

const j = (jobId: string, date = '2026-09-01', recovery = false) => ({ date, jobId, recovery });
const row = (p: ReturnType<typeof foldCrew>, name: string) => p.leaderboard.find((r) => r.name === name)!;

describe('foldCrew', () => {
  it('counts distinct jobs, the detailing/recovery split and the failed intersection', () => {
    const payload = foldCrew(
      [
        crew({
          mobileUserId: 'm1', name: 'Ali',
          assigned: [j('a'), j('b'), j('b', '2026-09-02'), j('c', '2026-09-02', true)],
          completed: [j('a'), j('a', '2026-09-02'), j('c', '2026-09-02', true)],
          failedJobIds: ['b', 'zz'],
          workedDays: 2, otHours: 3.5,
        }),
      ],
      WINDOW,
    );
    expect(row(payload, 'Ali')).toMatchObject({
      assigned: 3, completed: 2, failed: 1, detailing: 1, recovery: 1,
      completionPct: 66.7, workedDays: 2, avgPerWorkedDay: 1, otHours: 3.5, rank: 1,
    });
  });

  it('ranks by completed then completion %, with ties sharing a rank', () => {
    const payload = foldCrew(
      [
        crew({ mobileUserId: 'm1', name: 'Ali', assigned: [j('a'), j('b')], completed: [j('a'), j('b')] }),
        crew({ mobileUserId: 'm2', name: 'Bea', assigned: [j('c'), j('d')], completed: [j('c'), j('d')] }),
        crew({ mobileUserId: 'm3', name: 'Cy', assigned: [j('e'), j('f')], completed: [j('e')] }),
      ],
      WINDOW,
    );
    expect(payload.leaderboard.map((r) => [r.name, r.rank])).toEqual([['Ali', 1], ['Bea', 1], ['Cy', 3]]);
  });

  it('drops crew with no assigned and no completed work', () => {
    const payload = foldCrew(
      [crew({ mobileUserId: 'm1', name: 'Ali', assigned: [j('a')] }), crew({ mobileUserId: 'm2', name: 'Idle' })],
      WINDOW,
    );
    expect(payload.leaderboard.map((r) => r.name)).toEqual(['Ali']);
  });

  it('builds a completion trend over every bucket across all crew', () => {
    const payload = foldCrew(
      [
        crew({ mobileUserId: 'm1', name: 'Ali', assigned: [j('a'), j('b', '2026-09-02')], completed: [j('a')] }),
        crew({ mobileUserId: 'm2', name: 'Bea', assigned: [j('c')], completed: [j('c')] }),
      ],
      WINDOW,
    );
    expect(payload.completionTrend.map((p) => p.key)).toEqual(['2026-09-01', '2026-09-02', '2026-09-03']);
    expect(payload.completionTrend[0]).toMatchObject({ label: '1 Sep', assigned: 2, completed: 2, completionPct: 100 });
    expect(payload.completionTrend[1]).toMatchObject({ assigned: 1, completed: 0, completionPct: 0 });
    expect(payload.completionTrend[2]).toMatchObject({ assigned: 0, completed: 0, completionPct: 0 });
  });

  it('a completed job with no dispatch still counts as handled, so completion % caps at 100', () => {
    const payload = foldCrew(
      [crew({ mobileUserId: 'm1', name: 'Ali', assigned: [j('a')], completed: [j('a'), j('z', '2026-09-02')] })],
      WINDOW,
    );
    expect(row(payload, 'Ali')).toMatchObject({ assigned: 2, completed: 2, completionPct: 100 });
    expect(payload.completionTrend[1]).toMatchObject({ assigned: 1, completed: 1, completionPct: 100 });
  });

  it('cat=recovery keeps only recovery jobs', () => {
    const payload = foldCrew(
      [
        crew({
          mobileUserId: 'm1', name: 'Ali',
          assigned: [j('a'), j('b', '2026-09-01', true)],
          completed: [j('b', '2026-09-01', true)],
        }),
      ],
      { ...WINDOW, cat: 'recovery' },
    );
    expect(row(payload, 'Ali')).toMatchObject({ assigned: 1, completed: 1, recovery: 1, detailing: 0 });
  });

  it('flags a partial window so the UI can hide worked days and OT', () => {
    expect(foldCrew([], WINDOW, { partial: true }).partial).toBe(true);
    expect(foldCrew([], WINDOW).partial).toBe(false);
  });
});
