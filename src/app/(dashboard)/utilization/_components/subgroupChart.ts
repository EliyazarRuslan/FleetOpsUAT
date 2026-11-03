import type { UtilizationGroup, UtilizationReport, UtilizationVehicle } from '@/server/utilization';
import { makeVehicleTypeNormalizer } from '@/lib/format/vehicleType';

/** Subgroups drawn individually in the composition chart; the rest fold into "Other". */
export const TOP_SUBGROUPS = 8;

export const OTHER_SUBGROUP = 'Other';

export const SUBGROUP_SERIES = {
  mxHired: 'MX hired out',
  replacement: 'Replacement out',
  shortTerm: 'Short term out',
  committed: 'Committed (reserved)',
  notUtilized: 'Not utilized',
} as const;

export type SubgroupChartRow = { name: string } & Record<(typeof SUBGROUP_SERIES)[keyof typeof SUBGROUP_SERIES], number>;

/**
 * Show the product next to the subgroup only when it tells the reader
 * something: the "All products" view of a real product split. The degraded
 * fleet-listing source tags every group 'ALL', which is noise.
 */
export function subgroupLabel(group: Pick<UtilizationGroup, 'subgroup' | 'product'>, product: string): string {
  if (product !== 'ALL' || group.product === 'ALL') return group.subgroup;
  return `${group.subgroup} · ${group.product}`;
}

function toRow(name: string, g: UtilizationGroup): SubgroupChartRow {
  return {
    name,
    [SUBGROUP_SERIES.mxHired]: g.mxHired,
    [SUBGROUP_SERIES.replacement]: g.foReplacement,
    [SUBGROUP_SERIES.shortTerm]: g.foShortTerm,
    [SUBGROUP_SERIES.committed]: g.committed,
    [SUBGROUP_SERIES.notUtilized]: g.total - g.utilized - g.committed,
  } as SubgroupChartRow;
}

function sumGroups(groups: readonly UtilizationGroup[]): UtilizationGroup {
  return groups.reduce<UtilizationGroup>(
    (acc, g) => ({
      ...acc,
      total: acc.total + g.total,
      mxHired: acc.mxHired + g.mxHired,
      foReplacement: acc.foReplacement + g.foReplacement,
      foShortTerm: acc.foShortTerm + g.foShortTerm,
      committed: acc.committed + g.committed,
      utilized: acc.utilized + g.utilized,
    }),
    { ...groups[0], subgroup: OTHER_SUBGROUP, total: 0, mxHired: 0, foReplacement: 0, foShortTerm: 0, committed: 0, utilized: 0 },
  );
}

/**
 * Rows for the stacked composition chart: the `limit` largest subgroups by
 * fleet size, then one "Other" bar summing the rest. A single leftover
 * subgroup is shown as itself rather than as "Other".
 */
export function buildSubgroupRows(
  groups: readonly UtilizationGroup[],
  product: string,
  limit: number = TOP_SUBGROUPS,
): SubgroupChartRow[] {
  const ranked = groups.toSorted((a, b) => b.total - a.total);
  if (ranked.length <= limit + 1) return ranked.map((g) => toRow(subgroupLabel(g, product), g));
  const top = ranked.slice(0, limit).map((g) => toRow(subgroupLabel(g, product), g));
  return [...top, toRow(OTHER_SUBGROUP, sumGroups(ranked.slice(limit)))];
}

const pct = (num: number, den: number): number => (den > 0 ? parseFloat(((num / den) * 100).toFixed(1)) : 0);

function addGroups(a: UtilizationGroup, b: UtilizationGroup): UtilizationGroup {
  const sum = {
    ...a,
    total: a.total + b.total,
    mxHired: a.mxHired + b.mxHired,
    foReplacement: a.foReplacement + b.foReplacement,
    foShortTerm: a.foShortTerm + b.foShortTerm,
    committed: a.committed + b.committed,
    utilized: a.utilized + b.utilized,
  };
  return { ...sum, mxRate: pct(sum.mxHired, sum.total), combinedRate: pct(sum.utilized, sum.total) };
}

/**
 * The degraded source uses fc_fleet_listing.vehicle_type as the subgroup, which
 * carries '#N/A' and the odd salesperson username. Fold those into one
 * "Unknown" group per product (same rule as Analytics), keeping first-seen order.
 */
export function mergeUnknownSubgroups(groups: readonly UtilizationGroup[]): UtilizationGroup[] {
  const normalize = makeVehicleTypeNormalizer(groups.map((g) => g.subgroup));
  const merged = new Map<string, UtilizationGroup>();
  for (const g of groups) {
    const subgroup = normalize(g.subgroup);
    const key = `${g.product}\u0000${subgroup.toUpperCase()}`;
    const prev = merged.get(key);
    merged.set(key, prev ? addGroups(prev, g) : subgroup === g.subgroup ? g : { ...g, subgroup });
  }
  return [...merged.values()];
}

/**
 * Report as displayed: on the degraded fleet-listing source, subgroups (which
 * are vehicle types there) are cleaned in the groups and every vehicle list.
 * The live MX source uses gb_veh_subgroup and is shown as delivered.
 */
export function displayReport(report: UtilizationReport): UtilizationReport {
  if (report.source !== 'fleet-listing-mirror') return report;
  const vehicles = [...report.adjustments, ...report.committed, ...report.conflicts];
  const normalize = makeVehicleTypeNormalizer([...report.groups.map((g) => g.subgroup), ...vehicles.map((v) => v.subgroup)]);
  const clean = (list: UtilizationVehicle[]) => list.map((v) => ({ ...v, subgroup: normalize(v.subgroup) }));
  return {
    ...report,
    groups: mergeUnknownSubgroups(report.groups),
    adjustments: clean(report.adjustments),
    committed: clean(report.committed),
    conflicts: clean(report.conflicts),
  };
}
