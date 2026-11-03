import { describe, expect, it } from 'vitest';
import type { ReplacementVehicle } from '../_components/poolTypes';
import { buildPoolGroups } from './poolGroups';

const v = (id: string, category: string | null) => ({ id, vehicle: id, category } as ReplacementVehicle);
const asIs = (names: string[]) => names;

describe('buildPoolGroups', () => {
  it('seeds empty managed categories and puts Uncategorised last', () => {
    const groups = buildPoolGroups([v('a', null), v('b', 'MPV'), v('c', ' MPV ')], ['Sedan', 'MPV'], asIs);
    expect(groups.map(([n, rows]) => [n, rows.map((r) => r.id)])).toEqual([
      ['Sedan', []],
      ['MPV', ['b', 'c']],
      ['Uncategorised', ['a']],
    ]);
  });
  it('applies the saved order', () => {
    const groups = buildPoolGroups([v('a', 'X'), v('b', 'Y')], [], (n) => [...n].reverse());
    expect(groups.map(([n]) => n)).toEqual(['Y', 'X']);
  });
});
