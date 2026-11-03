import type { VehicleEventType } from './types';

/**
 * Canonical chip order. Also the sort order used when serialising the active
 * filter set, so the same selection always produces the same query key.
 */
export const TYPE_ORDER: readonly VehicleEventType[] = [
  'job',
  'breakdown',
  'workshop',
  'accident',
  'rental',
  'replacement',
  'wash',
  'inspection',
  'condition',
  'lta',
  'edit',
] as const;

export const TYPE_LABEL: Record<VehicleEventType, string> = {
  job: 'Jobs',
  breakdown: 'Breakdowns',
  workshop: 'Workshop',
  accident: 'Accidents',
  rental: 'Rentals',
  replacement: 'Replacements',
  wash: 'Wash',
  inspection: 'Inspections',
  condition: 'Vehicle checks',
  lta: 'LTA',
  edit: 'Edits',
};

/**
 * Timeline dot colours — same visual language as the Job Journey timeline:
 * semantic tokens where a status meaning exists, 500-weight strokes otherwise.
 */
export const TYPE_DOT: Record<VehicleEventType, string> = {
  job: 'bg-[var(--color-primary)]',
  breakdown: 'bg-orange-500',
  workshop: 'bg-sky-500',
  accident: 'bg-[var(--color-danger)]',
  rental: 'bg-emerald-500',
  replacement: 'bg-fuchsia-500',
  wash: 'bg-cyan-500',
  inspection: 'bg-indigo-500',
  condition: 'bg-teal-500',
  lta: 'bg-[var(--color-warning)]',
  edit: 'bg-violet-500',
};

const TYPE_SET = new Set<string>(TYPE_ORDER);

export function isVehicleEventType(value: string): value is VehicleEventType {
  return TYPE_SET.has(value);
}
