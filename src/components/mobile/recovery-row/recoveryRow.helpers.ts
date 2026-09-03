import type { RecoveryDto } from '@/lib/mobile/types';

export type UrgencyTone = 'danger' | 'warning' | 'neutral' | 'success' | 'info';

export function resolveUrgencyTone(recovery: RecoveryDto): UrgencyTone {
  if (recovery.status?.toUpperCase() === 'RESOLVED') return 'success';
  // SRT part done, vehicle at the workshop — resolved only once returned.
  if (recovery.atWorkshop) return 'info';
  if (recovery.urgency?.toUpperCase() === 'URGENT') return 'danger';
  return 'warning'; // OPEN / anything else
}

export function urgencyLabel(recovery: RecoveryDto): string {
  if (recovery.status?.toUpperCase() === 'RESOLVED') return 'Resolved';
  if (recovery.atWorkshop) return 'Workshop';
  if (recovery.urgency?.toUpperCase() === 'URGENT') return 'URGENT';
  return 'Open';
}

/** Unclaimed pool job — nobody holds it, not at the workshop, not resolved. */
export function isUnclaimed(recovery: RecoveryDto): boolean {
  return (
    !recovery.assigneeName &&
    !recovery.atWorkshop &&
    recovery.status?.toUpperCase() !== 'RESOLVED'
  );
}
