/**
 * Earnings Ledger — shared DTOs for the Employee Monthly Time Record upgrade.
 * Every day is an itemised receipt of lines (jobs, daily incentives, roster
 * duty) with deductions attached to a specific line. Money is DECIMAL(12,2) SGD.
 * Spec: docs/superpowers/specs/2026-09-04-earnings-ledger-design.md
 */
import type { RosterSlot, DayType } from '@/lib/breakdownRoster/types';

export type IncentiveCategory = 'DETAILING' | 'RECOVERY';

/** What a deduction (or a ledger line) refers to. */
export type LedgerTargetKind =
  | 'JOB' // a submitted report — targetRef = report id
  | 'DAILY_WD' // $10 weekday incentive line for the day (per category)
  | 'SATURDAY' // $20 Saturday incentive line for the day (per category)
  | 'ROSTER_DUTY' // breakdown roster duty allowance for the day
  | 'DAY'; // legacy whole-day deduction (fc_timesheet_adjustments.incentive_deduction)

export interface LedgerDeduction {
  id: number;
  date: string; // yyyy-mm-dd
  targetKind: LedgerTargetKind;
  /** report id for JOB, category for DAILY_WD/SATURDAY, null otherwise. */
  targetRef: string | null;
  amount: number; // positive $ deducted
  remarks: string;
  byName: string | null;
  at: string; // ISO
}

/** Evidence shown in the "why this amount" popover / receipt sub-line. */
export interface LedgerEvidence {
  /** Job refs that qualified the line (assigned jobs for DAILY_WD/SATURDAY). */
  jobRefs: string[];
  /** Human sentence, e.g. "3 jobs assigned by CCE" or "Main duty · Fri". */
  note: string;
}

/** A failed visit's pay line (auto report row): the $2 per detail (and the
 *  $12 major claim when eligible) is paid unless the CCE deducts it. */
export interface JobFailure {
  at: string; // ISO
  /** Who marked the visit failed, e.g. "Ravi Kumar (CCR)". */
  by: string | null;
  reason: string | null;
  /** CCE tapped OK in the day receipt; null = still to review. */
  reviewedAt: string | null;
  reviewedBy: string | null;
}

/** One hop of a report's amendment chain, newest first on the line. */
export interface LineAmendment {
  fromDetails: number;
  toDetails: number;
  by: string | null;
  at: string; // ISO
  reason: string;
  via: 'MOBILE' | 'WEB' | null;
}

/**
 * The most recent delta created when a claim was amended after approval,
 * whatever its status (the name predates that). The receipt line nets the
 * money out while it is PENDING or REJECTED and pays it once APPROVED.
 */
export interface LinePendingDelta {
  id: number;
  detailsDelta: number;
  amountDelta: number;
  reason: string;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
}

export type LedgerLine =
  | {
      kind: 'JOB';
      id: string; // report id — also the deduction targetRef
      category: IncentiveCategory;
      jobRef: string | null;
      vehicleNumber: string | null;
      startTime: string | null;
      otStart: string | null;
      otEnd: string | null;
      numDetails: number;
      majorClaimAmount: number;
      detailAmount: number;
      tripAllowance: number;
      /** major + details×$2 (trip allowance is shown separately, not incentive). */
      amount: number;
      /** Present on a failed visit's auto row — drives FAILED / Review in the receipt. */
      failure?: JobFailure;
      /** Stable visit number on the job (-01, -02 …); null on legacy rows. */
      visitSeq?: number | null;
      /** CCR remarks from the effective report. */
      remarks?: string | null;
      /** Why No. of Detail is above 1, as the CCR explained it on the form. */
      detailReason?: string | null;
      amendments?: LineAmendment[];
      /** Latest post-approval delta on this line; see LinePendingDelta. */
      pendingDelta?: LinePendingDelta | null;
      deductions: LedgerDeduction[];
    }
  | {
      kind: 'DAILY_WD' | 'SATURDAY';
      id: string; // `${kind}:${category}`
      category: IncentiveCategory;
      amount: number;
      evidence: LedgerEvidence;
      deductions: LedgerDeduction[];
    }
  | {
      kind: 'ROSTER_DUTY';
      id: 'ROSTER_DUTY';
      category: 'RECOVERY';
      slot: RosterSlot;
      dayType: DayType;
      amount: number;
      evidence: LedgerEvidence;
      deductions: LedgerDeduction[];
    };

export interface DayReceipt {
  date: string;
  lines: LedgerLine[];
  /** Legacy whole-day deduction, kept until every one is migrated. */
  dayDeduction: LedgerDeduction | null;
  totals: {
    jobs: number;
    detailingJobs: number;
    recoveryJobs: number;
    /** Σ line.amount (before deductions). */
    gross: number;
    /** Σ deductions incl. legacy day deduction. */
    deductions: number;
    net: number;
    tripAllowance: number;
  };
}

/** Per-category auto amounts — extends the existing MobileClaimAmounts. */
export interface AutoAmounts {
  otTripAmount: number;
  detailingAmount: number;
  dailyWdAmount: number;
  saturdayAmount: number;
  kpiAmount: number;
  /** RECOVERY only: Σ roster duty allowance for the month (+ roster adjustments). 0 for DETAILING. */
  breakdownRosterAmount: number;
  /** Σ deductions attached to lines of this category (positive $). */
  deductionsAmount: number;
}

/** Earnings Pulse header numbers. */
export interface EarningsPulse {
  month: string; // yyyy-mm
  monthToDate: number; // net
  detailing: number;
  recoveryDuty: number;
  otTrips: number;
  deductions: number;
  /** Projection to month end: month-to-date + known future roster duty + avg daily job earnings × remaining working days. */
  projectedMonthEnd: number;
  previousMonth: number | null;
  /** Daily net, one entry per date of the month (0 for future / empty days). */
  daily: Array<{ date: string; net: number; slot: RosterSlot | null }>;
}
