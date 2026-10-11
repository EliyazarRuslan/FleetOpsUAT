import type { StatStripItem } from '@/components/ui/stat/StatStrip';
import type { UtilizationGroup, UtilizationVehicle } from '@/server/utilization';

export const TREND_RANGES = [30, 90] as const;
export type TrendRange = (typeof TREND_RANGES)[number];

export const TREND_TAB_ITEMS = TREND_RANGES.map((d) => ({ id: String(d), label: `${d} days` }));

export const ALL_PRODUCTS = 'ALL';

/** Lists longer than this paginate. */
export const PAGE_SIZE = 50;

/** FleetOps overlay category → status string the shared StatusBadge map knows. */
const FO_STATUS: Record<NonNullable<UtilizationVehicle['foCategory']>, string> = {
  replacement: 'Replacement',
  'short-term': 'Short term',
  committed: 'Reserved',
};

export function foStatus(category: UtilizationVehicle['foCategory']): string | undefined {
  return category ? FO_STATUS[category] : undefined;
}

export function productTabItems(products: readonly string[]) {
  return [{ id: ALL_PRODUCTS, label: 'All products' }, ...products.map((p) => ({ id: p, label: p }))];
}

/** "+3" for a positive FleetOps uplift, "—" when there is none. */
export function fmtUplift(n: number): string {
  return n > 0 ? `+${n}` : '—';
}

/** Headline KPIs — neutral values; the sub-line carries the context. */
export function kpiItems(t: UtilizationGroup): StatStripItem[] {
  const foOut = t.foReplacement + t.foShortTerm;
  const uplift = parseFloat((t.combinedRate - t.mxRate).toFixed(1));
  return [
    { label: 'Eligible fleet', value: t.total, sub: 'MX universe, excl. PDI / sold / decom' },
    { label: 'MX hired out', value: t.mxHired, sub: `${t.mxRate}% on active CA agreements` },
    { label: 'FleetOps adjustment', value: `+${foOut}`, sub: `${t.foReplacement} replacement · ${t.foShortTerm} short term` },
    { label: 'Combined utilization', value: `${t.combinedRate}%`, sub: `${t.utilized} of ${t.total} · +${uplift} pts vs MX only` },
    { label: 'Committed', value: t.committed, sub: 'Reserved, held but not out' },
  ];
}
