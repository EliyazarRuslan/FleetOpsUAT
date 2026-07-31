import { TYPE_ORDER, isVehicleEventType } from './eventTypes';
import type { VehicleEventType } from './types';

/**
 * Type-chip selection. An empty selection means "every type" — the same thing
 * the server does when `types` is absent — so the band starts unfiltered and
 * clearing the last chip returns to the full timeline rather than an empty one.
 *
 * The state is always held in `TYPE_ORDER` so a given selection produces one
 * canonical query key, whichever order the chips were clicked in.
 */

export type TypeFilterState = readonly VehicleEventType[];

export type TypeFilterAction =
  | { kind: 'toggle'; value: VehicleEventType }
  | { kind: 'replace'; values: readonly VehicleEventType[] }
  | { kind: 'clear' };

function canonical(values: Iterable<VehicleEventType>): VehicleEventType[] {
  const selected = new Set(values);
  return TYPE_ORDER.filter((type) => selected.has(type));
}

export function typeFilterReducer(state: TypeFilterState, action: TypeFilterAction): TypeFilterState {
  switch (action.kind) {
    case 'toggle': {
      const next = state.includes(action.value)
        ? state.filter((type) => type !== action.value)
        : [...state, action.value];
      return canonical(next);
    }
    case 'replace':
      return canonical(action.values);
    case 'clear':
      // Identity keeps a redundant "clear all" from re-running the query.
      return state.length === 0 ? state : [];
  }
}

/** CSV for the `types` query param — empty string when nothing is selected. */
export function serializeTypes(state: TypeFilterState): string {
  return canonical(state).join(',');
}

/** Parse a `types` CSV, dropping anything the client doesn't recognise. */
export function parseTypes(csv: string | null | undefined): VehicleEventType[] {
  if (!csv) return [];
  const parsed = csv
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter(isVehicleEventType);
  return canonical(parsed);
}
