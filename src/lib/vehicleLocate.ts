/**
 * Cross-tab vehicle lookup for the Vehicle Availability & Replacement page.
 * One plate can live in several registers at once (pool row + LOUST row +
 * standby pointer); the universal search tells the user which tab(s) hold it.
 */
import { AVAILABILITY_TABS, SOURCE_TAB_DB, type AvailabilityTabKey } from './availabilityStatus';

export type LocateTab = 'pool' | AvailabilityTabKey | 'standby';

export interface LocateHit {
  vehicleNo: string;
  tab: LocateTab;
  /** Register status ("Available", "Workshop"…) when the source has one. */
  status: string | null;
  /** Secondary label — pool allocation, register category or standby category. */
  detail: string | null;
}

export interface LocateGroup {
  tab: LocateTab;
  label: string;
  hits: LocateHit[];
}

/** Shortest query worth hitting the server with. */
export const LOCATE_MIN_CHARS = 2;

export const LOCATE_TAB_ORDER: readonly LocateTab[] = ['pool', ...AVAILABILITY_TABS.map((t) => t.key), 'standby'];

export const LOCATE_TAB_LABEL: Readonly<Record<LocateTab, string>> = {
  pool: 'Replacement Pool',
  ...(Object.fromEntries(AVAILABILITY_TABS.map((t) => [t.key, t.label])) as Record<AvailabilityTabKey, string>),
  standby: 'Standby Vehicle',
};

const SOURCE_TO_KEY: Readonly<Record<string, AvailabilityTabKey>> = Object.fromEntries(
  (Object.entries(SOURCE_TAB_DB) as [AvailabilityTabKey, string][]).map(([k, v]) => [v, k]),
);

/** fc_vehicle_availability.source_tab → page tab key; null for unknown buckets. */
export function sourceTabToKey(sourceTab: string | null | undefined): AvailabilityTabKey | null {
  if (!sourceTab) return null;
  return SOURCE_TO_KEY[sourceTab.trim().toUpperCase()] ?? null;
}

/** Group hits in page-tab order, dropping empty tabs. */
export function groupHitsByTab(hits: readonly LocateHit[]): LocateGroup[] {
  return LOCATE_TAB_ORDER.flatMap((tab) => {
    const own = hits.filter((h) => h.tab === tab);
    return own.length > 0 ? [{ tab, label: LOCATE_TAB_LABEL[tab], hits: own }] : [];
  });
}

/** Escape SQL LIKE wildcards so a typed `%` or `_` matches literally. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_[]/g, (c) => `[${c}]`);
}
