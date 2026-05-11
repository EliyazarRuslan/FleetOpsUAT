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
