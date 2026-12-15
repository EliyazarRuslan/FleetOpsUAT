// Types extracted from the command-center page for reuse across panels.

/** The planner surfaces the header toggle switches between. Persisted to
 *  localStorage['cc-view']; an unknown stored value falls back to 'table'. */
export type PlannerView = 'table' | 'kanban' | 'calendar';

export const PLANNER_VIEWS: readonly PlannerView[] = ['table', 'kanban', 'calendar'];

export function isPlannerView(value: unknown): value is PlannerView {
  return typeof value === 'string' && (PLANNER_VIEWS as readonly string[]).includes(value);
}

export interface DetailingJob extends Partial<import('@/lib/agreementStatus').AgreementFields> {
  agreementLookupConfigured?: boolean;
  id: string;
  sn: number;
  jobType: string | null;
  pitstopOrderId: string | null;
  jobPic: string | null;
  username: string | null;
  contactNumber: string | null;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  replacementVehicle: string | null;
  replacementVehicleModel: string | null;
  /** Explicit Yes/No decision: 'NONE' = no replacement needed; null = pending (when no vehicle assigned). */
  replacementDecision?: string | null;
  backToBack: string | null;
  company: string | null;
  address: string | null;
  jobTime: string | null;
  jobScope: string | null;
  sendToWorkshop: string | null;
  workshopScopes?: {
    workshop: string;
    scope: string;
    ccr?: string;
    ccrEmail?: string;
    unsuccessful?: boolean;
    completed?: boolean;
    failures?: { ccr?: string; at: string }[];
  }[];
  pickUpBy: string | null;
  retBy: string | null;
  remarks: string | null;
  /** Notes about the REPLACEMENT vehicle — separate from the job's `remarks`. */
  vehReplRemarks?: string | null;
  /** What was done on the job — mobile Action Taken (read-only here). */
  actionTaken?: string | null;
  rplVehLocation: string | null;
  userEmail: string | null;
  detailId: string | null;
  detailLink: string | null;
  jobTiming: string | null;
  jobCreationDate: string | null;
  dateOfActualDetail: string | null;
  status: string;
  taskStatus: string | null;
  activeRunnerCount?: number;
  latestJobRef?: string | null;
  /** Times the job was auto-carried to a next working day (0 = never). */
  carriedCount?: number;
  /** Client-only: source or B job of an OPEN Back-To-Back (set by the page for the Needs-you chip). */
  backToBackOpen?: boolean;
  /** Date the job was FIRST scheduled before any carry-forward (YYYY-MM-DD). */
  carriedFromDate?: string | null;
  photoUrls?: string[];
  /** Vehicle Checklist shots by category (fc_detailing_jobs.checklist_photos).
   *  URLs also appear in photoUrls — this carries Front/Back/Dashboard/
   *  Replacement tags for captions. */
  checklistPhotos?: import('@/lib/detailingChecklist').ChecklistPhotos;
  /** CCR/SRT who pressed Start on the mobile job (fc_detailing_jobs.attended_by). */
  attendedBy?: string | null;
  /** Latest odometer reading from a mobile visit Start (fc_detailing_jobs.current_mileage), with who/when. */
  currentMileage?: number | null;
  currentMileageAt?: string | null;
  currentMileageBy?: string | null;
  /** CCE-set run order inside a cross-day section (fc_detailing_jobs.lane_rank)
   *  — Ready to return, rental lanes, Test drive, Breakdown. null = unranked. */
  laneRank?: number | null;
}

/** GET /api/detailing?id= — the job in board shape plus the lane it sits in.
 *  The date/slot ride alongside because a case's source job can sit on any
 *  board date, and the detail panel's reschedule controls need both. */
export interface JobDetailResponse {
  success: boolean;
  data: { job: DetailingJob; jobDate: string; timeSlot: string };
}

/** Target of the Send-to-CCR / reassign flow. `pairIndex` identifies which
 *  workshop-scope row triggered the send, so the CCR name can be written back
 *  to that pair on success (absent for the reassign path). */
