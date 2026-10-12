import { describe, expect, it } from 'vitest';
import type { CrewRow } from '@/lib/managementDashboard/types';
import { rankCrew } from './crewRank';

function row(name: string, completed: number, completionPct: number, rank = 0): CrewRow {
  return { mobileUserId: name, name, completed, completionPct, rank } as CrewRow;
}

describe('rankCrew', () => {
  const rows = [row('Ann', 10, 50, 1), row('Ben', 8, 100, 2), row('Cat', 8, 100, 2), row('Dan', 2, 90, 4)];

  it('ranks by completed, ties share a rank and the next skips', () => {
    expect(rankCrew(rows, 'completed').map((r) => [r.name, r.rank])).toEqual([
      ['Ann', 1], ['Ben', 2], ['Cat', 2], ['Dan', 4],
    ]);
  });

  it('recomputes ranks when sorted by completion %', () => {
    expect(rankCrew(rows, 'completionPct').map((r) => [r.name, r.rank])).toEqual([
      ['Ben', 1], ['Cat', 1], ['Dan', 3], ['Ann', 4],
    ]);
  });

  it('does not mutate the input', () => {
    const copy = rows.map((r) => ({ ...r }));
    rankCrew(rows, 'completionPct');
    expect(rows).toEqual(copy);
  });
});
