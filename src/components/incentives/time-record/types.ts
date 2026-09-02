// Client mirrors of src/server/timesheet/timesheet.ts DTOs (Employee Monthly
// Time Record surface).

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
}

/** One mobile report behind a day row (client mirror of daySubmissions.ts). */
export interface DaySubmission {
  id: string;
  source: 'DETAILING_REPORT' | 'BREAKDOWN_REPORT';
  category: IncentiveCategory;
  jobRef: string | null;
  vehicleNumber: string | null;
  startTime: string | null;
  otStart: string | null;
  otEnd: string | null;
  otHours: number;
  otReason: string | null;
  numDetails: number;
  majorClaimTiers: string | null;
  majorClaimAmount: number;
  detailAmount: number;
  incentiveAmount: number;
  tripAllowance: number;
  remarks: string | null;
}

export interface DaySubmissions {
  date: string;
  reports: DaySubmission[];
  totals: {
    jobs: number;
    detailingJobs: number;
    recoveryJobs: number;
    incentiveAmount: number;
    tripAllowance: number;
  };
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
}

export interface TimesheetEmployee {
  mobileUserId: string;
  name: string;
  email: string;
  employeeCode: string | null;
  department: string | null;
  satGroup: string | null;
}

/** Which side-by-side incentive table a row belongs to. */
export type IncentiveCategory = 'DETAILING' | 'RECOVERY';

export interface IncentiveRow {
  category: IncentiveCategory;
  incentiveType: string;
  amountCcr: number | null;
  amountAdmin: number | null;
}

export interface MobileClaimAmounts {
  otTripAmount: number;
  detailingAmount: number;
  dailyWdAmount: number;
  saturdayAmount: number;
  kpiAmount: number;
}

export interface Timesheet {
  employee: TimesheetEmployee;
  month: string;
  days: TimesheetDay[];
  totals: TimesheetTotals;
  incentiveRows: (IncentiveRow & { seq: number })[];
  /** One set of auto Amount $(CCR) suggestions per incentive table. */
  mobileAmounts: { detailing: MobileClaimAmounts; recovery: MobileClaimAmounts };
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

export const DOW_LABELS = ['', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;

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
