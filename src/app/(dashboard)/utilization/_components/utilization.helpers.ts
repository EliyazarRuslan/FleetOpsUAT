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

/** The product tabs only filter something when there are two or more products. */
export function showProductTabs(products: readonly string[]): boolean {
  return products.length > 1;
}

const DAY_MS = 86_400_000;
const SHORT_RANGE_DAYS = TREND_RANGES[0];

/**
 * 30 / 90 days only differ once snapshots go back further than 30 days;
 * before that (or with no history) the range switch does nothing.
 */
export function showTrendRanges(earliest: string | null | undefined, today: Date = new Date()): boolean {
  if (!earliest) return false;
  const first = Date.parse(`${earliest.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(first)) return false;
  return today.getTime() - first > SHORT_RANGE_DAYS * DAY_MS;
}

/* ── Drill-down table: search + sort ──────────────────────────────────────── */
export type VehicleSortField = 'plate' | 'category' | 'subgroup' | 'product' | 'mxStatus' | 'covers';
export interface VehicleSort { field: VehicleSortField; dir: 1 | -1 }

const SORT_VALUE: Record<VehicleSortField, (v: UtilizationVehicle) => string> = {
  plate: (v) => v.plate,
  category: (v) => foStatus(v.foCategory) ?? '',
  subgroup: (v) => v.subgroup,
  product: (v) => v.product,
  mxStatus: (v) => v.mxStatus ?? '',
  covers: (v) => v.covers ?? '',
};

export function vehicleSortValue(v: UtilizationVehicle, field: VehicleSortField): string {
  return SORT_VALUE[field](v);
}

/** Case-insensitive match on plate, covered plate, subgroup, product, statuses. */
export function filterVehicles(rows: readonly UtilizationVehicle[], query: string): UtilizationVehicle[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...rows];
  return rows.filter((v) =>
    (Object.keys(SORT_VALUE) as VehicleSortField[]).some((f) => SORT_VALUE[f](v).toLowerCase().includes(q)),
  );
}

export function sortVehicles(rows: readonly UtilizationVehicle[], sort: VehicleSort | null): UtilizationVehicle[] {
  if (!sort) return [...rows];
  const read = SORT_VALUE[sort.field];
  return [...rows].sort((a, b) => sort.dir * read(a).localeCompare(read(b), 'en', { numeric: true }));
}
