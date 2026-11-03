import { describe, expect, it } from 'vitest';
import type { UtilizationGroup, UtilizationReport, UtilizationVehicle } from '@/server/utilization';
import { buildSubgroupRows, displayReport, mergeUnknownSubgroups, OTHER_SUBGROUP, SUBGROUP_SERIES, subgroupLabel, TOP_SUBGROUPS } from './subgroupChart';

function group(subgroup: string, total: number, product = 'ALL'): UtilizationGroup {
  return {
    subgroup, product, total,
    mxHired: 1, foReplacement: 1, foShortTerm: 0, committed: 1, utilized: 2,
    mxRate: 0, combinedRate: 0,
  };
}

describe('subgroupLabel', () => {
  it('omits the product tag when every group is "ALL" (degraded source)', () => {
    expect(subgroupLabel({ subgroup: 'SEDAN', product: 'ALL' }, 'ALL')).toBe('SEDAN');
  });
  it('tags a real product in the all-products view', () => {
    expect(subgroupLabel({ subgroup: 'SEDAN', product: 'LTR' }, 'ALL')).toBe('SEDAN · LTR');
  });
  it('omits the tag once a product is selected', () => {
    expect(subgroupLabel({ subgroup: 'SEDAN', product: 'LTR' }, 'LTR')).toBe('SEDAN');
  });
});

describe('buildSubgroupRows', () => {
  it('keeps every subgroup when there are few', () => {
    const rows = buildSubgroupRows([group('A', 5), group('B', 9)], 'ALL');
    expect(rows.map((r) => r.name)).toEqual(['B', 'A']);
    expect(rows[0][SUBGROUP_SERIES.notUtilized]).toBe(9 - 2 - 1);
  });

  it('shows a single leftover subgroup as itself, not "Other"', () => {
    const groups = Array.from({ length: TOP_SUBGROUPS + 1 }, (_, i) => group(`G${i}`, i + 1));
    const rows = buildSubgroupRows(groups, 'ALL');
    expect(rows).toHaveLength(TOP_SUBGROUPS + 1);
    expect(rows.some((r) => r.name === OTHER_SUBGROUP)).toBe(false);
  });

  it('folds everything past the top N into one "Other" row with summed counts', () => {
    const groups = Array.from({ length: 12 }, (_, i) => group(`G${i}`, i + 10));
    const rows = buildSubgroupRows(groups, 'ALL');
    expect(rows).toHaveLength(TOP_SUBGROUPS + 1);
    expect(rows[0].name).toBe('G11');
    const other = rows[rows.length - 1];
    expect(other.name).toBe(OTHER_SUBGROUP);
    // G0..G3 fold: totals 10+11+12+13 = 46, utilized 4×2, committed 4×1
    expect(other[SUBGROUP_SERIES.mxHired]).toBe(4);
    expect(other[SUBGROUP_SERIES.committed]).toBe(4);
    expect(other[SUBGROUP_SERIES.notUtilized]).toBe(46 - 8 - 4);
  });

  it('does not mutate the input order', () => {
    const groups = [group('A', 1), group('B', 2)];
    buildSubgroupRows(groups, 'ALL');
    expect(groups.map((g) => g.subgroup)).toEqual(['A', 'B']);
  });
});

describe('mergeUnknownSubgroups', () => {
  it('folds #N/A, blanks and username-like subgroups into one Unknown group with recomputed rates', () => {
    const merged = mergeUnknownSubgroups([group('SEDAN', 10), group('#N/A', 4), group('JACKSONTAYJK', 2), group('OTHERS', 3)]);
    expect(merged.map((g) => g.subgroup)).toEqual(['SEDAN', 'Unknown', 'OTHERS']);
    const unknown = merged.find((g) => g.subgroup === 'Unknown')!;
    expect(unknown.total).toBe(6);
    expect(unknown.utilized).toBe(4);
    expect(unknown.combinedRate).toBe(66.7);
    expect(unknown.mxRate).toBe(33.3);
  });

  it('keeps products apart', () => {
    const merged = mergeUnknownSubgroups([group('#N/A', 4, 'LTR'), group('N/A', 2, 'STR')]);
    expect(merged.map((g) => `${g.subgroup}/${g.product}`)).toEqual(['Unknown/LTR', 'Unknown/STR']);
  });

  it('leaves clean groups untouched', () => {
    const input = [group('SEDAN', 10), group('MPV', 4)];
    expect(mergeUnknownSubgroups(input)).toEqual(input);
  });
});

describe('displayReport', () => {
  const vehicle = (subgroup: string) => ({ plate: 'SBA1A', subgroup }) as UtilizationVehicle;
  const report = (source: UtilizationReport['source']) => ({
    source,
    groups: [group('SEDAN', 5), group('#N/A', 2), group('N/A', 1)],
    adjustments: [vehicle('JACKSONTAYJK'), vehicle('SEDAN')],
    committed: [vehicle('#N/A')],
    conflicts: [vehicle('')],
  }) as unknown as UtilizationReport;

  it('cleans subgroups when the fleet-listing mirror is the source', () => {
    const out = displayReport(report('fleet-listing-mirror'));
    expect(out.groups.map((g) => g.subgroup)).toEqual(['SEDAN', 'Unknown']);
    expect(out.adjustments.map((v) => v.subgroup)).toEqual(['Unknown', 'SEDAN']);
    expect(out.committed[0].subgroup).toBe('Unknown');
    expect(out.conflicts[0].subgroup).toBe('Unknown');
  });

  it('leaves the live MX source untouched', () => {
    const live = report('maximo-live');
    expect(displayReport(live)).toBe(live);
  });
});
