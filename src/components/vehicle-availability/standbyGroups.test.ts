import { describe, expect, it } from 'vitest';
import { groupStandby, matchesPlate, type StandbyRow } from './standbyGroups';

function row(id: number, vehicleNo: string, category: string | null): StandbyRow {
  return { id, vehicleNo, category, source: null, addedBy: null, createdAt: '', makeModel: null, colour: null, status: null, location: null, currentTab: null };
}

describe('matchesPlate', () => {
  it('ignores case and spaces', () => {
    const rows = [row(1, 'SGA1234A', null), row(2, 'SGB9Z', null)];
    expect(matchesPlate(rows, 'sga 1234').map((r) => r.id)).toEqual([1]);
    expect(matchesPlate(rows, '')).toHaveLength(2);
  });
});

describe('groupStandby', () => {
  it('orders workbook bands first, others A→Z, Uncategorised last', () => {
    const groups = groupStandby([row(1, 'A', null), row(2, 'B', 'Zeta'), row(3, 'C', 'MPV'), row(4, 'D', 'PC Bus'), row(5, 'E', 'Alpha')]);
    expect(groups.map(([n]) => n)).toEqual(['PC Bus', 'MPV', 'Alpha', 'Zeta', 'Uncategorised']);
  });
});
