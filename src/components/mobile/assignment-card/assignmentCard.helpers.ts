import { displayClockTime, formatDateTime, formatRelative } from '@/lib/mobile/format';
import { breakdownFormRoute, detailingFormRoute } from '@/lib/mobile/routes';
import {
  VISIT_STATUS,
  WORK_STATUS,
  type StatusWord,
  type WorkState,
} from '@/lib/mobile/statusLanguage';
import type {
  AssignmentCard as AssignmentCardType,
  BreakdownCard,
  DetailingCard,
} from '@/lib/mobile/types';
import type { Ownership } from '../kit/VehicleIdentity';
import type { VehicleRef } from '../kit/VehicleRefs';

/**
 * Display model for the mobile job card, derived once per render from the
 * tagged `AssignmentCard` union so the component stays flat markup.
 */
export interface AssignmentIdentity {
  plate: string;
  model: string | null;
  jobType: string;
  task: string;
  location: string | null;
  ownership: Ownership | null;
  /** ONE primary signal: phone queue state, else visit/job state, else severity. */
  signal: StatusWord | null;
  meta: string | null;
  refs: VehicleRef[];
  /** Secondary Early Job tag ($25, depart cutoff) — scheduled and not yet departed. */
  earlyJob: { amount: number; cutoff: string } | null;
}

export interface IdentityOptions {
  /** Local queue state for this job (from `jobQueueState`). */
  queueState?: WorkState | null;
  /** Card comes from the Completed (history) feed. */
  completedView?: boolean;
}

/** Where a tap on the card navigates. */
export function routeFor(assignment: AssignmentCardType): string {
  if (assignment.type === 'BREAKDOWN') {
    return breakdownFormRoute(assignment.id);
  }
  if (assignment.isOpenRental) {
    return `/m/rentals?jobId=${encodeURIComponent(assignment.id)}`;
  }
  return detailingFormRoute(assignment.id);
}

export function deriveAssignmentIdentity(
  assignment: AssignmentCardType,
  opts: IdentityOptions = {},
): AssignmentIdentity {
  const base =
    assignment.type === 'BREAKDOWN'
      ? breakdownIdentity(assignment)
      : detailingIdentity(assignment, opts.completedView === true);
  // Work still on this phone outranks every server state — it must be seen.
  return opts.queueState ? { ...base, signal: WORK_STATUS[opts.queueState] } : base;
}

function severityWord(severity: string | null): StatusWord | null {
  const upper = (severity ?? '').toUpperCase();
  if (upper !== 'HIGH' && upper !== 'CRITICAL') return null;
  return { label: 'High severity', tone: 'danger', detail: `Severity: ${severity}.` };
}

function breakdownIdentity(a: BreakdownCard): AssignmentIdentity {
  return {
    plate: a.vehicleNumber || '—',
    model: a.vehicleModel || null,
    jobType: a.category === 'ACCIDENT' ? 'Accident' : 'Breakdown',
    task: a.summary,
    location: a.location,
    ownership: null,
    signal: severityWord(a.severity),
    meta: a.reportedAt ? `Reported ${formatRelative(a.reportedAt)}` : null,
    earlyJob: null,
    refs: [
      { label: 'Job no.', value: a.jobRef, code: true },
      { label: 'Severity', value: a.severity },
      { label: 'Customer', value: a.customerName },
    ],
  };
}

const SG_DAY = new Intl.DateTimeFormat('en-SG', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Singapore',
});

/** "Scheduled Mon 13 Oct · 09:30" from the job's date + time/slot; null when unknown. */
export function scheduleLabel(card: Pick<DetailingCard, 'detailDate' | 'startTime' | 'timeSlot'>): string | null {
  const iso = (card.detailDate ?? '').slice(0, 10);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00+08:00`) : null;
  const day = date && !Number.isNaN(date.getTime()) ? SG_DAY.format(date) : null;
  const time = displayClockTime(card.startTime) ?? displayClockTime(card.timeSlot);
  const parts = [day, time].filter(Boolean);
  return parts.length > 0 ? `Scheduled ${parts.join(' · ')}` : null;
}

function detailingOwnership(a: DetailingCard): Ownership {
  const name = (a.pickUpBy ?? '').trim();
  return name ? { kind: 'other', label: `Assigned to ${name}` } : { kind: 'unassigned', label: 'Unassigned' };
}

/** History: whole job closed vs. only this CCR's visit done; reopen awaiting approval. */
function completedSignal(a: DetailingCard): StatusWord {
  const closed = (a.status ?? '').toUpperCase() === 'COMPLETED';
  if (closed && a.reopenStatus === 'PENDING') {
    return { label: 'Reopen awaiting approval', tone: 'warning', detail: 'You asked to reopen this job.' };
  }
  return VISIT_STATUS[closed ? 'job-completed' : 'visit-done'];
}

/** "Claim submitted — awaiting approval": submission and approval kept apart. */
export function claimLine(status: 'PENDING' | 'APPROVED' | 'REJECTED' | null | undefined): string | null {
  if (status === 'PENDING') return 'Claim submitted — awaiting approval';
  if (status === 'APPROVED') return 'Claim approved';
  if (status === 'REJECTED') return 'Claim rejected';
  return null;
}

function historyMeta(a: DetailingCard): string | null {
  const parts = [a.completedAt ? `Finished ${formatDateTime(a.completedAt)}` : null, claimLine(a.effectiveReport?.claimStatus)];
  return parts.filter(Boolean).join(' · ') || null;
}

function detailingIdentity(a: DetailingCard, completedView: boolean): AssignmentIdentity {
  const ownNo = a.assignedDetailNo ?? a.detailNo;
  return {
    plate: (a.vehicleNumber ?? '').trim() || '—',
    model: a.vehicleModel,
    jobType: a.isOpenRental ? 'Open rental' : 'Detailing',
    task: a.isOpenRental ? openRentalSummary(a) : detailingSummary(a),
    location: a.addressOfDetail,
    ownership: completedView ? null : detailingOwnership(a),
    signal: completedView ? completedSignal(a) : a.visitStarted === true ? VISIT_STATUS['in-progress'] : null,
    meta: completedView ? historyMeta(a) : scheduleLabel(a),
    earlyJob: scheduledEarlyJob(a),
    refs: [
      { label: 'Job no.', value: ownNo ?? a.jobRef, code: true },
      { label: 'Job ref', value: ownNo && a.jobRef !== ownNo ? a.jobRef : null, code: true },
      ...(a.agreementNo ? [{ label: 'Agreement', value: a.agreementNo, code: true }] : []),
      { label: 'Replacement', value: a.replacementVehicle },
    ],
  };
}

/** The Early Job tag shows only while the $25 is scheduled and this CCR has not departed. */
export function scheduledEarlyJob(a: Pick<DetailingCard, 'earlyJob'>): AssignmentIdentity['earlyJob'] {
  const e = a.earlyJob;
  return e?.state === 'SCHEDULED' && !e.departedAt ? { amount: e.amount, cutoff: e.cutoff } : null;
}

function openRentalSummary(a: DetailingCard): string {
  const ref = a.detailNo || a.jobRef;
  return ref ? `Open rental hand-over · ${ref}` : 'Open rental hand-over';
}

function detailingSummary(a: DetailingCard): string {
  // A job's workshop pairs can be assigned to different CCRs — show only
  // this CCR's scope(s) when the server scoped the card.
  const scope = a.assignedScope ?? a.jobScope;
  const parts = [a.purposeOfDetail, scope].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'Detailing job';
}
