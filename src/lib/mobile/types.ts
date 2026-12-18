/**
 * Shared DTO types for the mobile-web console (`/m/*`).
 *
 * These mirror the response shapes returned by the `/api/mobile/*` routes —
 * the same endpoints the native Android app consumes. Keep these in sync with
 * the route handlers under `src/app/api/mobile/`.
 */

import type { EarlyJobView } from '@/lib/claims/earlyStart';
import type { ReportExpense } from '@/lib/claims/reportExpenses';

export interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface MobileUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
}

export interface LoginResponse {
  token: string;
  user: MobileUser;
}

// ── Assignments (GET /api/mobile/assignments) ────────────────────────────────
// Tagged union — `type` selects which form opens on tap.

export interface BreakdownCard {
  type: 'BREAKDOWN';
  category: 'BREAKDOWN' | 'ACCIDENT';
  id: string;
  vehicleNumber: string;
  vehicleModel: string;
  status: string;
  severity: string | null;
  urgency: string | null;
  summary: string;
  location: string | null;
  customerName: string | null;
  customerPhone: string | null;
  incidentType: string | null;
  towRequired: boolean;
  reportedAt: string;
  appointmentAt: string | null;
  jobRef: string | null;
  /** CCE-entered SRT form payload (fc_breakdown_prefills) — pre-populates the breakdown form. */
  prefill?: Record<string, unknown> | null;
}

export interface DetailingCard {
  type: 'DETAILING';
  category: 'DETAILING';
  id: string;
  dispatchId: string;
  detailNo: string | null;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  addressOfDetail: string | null;
  purposeOfDetail: string | null;
  jobPic: string | null;
  replacementVehicle: string | null;
  replacementVehicleModel: string | null;
  startTime: string | null;
  timeSlot: string | null;
  userName: string | null;
  contactNumber: string | null;
  agreementNo: string | null;
  agreementStatus: string | null;
  obuNumber: string | null;
  fuelType: string | null;
  /** Replacement vehicle's fleet fuel type; absent on older cached cards. */
  replacementFuelType?: string | null;
  /** Raw fleet-master vehicle_type of the job / replacement vehicle (picks the
   *  condition diagram); absent on older cached cards. */
  vehicleType?: string | null;
  replacementVehicleType?: string | null;
  /** Customer contact email on the job; absent on older cached cards. */
  userEmail?: string | null;
  /** Primary vehicle's fleet service record (Start-gate mileage floor) and the
   *  job's latest odometer reading; absent on older cached cards. */
  lastServicingMileage?: number | null;
  lastServicingDate?: string | null;
  nextServicingMileage?: number | null;
  currentMileage?: number | null;
  /** Replacement fleet service record + its filed dashboard checks; absent on older cached cards. */
  replacementLastServicingMileage?: number | null;
  replacementLastServicingDate?: string | null;
  replacementNextServicingMileage?: number | null;
  replacementHandoverKm?: number | null;
  replacementReturnDone?: boolean;
  /** Visit seqs with a customer-vehicle reading (START, COLLECTED or RETURN); 0 = legacy row with no visit. */
  customerReadVisitSeqs?: number[];
  /** Visit seqs whose Start read the replacement (Delivered skips the handover check there). */
  replacementStartVisitSeqs?: number[];
  /** The caller's current visit was closed with "Replacement stays with
   *  customer" — the RETURN check is not asked again on this visit. */
  replacementKeptThisVisit?: boolean;
  company: string | null;
  jobScope: string | null;
  remarks: string | null;
  /** fc_detailing_jobs.action_taken — what was done on the job. */
  actionTaken?: string | null;
  detailDate: string | null;
  dispatchedAt: string;
  jobRef: string | null;
  /** Saved photo attachments (fc_detailing_jobs.photo_urls). */
  photoUrls?: string[];
  /** Vehicle Checklist shots by category (fc_detailing_jobs.checklist_photos). */
  checklistPhotos?: import('@/lib/detailingChecklist').ChecklistPhotos;
  /** Mid-job form draft saved from mobile (restored on reopen). */
  draft?: Record<string, unknown> | null;
  /** Who pressed Start on this job. */
  attendedBy?: string | null;
  /** Traffic-assigned CCR/SRT from the planner "Pick Up By" dropdown. */
  pickUpBy?: string | null;
  /** Job lifecycle status — 'COMPLETED' for jobs returned by `?completed=1`. */
  status?: string | null;
  /** Who completed the job (completed jobs only). */
  completedBy?: string | null;
  /** When the job was completed (completed jobs only). */
  completedAt?: string | null;
  /** 'PENDING' while a reopen request awaits approval; null otherwise. */
  reopenStatus?: string | null;
  /** Open Rental handoff — tap opens Rentals tab with vehicle list. */
  isOpenRental?: boolean;
  /** Custody of the replacement (loan) vehicle: NONE = at HQ, OUT = handed out,
   *  RETURNED = brought back, DELIVERED = handed over to the customer.
   *  Drives the mobile replacement-actions panel. */
  replacementCustody?: 'NONE' | 'OUT' | 'RETURNED' | 'DELIVERED';
  /** Scopes of the workshop pairs assigned to THIS CCR — card shows only
   *  these when present (a job's pairs can go to different CCRs). */
  assignedScope?: string | null;
  /** Stable visit number of this CCR's current pair (-01…-10) — continues
   *  across the job's lifetime, so a later visit never renumbers to -01. */
  assignedPairSeq?: number | null;
  /** This CCR's effective (un-amended) filed report for the card's visit; absent on older cached cards. */
  effectiveReport?: {
    id: string;
    visitSeq: number | null;
    numberOfDetail: number;
    majorJobClaim: string | null;
    totalTripAllowance: number;
    /** false for failed-visit rows (reviewed in the Timesheet, never amended). */
    amendable: boolean;
    claimStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
    /** Vehicle expenses filed on this visit; absent on older cached cards. */
    expenses?: ReportExpense[];
  } | null;
  /** Per-CCR job number, e.g. CRSVC00037-01 ({jobRef|detailNo}-pairSeq). */
  assignedDetailNo?: string | null;
  /** True when every pair assigned to this CCR is already marked completed. */
  assignedScopeCompleted?: boolean;
  /** True while ANY workshop pair (any CCR's) is still open — gates Submit
   *  Job until the CCE flags Ready To Return. */
  anyPairOutstanding?: boolean;
  /** All workshop & job scope pairs on the job — mirrors the planner's
   *  Workshop & Job Scope rows so mobile shows the same picture. */
  workshopPairs?: MobileWorkshopPair[];
  /** Explicit replacement decision from the planner: 'NONE' = replacement not
   *  needed (mobile hides the replacement fields); 'NEEDED' or null otherwise. */
  replacementDecision?: string | null;
  /** Whether the caller's CURRENT visit (first outstanding pair) has had its
   *  Start pressed. Null when the caller has no outstanding pair — the form
   *  falls back to the job-level attendedBy gate. */
  visitStarted?: boolean | null;
  /** Whether the caller's CURRENT visit has had Collected pressed. */
  visitCollected?: boolean | null;
  /** Whether the caller's CURRENT visit has had Return pressed — the vehicle
   *  is back with the customer/HQ. Only reachable once the job is Ready To
   *  Return. Null when the caller has no outstanding pair. */
  visitReturned?: boolean | null;
  /** Delivered pressed on the caller's current visit (null = no outstanding pair). */
  visitDelivered?: boolean | null;
  /** Rental agreement awaits the customer's signature on this CCR's open handover visit. Absent on older cached cards. */
  agreementToSign?: boolean;
  /** Early Job $25 for this CCR's visit — badge, Depart button, locked $25. */
  earlyJob?: EarlyJobView | null;
  /** Back-To-Back (2026-12-02): fc_back_to_back exists — the phone may offer it. Absent on older cached cards. */
  backToBackEnabled?: boolean;
  /** 'source' = this job started a Back-To-Back; 'b-job' = this job is one's B job (a chained job is both: read the ids). */
  backToBackRole?: 'source' | 'b-job' | null;
  /** B job: the job the replacement (A) was handed out on. */
  backToBackParentJobId?: string | null;
  /** Source job: the B job its Back-To-Back created. */
  backToBackBJobId?: string | null;
  /** This job started a Back-To-Back that is still OPEN (a B job may still chain its own). */
  hasOpenBackToBack?: boolean;
}

