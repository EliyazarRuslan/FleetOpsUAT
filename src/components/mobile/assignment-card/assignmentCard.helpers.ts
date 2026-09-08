import { formatRelative } from '@/lib/mobile/format';
import { breakdownFormRoute, detailingFormRoute } from '@/lib/mobile/routes';
import type {
  AssignmentCard as AssignmentCardType,
  BreakdownCard,
  DetailingCard,
} from '@/lib/mobile/types';

/**
 * Display fields derived from the tagged `AssignmentCard` union — computed
 * once per render so the card component stays a flat piece of markup.
 */
export interface AssignmentView {
  isBreakdown: boolean;
  /** Completed detailing job (from `?completed=1`). */
  isCompletedJob: boolean;
  /** Completed job with a reopen request awaiting approval. */
  isReopenPending: boolean;
  isOpenRental: boolean;
  vehicleNumber: string;
  summary: string;
  /** location • relative time (empty when neither is known). */
  meta: string;
  /** Job number shown in the header row, next to the type badge. */
  headerRef: string | null;
  /** Breakdown severity pill (breakdowns only). */
  severity: string | null;
  /** "Detail No." line (detailing only). */
  detailNo: string | null;
  /** Traffic-assigned CCR/SRT — shown on active detailing cards only. */
  pickUpBy: string | null;
  showAssignmentStatus: boolean;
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

export function deriveAssignmentView(assignment: AssignmentCardType): AssignmentView {
  return assignment.type === 'BREAKDOWN'
    ? breakdownView(assignment)
    : detailingView(assignment);
}

function metaLine(location: string, timestamp: string): string {
  return [location, formatRelative(timestamp)].filter(Boolean).join(' • ');
}

function breakdownView(assignment: BreakdownCard): AssignmentView {
  return {
    isBreakdown: true,
    isCompletedJob: false,
    isReopenPending: false,
    isOpenRental: false,
    vehicleNumber: assignment.vehicleNumber || '—',
    summary: assignment.summary,
    meta: metaLine(assignment.location ?? '', assignment.reportedAt),
    headerRef: assignment.jobRef,
    severity: assignment.severity,
    detailNo: null,
    pickUpBy: null,
    showAssignmentStatus: false,
  };
}

function detailingView(assignment: DetailingCard): AssignmentView {
  const isCompletedJob = assignment.status === 'COMPLETED';
  const isOpenRental = Boolean(assignment.isOpenRental);
  return {
    isBreakdown: false,
    isCompletedJob,
    isReopenPending: isCompletedJob && assignment.reopenStatus === 'PENDING',
    isOpenRental,
    vehicleNumber: (assignment.vehicleNumber ?? '—') || '—',
    summary: isOpenRental ? openRentalSummary(assignment) : detailingSummary(assignment),
    meta: metaLine(assignment.addressOfDetail ?? '', assignment.dispatchedAt),
    headerRef: assignment.assignedDetailNo ?? assignment.jobRef,
    severity: null,
    detailNo:
      (assignment.assignedDetailNo ?? assignment.detailNo ?? assignment.jobRef ?? '').trim() || null,
    pickUpBy: (assignment.pickUpBy ?? '').trim() || null,
    showAssignmentStatus: !isCompletedJob,
  };
}

function openRentalSummary(assignment: DetailingCard): string {
  const ref = assignment.detailNo || assignment.jobRef;
  return `Open Rental${ref ? ` • ${assignment.detailNo ?? assignment.jobRef}` : ''}`;
}

function detailingSummary(assignment: DetailingCard): string {
  // A job's workshop pairs can be assigned to different CCRs — show only
  // this CCR's scope(s) when the server scoped the card.
  const scope = assignment.assignedScope ?? assignment.jobScope;
  const parts = [assignment.purposeOfDetail, scope].filter(Boolean);
  return parts.length > 0 ? parts.join(' • ') : 'Detailing job';
}
