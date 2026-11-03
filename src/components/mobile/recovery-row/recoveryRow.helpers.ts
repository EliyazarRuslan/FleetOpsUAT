import { formatRelative } from '@/lib/mobile/format';
import type { StatusWord } from '@/lib/mobile/statusLanguage';
import type { RecoveryDto } from '@/lib/mobile/types';
import type { Ownership } from '../kit/VehicleIdentity';
import type { VehicleRef } from '../kit/VehicleRefs';

/** Unclaimed pool job — nobody holds it, not at the workshop, not resolved. */
export function isUnclaimed(recovery: RecoveryDto): boolean {
  return (
    !recovery.assigneeName &&
    !recovery.atWorkshop &&
    recovery.status?.toUpperCase() !== 'RESOLVED'
  );
}

const isResolved = (r: RecoveryDto) => r.status?.toUpperCase() === 'RESOLVED';
const isUrgent = (r: RecoveryDto) => r.urgency?.toUpperCase() === 'URGENT';
const isHighSeverity = (r: RecoveryDto) => ['HIGH', 'CRITICAL'].includes((r.severity ?? '').toUpperCase());

/** "Urgent · High severity" — the explanation behind the single signal. */
function urgencyDetail(r: RecoveryDto): string {
  const parts = [r.urgency ? `Urgency: ${r.urgency}` : null, r.severity ? `Severity: ${r.severity}` : null];
  return parts.filter(Boolean).join(' · ') || 'No urgency set.';
}

/**
 * ONE primary signal per recovery card. Urgency and severity are folded
 * together; red only while the job is actionable (open, not on hold, not at
 * the workshop, not resolved). A hold is explained by the hold banner, so
 * no second signal competes with it. Null = nothing to call out.
 */
export function recoverySignal(r: RecoveryDto): StatusWord | null {
  if (isResolved(r)) return { label: 'Resolved', tone: 'success', detail: 'The case is resolved.' };
  // SRT part done, vehicle at the workshop — resolved only once returned.
  if (r.atWorkshop) return { label: 'At workshop', tone: 'info', detail: 'Recovered to the workshop; not yet resolved.' };
  if (r.holdStatus) return null;
  if (isUrgent(r)) return { label: 'Urgent', tone: 'danger', detail: urgencyDetail(r) };
  if (isHighSeverity(r)) return { label: 'High severity', tone: 'warning', detail: urgencyDetail(r) };
  return null;
}

/** Who holds the job, in plain words. */
export function recoveryOwnership(r: RecoveryDto): Ownership {
  if (r.mine) return { kind: 'mine', label: 'Yours' };
  if (isUnclaimed(r)) return { kind: 'pool', label: 'Open pool — anyone on shift can accept' };
  if (r.assigneeName) return { kind: 'other', label: `Taken by ${r.assigneeName}` };
  return { kind: 'unassigned', label: 'No one assigned' };
}

/** Neutral operational needs — not urgency, so not coloured. */
export function recoveryFacts(r: RecoveryDto): string[] {
  const facts: string[] = [];
  if (r.towRequired) facts.push('Tow required');
  // The CCE flagged a replacement vehicle as needed and none is assigned yet.
  if (r.replacementNeeded) facts.push('Replacement required');
  return facts;
}

export function recoveryJobType(r: RecoveryDto): string {
  return (r.incidentType ?? '').toUpperCase() === 'ACCIDENT' ? 'Accident' : 'Breakdown';
}

export function recoveryRefs(r: RecoveryDto & { detailId?: string | null }): VehicleRef[] {
  return [
    { label: 'Job no.', value: r.detailId, code: true },
    { label: 'Customer', value: r.customerName },
    { label: 'Urgency', value: r.urgency },
    { label: 'Severity', value: r.severity },
  ];
}

export function recoveryMeta(r: RecoveryDto): string | null {
  return r.reportedAt ? `Reported ${formatRelative(r.reportedAt)}` : null;
}