/** One workshop & job scope pair, trimmed for the mobile form display. */
export interface MobileWorkshopPair {
  workshop: string;
  scope: string;
  /** Stable visit number (1-based). On a recovery-lane job, seq 1 is the
   *  original recovery scope — later-added pairs (seq > 1) are detailing
   *  work and surface on the Jobs tab instead of the Recovery flow. */
  seq: number;
  ccr: string | null;
  completed: boolean;
  unsuccessful: boolean;
  /** True when this pair is assigned to the calling CCR. */
  mine: boolean;
  /** Start Job pressed for this visit. */
  started: boolean;
  /** When it was pressed (ISO, server clock). Absent on a card cached before
   *  this field, and on a start not yet sent from this phone. */
  startedAt?: string | null;
  /** When the visit was dispatched / accepted (ISO, server clock); absent on older cached cards. */
  dispatchedAt?: string | null;
  /** Vehicle collected on this visit. */
  collected: boolean;
  /** Vehicle handed back (returned) on this visit. */
  returned: boolean;
  /** Vehicle delivered to the customer on this visit. */
  delivered: boolean;
  /** The CCR declared the replacement stays with the customer on this visit. */
  replacementKept: boolean;
  /** Photos captured on this visit (/uploads/ paths). */
  photos: string[];
}

export type AssignmentCard = BreakdownCard | DetailingCard;

// ── Rentals (open rental vehicle picker) ─────────────────────────────────────

