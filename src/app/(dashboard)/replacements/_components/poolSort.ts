import type { ReplacementVehicle } from './poolTypes';

// ── Column sorting ───────────────────────────────────────────────────────────

export type SortKey =
  | 'allocation' | 'obuUnit' | 'vehicle' | 'makeModel' | 'colour' | 'ord' | 'status'
  | 'newRemarks' | 'vepInstall' | 'dateOut' | 'daysOut' | 'dateReadyToReturn'
  | 'remarks' | 'carParkLocation' | 'carParkDriver' | 'location'
  | 'replacementFor' | 'customer';

export interface SortState { key: SortKey; dir: 1 | -1 }

/** Nulls/empties always sort last regardless of direction. */
export function compareVehicles(a: ReplacementVehicle, b: ReplacementVehicle, { key, dir }: SortState): number {
  const av = a[key];
  const bv = b[key];
  const aEmpty = av == null || av === '';
  const bEmpty = bv == null || bv === '';
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;
  if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
  return String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' }) * dir;
}
