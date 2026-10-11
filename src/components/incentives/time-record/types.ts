// Client mirrors of src/server/timesheet/timesheet.ts DTOs (Employee Monthly
// Time Record surface). Ledger shapes (receipt, auto amounts, pulse) come from
// the shared src/lib/earningsLedger/types.ts — never redefined here.

import type { DayType, RosterSlot } from '@/lib/breakdownRoster/types';
import type {
  AutoAmounts,
  EarningsPulse,
  IncentiveCategory,
  LedgerTargetKind,
} from '@/lib/earningsLedger/types';

export type {
  AutoAmounts,
  DayReceipt,
  EarningsPulse,
  IncentiveCategory,
  LedgerDeduction,
  LedgerLine,
  LedgerTargetKind,
  LineAmendment,
  LinePendingDelta,
} from '@/lib/earningsLedger/types';

export interface TimesheetDay {
  date: string;
  weekday: number;
  publicHoliday: string | null;
  start: string;
  end: string;
  timeIn: string;
  timeOut: string;
  otTimeIn: string;
  otTimeOut: string;
  jobRefs: string[];
  ot15: number;
  ot20: number;
  totalLessMeal: number;
  lessStandbyHours: number;
  standby: boolean;
  otCapped: boolean;
  tripsAmount: number;
  tripsOverridden: boolean;
  attachOutAmount: number;
  limoAmount: number;
  allowanceTotal: number;
  detailingJobs: number;
  breakdownJobs: number;
  detailCount: number;
  recoveryFormJobs: number;
  recoveryFormDetails: number;
  declaredOtHours: number;
  otReasons: string[];
  remarks: string | null;
  incentiveDeduction: number;
  deductionRemarks: string | null;
  hasAdjustment: boolean;
  /** Distinct jobs the CCE assigned this person that day (dispatch or workshop pair). */
  assignedJobs: number;
  /** Subset of assignedJobs that are recovery / breakdown jobs. */
  assignedRecoveryJobs: number;
  assignedJobRefs: string[];
  /** Breakdown Roster slot held that day (1 = Main), null when not rostered. */
  rosterSlot: RosterSlot | null;
  rosterDayType: DayType | null;
  /** Roster duty allowance for the day (RECOVERY only), 0 when not rostered. */
  rosterDutyAmount: number;
  /** Σ fc_timesheet_deductions attached to this day's lines (all kinds). */
  lineDeductions: number;
}

export interface TimesheetTotals {
  ot15: number;
  ot20: number;
  totalLessMeal: number;
  standbyDays: number;
  tripsAmount: number;
  attachOutAmount: number;
  limoAmount: number;
  allowanceTotal: number;
  detailingJobs: number;
  breakdownJobs: number;
  workedDays: number;
  /** Σ line deductions for the month (positive $). */
  deductions: number;
  /** Σ roster duty allowance for the month. */
  rosterDuty: number;
}

export interface TimesheetEmployee {
  mobileUserId: string;
  name: string;
  email: string;
  employeeCode: string | null;
  department: string | null;
  satGroup: string | null;
}

export interface IncentiveRow {
  category: IncentiveCategory;
  incentiveType: string;
  amountCcr: number | null;
  amountAdmin: number | null;
}

/**
 * AutoAmounts as the UI consumes it. `deductionsByKind` is an optional
 * server extension (Σ per targetKind) that lets each AUTO row net only the
 * deductions aimed at it; without it the category total sits on the footer.
 */
export type AutoAmountsView = AutoAmounts & {
  deductionsByKind?: Partial<Record<LedgerTargetKind, number>>;
};

export interface Timesheet {
  employee: TimesheetEmployee;
  month: string;
  days: TimesheetDay[];
  totals: TimesheetTotals;
  incentiveRows: (IncentiveRow & { seq: number })[];
  /** One set of auto Amount $(CCR) suggestions per incentive table. */
  mobileAmounts: { detailing: AutoAmountsView; recovery: AutoAmountsView };
  /** Σ line deductions attributed to each incentive table. */
  deductionsByCategory: { detailing: number; recovery: number };
  /** Signed Σ Breakdown Roster adjustments for the month (already inside recovery.breakdownRosterAmount). */
  rosterAdjustments: number;
  pulse: EarningsPulse;
}

export interface EmployeeRow extends TimesheetEmployee {
  monthJobs: number;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

/** The record sheet's stock incentive types (DETAILING table). */
export const DEFAULT_INCENTIVE_TYPES = [
  '$12/25 OT Trip',
  'Detailing $2',
  '$10 Daily WD Incentive',
  '$20 Saturday Incentive',
  '$2 Mobile Allowance',
  'KPI Incentive $50',
  'Part-Timer $14/Hr',
] as const;

/** Fallback catalogue per table when Settings → Incentive Types is unreachable.
 *  RECOVERY has no stock list — its types are managed entirely in Settings
 *  (seeded by scripts/add-incentive-types-category.ts). */
export const DEFAULT_TYPES_BY_CATEGORY: Record<IncentiveCategory, readonly string[]> = {
  DETAILING: DEFAULT_INCENTIVE_TYPES,
  RECOVERY: [],
};

/** One row of the admin-managed incentive-type catalogue. */
export interface IncentiveTypeRow {
  id: number;
  category: IncentiveCategory;
  label: string;
  seq: number;
  active: boolean;
}

export const DOW_LABELS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export async function putAdjustment(body: Record<string, unknown>): Promise<void> {
  const res = await fetch('/api/incentives/timesheet/adjustment', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const failed = (await res.json().catch(() => ({}))) as ApiResponse<unknown>;
    throw new Error(failed.error ?? 'Save failed');
  }
  const payload = (await res.json().catch(() => ({}))) as ApiResponse<unknown>;
  if (!payload.success) throw new Error(payload.error ?? 'Save failed');
}

/** Approve / reject a PENDING claim delta (top-up raised by an amendment after approval). */
export async function putDeltaDecision(id: number, decision: 'approve' | 'reject', reason?: string): Promise<void> {
  const res = await fetch(`/api/runner/submissions/deltas/${id}/${decision}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: decision === 'reject' ? JSON.stringify({ reason: reason ?? '' }) : undefined,
  });
  if (!res.ok) {
    const failed = (await res.json().catch(() => ({}))) as ApiResponse<unknown>;
    throw new Error(failed.error ?? 'Request failed');
  }
  const payload = (await res.json().catch(() => ({}))) as ApiResponse<unknown>;
  if (!payload.success) throw new Error(payload.error ?? 'Request failed');
}
