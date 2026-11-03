import { STANDBY_CATEGORIES } from '@/lib/standbyVehicles';
import { UNCATEGORISED } from './statusVocabulary';

export interface StandbyRow {
  id: number;
  vehicleNo: string;
  source: string | null;
  category: string | null;
  addedBy: string | null;
  createdAt: string;
  makeModel: string | null;
  colour: string | null;
  status: string | null;
  location: string | null;
  currentTab: string | null;
}

/** Register a standby vehicle currently sits in → the tab name users see. */
export const STANDBY_TAB_LABEL: Record<string, string> = {
  pool: 'Replacement pool',
  CLOSE_RENTAL: 'Close rental',
  AVAILABLE: 'Available / ST / TD / Workshop',
  LOUST: 'LOUST',
  LONG_TERM: 'Long term',
};

/** Plate filter for the universal search — standby is a small pointer list, so client-side. */
export function matchesPlate(rows: readonly StandbyRow[], q: string): StandbyRow[] {
  const needle = q.trim().toUpperCase().replace(/\s+/g, '');
  if (!needle) return [...rows];
  return rows.filter((r) => r.vehicleNo.toUpperCase().replace(/\s+/g, '').includes(needle));
}

/**
 * Bands in workbook order; categories outside the workbook list follow A→Z;
 * vehicles without a category close the list under "Uncategorised".
 */
export function groupStandby(rows: readonly StandbyRow[]): Array<[string, StandbyRow[]]> {
  const map = new Map<string, StandbyRow[]>();
  for (const r of rows) {
    const key = r.category?.trim() || UNCATEGORISED;
    map.set(key, [...(map.get(key) ?? []), r]);
  }
  const order = STANDBY_CATEGORIES as readonly string[];
  const rank = (name: string) => {
    if (name === UNCATEGORISED) return order.length + 1;
    const i = order.indexOf(name);
    return i === -1 ? order.length : i;
  };
  return [...map.entries()].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
}