export interface OpenRentalVehicle {
  vehicleNumber: string;
  vehicleModel: string | null;
  role: 'primary' | 'replacement';
  jobId: string;
  detailNo: string | null;
  customerName: string | null;
}

// ── Recoveries ───────────────────────────────────────────────────────────────

export interface RecoveryDto {
  id: string;
  vehicleNumber: string;
  vehicleModel: string;
  vehiclePlate?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  summary: string;
  location?: string | null;
  incidentType?: string | null;
  urgency?: string | null;
  severity: string;
  status: string;
  towRequired: boolean;
  reportedAt: string;
  /** DISPATCHED | ONSITE | RECOVERED | CANCELLED | null — field lifecycle. */
  recoveryStatus?: string | null;
  /** Who holds the case — null = unclaimed pool job anyone can Accept. */
  assigneeName?: string | null;
  /** The caller holds this case. */
  mine?: boolean;
  /** PENDED | PEND_REPLACEMENT | null — week-lead hold placed on the job. */
  holdStatus?: string | null;
  /** Reason keyed in when the hold (or a cancel) was placed. */
  holdReason?: string | null;
  /** CCE flagged the job as needing a replacement vehicle and none is
   *  assigned yet — renders the "replacement required" indicator. */
  replacementNeeded?: boolean;
  /** Replacement plate once the CCE assigns one — flips the pend-replacement
   *  banner to "Replacement issued". */
  replacementVehicle?: string | null;
  /** SRT part is done but the case is not resolved — the vehicle sits at the
   *  workshop. Lists under Completed with a "Workshop" chip. */
  atWorkshop?: boolean;
}

export interface RecoveryPhoto {
  id: string;
  url: string;
  capturedAt?: string | null;
}

export interface ActiveTowDispatch {
  id: string;
  vendorName: string;
  status: string;
  requestedAt: string;
  arrivedAt?: string | null;
}

export interface RecoveryDetailDto extends RecoveryDto {
  vehicleClass?: string | null;
  appointmentAt?: string | null;
  resolvedAt?: string | null;
  reportedByName?: string | null;
  assignedToName?: string | null;
  assignedCce?: string | null;
  claimType?: string | null;
  recoveryStatus?: string | null;
  recoveryTeam?: string | null;
  towVendor?: string | null;
  onsiteVendor?: string | null;
  activeTowDispatch?: ActiveTowDispatch | null;
  vouchersIssued: number;
  photos: RecoveryPhoto[];
}

export interface TowVendorDto {
  id: string;
  name: string;
  phone?: string | null;
  coverageArea?: string | null;
}

// ── SRT lead (GET /api/mobile/srt-lead) ───────────────────────────────────────

/** Today's slot occupant on the Breakdown Roster. */
export interface SrtSlotPerson {
  userId: string;
  name: string;
}

/**
 * Today's roster. `isMe` is the No. 1. `canDispatch` is anyone on today's
 * roster (No. 1, 2, or 3) — they may assign / proceed / pend / cancel.
 * `mySlot` is the caller's own roster slot.
 */
export interface SrtLeadDto {
  weekStart: string;
  /** The Wednesday today's duty week began. */
  dutyWeekStart: string;
  lead: { name: string; mobileUserId: string } | null;
  isMe: boolean;
  canDispatch: boolean;
  slots: {
    main: SrtSlotPerson | null;
    standby2: SrtSlotPerson | null;
    standby3: SrtSlotPerson | null;
  };
  mySlot: 1 | 2 | 3 | null;
  source: 'roster' | 'manual' | null;
}

// ── Vouchers ─────────────────────────────────────────────────────────────────

export interface VoucherDto {
  id: string;
  ref: string;
  type: string;
  status: string;
  breakdownId?: string | null;
  customerCode?: string | null;
  customerName?: string | null;
  vehicleId?: string | null;
  vehicleNumber?: string | null;
  amount?: number | null;
  validUntil?: string | null;
  issuedAt: string;
  sentAt?: string | null;
  redeemedAt?: string | null;
  notes?: string | null;
}

// ── Customer Claims (GET /api/mobile/customer-claims) ─────────────────────────

/** A single customer claim raised by this mobile user. */
export interface CustomerClaimDto {
  id: string;
  claimRef: string;
  category: 'ERP' | 'PARKING' | 'PETROL' | 'DAMAGES';
  amount: number;
  description?: string | null;
  status: string;
  createdAt: string | null;
  /** App-relative `/uploads/` photo paths attached to the claim. */
  photoUrls?: string[];
}

// ── Customer Charges ───────────────────────────────────────────────────────────

export interface CustomerChargeDto {
  id: string;
  ref: string;
  sourceType: string;
  breakdownId?: string | null;
  jobId?: string | null;
  quotationId?: string | null;
  customerCode: string;
  customerName: string;
  vehicleId?: string | null;
  category: string;
  amount: number;
  taxAmount?: number | null;
  status: string;
  description?: string | null;
  createdAt: string;
  sentAt?: string | null;
  paidAt?: string | null;
}
