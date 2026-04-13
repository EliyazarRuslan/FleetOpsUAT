/** Valid vehicle status codes */
export const VEHICLE_STATUS_CODES = [
  'AVAILABLE',
  'REPLACEMENT_OUT',
  'WORKSHOP',
  'SHORT_TERM',
  'PENDING_CLOSE',
  'PENDING_QC',
  'BREAKDOWN',
  'RESERVED',
] as const;

export type VehicleStatusCode = (typeof VEHICLE_STATUS_CODES)[number];

/** Allowed status transitions — keys are "from" states, values are allowed "to" states */
const TRANSITIONS: Record<string, readonly string[]> = {
  AVAILABLE: ['REPLACEMENT_OUT', 'WORKSHOP', 'SHORT_TERM', 'PENDING_CLOSE', 'BREAKDOWN', 'RESERVED'],
  REPLACEMENT_OUT: ['AVAILABLE', 'WORKSHOP', 'PENDING_CLOSE'],
  WORKSHOP: ['AVAILABLE', 'PENDING_QC'],
  SHORT_TERM: ['AVAILABLE', 'WORKSHOP', 'PENDING_CLOSE'],
  PENDING_CLOSE: ['WORKSHOP', 'PENDING_QC', 'AVAILABLE'],
  PENDING_QC: ['AVAILABLE', 'WORKSHOP'],
  BREAKDOWN: ['WORKSHOP', 'AVAILABLE'],
  RESERVED: ['AVAILABLE', 'REPLACEMENT_OUT', 'SHORT_TERM'],
};

export function canTransition(from: string, to: string): boolean {
  const allowed = TRANSITIONS[from];
  if (!allowed) return false;
  return allowed.includes(to);
}

export function getAllowedTransitions(from: string): string[] {
  return [...(TRANSITIONS[from] ?? [])];
}

/** Status codes that require a dateOut when transitioning TO them */
export const REQUIRES_DATE_OUT: readonly string[] = [
  'REPLACEMENT_OUT',
  'WORKSHOP',
  'SHORT_TERM',
];

/** Status codes that represent "not available for dispatch" */
export const NON_AVAILABLE_STATUSES: readonly string[] = [
  'REPLACEMENT_OUT',
  'WORKSHOP',
  'SHORT_TERM',
  'PENDING_CLOSE',
  'PENDING_QC',
  'BREAKDOWN',
];

/** Display labels for status codes */
export const STATUS_LABELS: Record<string, string> = {
  AVAILABLE: 'Available',
  REPLACEMENT_OUT: 'Replacement Out',
  WORKSHOP: 'Workshop',
  SHORT_TERM: 'Short Term',
  PENDING_CLOSE: 'Pending Close',
  PENDING_QC: 'Pending QC',
  BREAKDOWN: 'Breakdown',
  RESERVED: 'Reserved',
};