export interface SendTarget {
  job: DetailingJob;
  timeSlot: string;
  scope?: string;
  pairIndex?: number;
  /** Currently assigned CCR on the pair — preselects the modal dropdown on reassign. */
  currentCcr?: string;
}

/** Ready To Return / completed job — full DetailingJob (so the row expands to
 *  the same detail panel as slot rows) plus return-specific metadata.
 *  status: 'READY_RETURN' (flagged ready at the workshop) or 'COMPLETED' (returned). */
export interface ReturnedJob extends DetailingJob {
  timeSlot: string | null;
  completedBy: string | null;
  completedAt: string | null;
  /** When the job entered READY_RETURN — drives the "Day N" badge and the
   *  60-day retention window. Null on legacy rows from before the column. */
  readyReturnAt: string | null;
}

/** Carried-forward tombstone — a job that WAS on this date's slot before the
 *  nightly sweep rolled it onward. Rendered greyed in its original slot. */
export interface GhostJob {
  id: string;
  slot: string | null;
  movedToDate: string | null;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  company: string | null;
  jobScope: string | null;
  jobPic: string | null;
}

/** A cancelled job, held in the rail's Cancelled lane so it stays reopenable.
 *  Kept out of `slots` on purpose — cancelled jobs must not reappear in a slot
 *  panel or on the board. */
export interface CancelledJob {
  id: string;
  vehicleNumber: string | null;
  company: string | null;
  jobScope: string | null;
  /** The job's own remarks — the closest thing to a cancellation note; the
   *  Cancel button records no reason of its own. */
  remarks: string | null;
  jobDate: string | null;
  timeSlot: string | null;
  /** From the audit trail's status→CANCELLED entry; null on pre-audit rows. */
  cancelledBy: string | null;
  /** The canceller's current display name (users.full_name), else `cancelledBy`. */
  cancelledByName?: string | null;
  /** Reason from the Cancel dialog (JOB_CANCELLED history row). */
  cancelledReason?: string | null;
  /** The job's PIC — lets the board's Job PIC filter apply to this list. */
  jobPic?: string | null;
  cancelledAt: string | null;
}

export interface DetailingResponse {
  success: boolean;
  data: {
    date: string;
    slots: Record<string, DetailingJob[]>;
    /** Day total excludes CANCELLED (shared rule: ./boardCounts). */
    summary: { total: number; picCount: number; completed: number; cancelled?: number };
    /** Booked jobs per lane for the date — every non-cancelled job, ignoring
     *  the PIC/search filter. Drives every capacity readout. */
    slotBooked?: Record<string, number>;
    pics: string[];
    returned?: ReturnedJob[];
    ghosts?: GhostJob[];
    cancelled?: CancelledJob[];
  };
}

export interface WaitlistJob {
  id: string;
  jobDate: string;
  jobPic: string | null;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  replacementVehicle: string | null;
  company: string | null;
  jobScope: string | null;
  status: string;
  taskStatus: string;
  /** Customer rejected the assigned replacement — surfaced as a waitlist chip. */
  replRejected?: boolean;
  /** CCE-set Wait List run order (fc_detailing_jobs.lane_rank); null = unranked. */
  laneRank?: number | null;
}

export interface BreakdownRow {
  id: string;
  status: string;
  severity: string;
  summary: string;
  location: string | null;
  towRequired: boolean;
  workshopName: string | null;
  reportedAt: string;
  incidentType: string | null;
  urgency: string | null;
  recoveryStatus: string | null;
  customerName: string | null;
  customerPhone: string | null;
  towVendor: string | null;
  claimType: string | null;
  assignedCce: string | null;
  /** Detailing job this case was replicated from (breakdown-lane jobs and
   *  failed-workshop accidents). Null when the case was keyed in directly —
   *  those rows have no job to expand. */
  sourceDetailingJobId: string | null;
  minutesSinceReport: number;
  vehicle: { vehicleNumber: string; model: string; cceOwner: string | null } | null;
  reportedByUser: { fullName: string } | null;
  assignedToUser: { fullName: string } | null;
}
