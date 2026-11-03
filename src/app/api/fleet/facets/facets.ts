import { groupVehicleTypes } from '@/lib/format/vehicleType';
import { cleanCce } from '@/components/fleet/cceDisplay';
import { NO_SERVICING_STATUS, type FacetCount } from '@/components/fleet/tabs/servicingStatus';
import { UNASSIGNED_CCE } from '../listingFilters';

export interface RawCount {
  value: string | null;
  count: number;
}

/** Sum counts by key, keeping the first spelling seen. */
function mergeBy(rows: readonly RawCount[], key: (raw: string | null) => string): FacetCount[] {
  const merged = new Map<string, FacetCount>();
  for (const r of rows) {
    const value = key(r.value);
    const k = value.toUpperCase();
    const prev = merged.get(k);
    merged.set(k, { value: prev?.value ?? value, count: (prev?.count ?? 0) + (Number(r.count) || 0) });
  }
  return [...merged.values()];
}

/** Vehicle types for the filter / New vehicle lookup: normalised labels (value = label). */
export function typeFacets(rows: readonly RawCount[]): Array<FacetCount & { label: string }> {
  return groupVehicleTypes(rows.map((r) => ({ type: r.value, count: r.count })))
    .map((b) => ({ value: b.label, label: b.label, count: b.count }))
    .toSorted((a, b) => Number(a.label === 'Unknown') - Number(b.label === 'Unknown') || b.count - a.count || a.label.localeCompare(b.label));
}

export function servicingFacets(rows: readonly RawCount[]): FacetCount[] {
  return mergeBy(rows, (raw) => raw?.trim() || NO_SERVICING_STATUS);
}

/** CCE codes with counts, unassigned last. */
export function cceFacets(rows: readonly RawCount[]): FacetCount[] {
  const merged = mergeBy(rows, (raw) => cleanCce(raw) ?? UNASSIGNED_CCE);
  return merged.toSorted((a, b) => Number(a.value === UNASSIGNED_CCE) - Number(b.value === UNASSIGNED_CCE) || b.count - a.count);
}
