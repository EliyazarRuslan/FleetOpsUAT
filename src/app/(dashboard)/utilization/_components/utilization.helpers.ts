import type { UtilizationGroup } from '@/server/utilization';

export const TREND_RANGES = [30, 90] as const;
export type TrendRange = (typeof TREND_RANGES)[number];

export function fmtAsOf(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-SG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Singapore' });
  } catch {
    return iso;
  }
}

/** Row shape for the stacked subgroup composition chart. */
export function buildSubgroupRows(groups: UtilizationGroup[], product: string) {
  return groups.map((g) => ({
    name: g.product === 'ALL' || product !== 'ALL' ? g.subgroup : `${g.subgroup} · ${g.product}`,
    'MX Hired Out': g.mxHired,
    'Replacement Out': g.foReplacement,
    'Short Term Out': g.foShortTerm,
    'Committed (Reserved)': g.committed,
    'Not Utilized': g.total - g.utilized - g.committed,
  }));
}
