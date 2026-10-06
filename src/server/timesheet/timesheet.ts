/**
 * Monthly OT + incentive timesheet assembly (Incentives → Timesheet tab).
 *
 * One employee (keyed by mobile_users.id / email), one calendar month.
 * Field data comes from the two mobile report streams:
 *   detailing_reports  — CCR detailing / recovery-form jobs (start_time,
 *                        number_of_detail, total_trip_allowance, overtime_*)
 *   breakdown_reports  — SRT recovery/breakdown jobs (activation_time, overtime_*)
 * plus fc_timesheet_adjustments (manual attach-out / limo / overrides) and
 * fc_public_holidays (display flag only — the Excel template classifies
 * Sundays by formula and has no PH input, faithfully preserved).
 *
 * All money DECIMAL(12,2) SGD.
 */
import sql from 'mssql';
import { getReadPool, getPool } from '@/lib/db';
import type { DayType, RosterSlot } from '@/lib/breakdownRoster/types';
import type { LedgerDeduction } from '@/lib/earningsLedger/types';
import { EFFECTIVE_REPORT_SQL } from '@/server/detailing/effectiveReports';
import {
  clockToMin,
  minToClock,
  computeDay,
  resolveDayClocks,
} from './calc';
import { loadAssignedJobsByDay } from './assignments';
import { loadRosterDutyByDay, rosterAdjustmentsTotal } from './rosterDuty';
import { listDeductions, splitDeductionsByCategory, groupDeductionsByKind, type DeductionsByKind } from './deductions';
import { loadReportCategories } from './reportCategories';

/** Web Users name for a mobile account — the curated name master. Shared
 *  CCR/SRT logins can carry a code-style mobile name ("CCR_1634"). */
const WEB_NAME_APPLY = `OUTER APPLY (
        SELECT TOP 1 u.full_name FROM users u WHERE LOWER(u.email) = LOWER(mu.email)
      ) wu`;

export interface TimesheetDay {
  date: string; // YYYY-MM-DD
  weekday: number; // Mon=1..Sun=7
  publicHoliday: string | null; // holiday name, display only
  start: string; // "HH:mm" or "" — shift-normalized (feeds the Excel template)
  end: string; // "HH:mm" or ""
  /** Raw first job start clock from the mobile reports ("HH:mm" or ""). */
  timeIn: string;
  /** Raw last report submission clock ("HH:mm" or ""). */
  timeOut: string;
  /** Declared overtime window from the mobile reports ("HH:mm" or ""). */
  otTimeIn: string;
  otTimeOut: string;
  /** Job refs (CRSVC/CRSR…) worked that day. */
  jobRefs: string[];
  ot15: number;
  ot20: number;
  workSaturday: number;
  totalLessMeal: number;
  totalNet: number;
  lessStandbyHours: number;
  standby: boolean;
  otCapped: boolean;
  /** Dollars — template column AA (In-house Daily Trips). */
  tripsAmount: number;
  tripsOverridden: boolean;
  /** Dollars — template column AB (Attach out, $5 per day). */
  attachOutAmount: number;
  /** Dollars — template column AC (Limo Transfer/Disposal). */
  limoAmount: number;
  allowanceTotal: number;
  detailingJobs: number;
  breakdownJobs: number;
  detailCount: number;
  /** Detailing-stream reports that are Recovery/Breakdown jobs by identity
   *  (CRSR job ref or BREAKDOWN planner slot) — the incentive split moves
   *  these to the RECOVERY table. */
  recoveryFormJobs: number;
  /** No. of Detailing keyed on those recovery-form reports. */
  recoveryFormDetails: number;
  declaredOtHours: number;
  otReasons: string[];
  remarks: string | null;
  /** Legacy CCE-keyed whole-day $ deducted from the day's incentives. Reported
   *  as 0 once a migrated 'DAY' row exists in fc_timesheet_deductions for the
   *  day (that row supersedes it), so the two never double count. */
  incentiveDeduction: number;
  deductionRemarks: string | null;
  hasAdjustment: boolean;
  /* ── Earnings Ledger ─────────────────────────────────────────────────── */
  /** Distinct jobs the CCE assigned that day (non-cancelled dispatch, or a
   *  workshop pair carrying the employee's ccrEmail). Qualifies Daily WD / Saturday. */
  assignedJobs: number;
  /** Subset of assignedJobs that are Recovery/Breakdown jobs by identity. */
  assignedRecoveryJobs: number;
  /** Refs (detail_id, falling back to id) of the assigned jobs. */
  assignedJobRefs: string[];
  /** Breakdown Roster slot held that day (1 = Main, 2/3 = Standby), else null. */
  rosterSlot: RosterSlot | null;
  rosterDayType: DayType | null;
  /** Roster duty allowance for the day at the rate in force (RECOVERY only). */
  rosterDutyAmount: number;
  /** Σ fc_timesheet_deductions rows dated that day, every target kind. */
  lineDeductions: number;
}

export interface TimesheetTotals {
  ot15: number;
  ot20: number;
  totalLessMeal: number;
  totalNet: number;
  standbyDays: number;
  tripsAmount: number;
  attachOutAmount: number;
  limoAmount: number;
  allowanceTotal: number;
  detailingJobs: number;
  breakdownJobs: number;
  workedDays: number;
  /** Σ lineDeductions + surviving legacy incentiveDeduction across the month. */
  deductions: number;
  /** Σ rosterDutyAmount across the month (roster adjustments NOT included). */
  rosterDuty: number;
}

export interface TimesheetEmployee {
  mobileUserId: string;
  name: string;
  email: string;
  employeeCode: string | null;
  department: string | null;
  /** Employee Monthly Time Record header field — "A" / "B". */
  satGroup: string | null;
}

export interface Timesheet {
  employee: TimesheetEmployee;
  month: string; // YYYY-MM
  days: TimesheetDay[];
  totals: TimesheetTotals;
  /** Σ line deductions attributed to each incentive table (feeds AutoAmounts.deductionsAmount). */
  deductionsByCategory: { detailing: number; recovery: number };
  /** The same split, per line kind (JOB / DAILY_WD / SATURDAY / ROSTER_DUTY / DAY). */
  deductionsByKind: { detailing: DeductionsByKind; recovery: DeductionsByKind };
  /** Signed Σ of the employee's Breakdown Roster adjustments for the month (RECOVERY). */
  rosterAdjustments: number;
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidMonth(month: string): boolean {
  return MONTH_RE.test(month);
}

/** `to` is EXCLUSIVE (first day of the next month); `last` is the inclusive last date. */
function monthBounds(month: string): { from: string; to: string; last: string; days: number } {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const from = `${month}-01`;
  const toDate = new Date(Date.UTC(y, m, 1)); // first day of next month
  const to = toDate.toISOString().slice(0, 10);
  const last = `${month}-${String(days).padStart(2, '0')}`;
  return { from, to, last, days };
}

/** Per-day deduction rows grouped by date, plus whether a migrated DAY row exists. */
function groupDeductions(rows: readonly LedgerDeduction[]): Map<string, { total: number; hasDayRow: boolean }> {
  const out = new Map<string, { total: number; hasDayRow: boolean }>();
  for (const r of rows) {
    const cur = out.get(r.date) ?? { total: 0, hasDayRow: false };
    out.set(r.date, {
      total: round2(cur.total + r.amount),
      hasDayRow: cur.hasDayRow || r.targetKind === 'DAY',
    });
  }
  return out;
}

/** ISO weekday Mon=1..Sun=7 for a YYYY-MM-DD string. */
function isoWeekday(dateIso: string): number {
  const d = new Date(`${dateIso}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

interface DailyAgg {
  reportStart: number | null;
  reportEnd: number | null;
  otStart: number | null;
  otEnd: number | null;
  declaredOtHours: number;
  detailingJobs: number;
  breakdownJobs: number;
  detailCount: number;
  recoveryFormJobs: number;
  recoveryFormDetails: number;
  tripsAmount: number;
  otReasons: string[];
  jobRefs: string[];
}

const emptyAgg = (): DailyAgg => ({
  reportStart: null,
  reportEnd: null,
  otStart: null,
  otEnd: null,
  declaredOtHours: 0,
  detailingJobs: 0,
  breakdownJobs: 0,
  detailCount: 0,
  recoveryFormJobs: 0,
  recoveryFormDetails: 0,
  tripsAmount: 0,
  otReasons: [],
  jobRefs: [],
});

const minOrKeep = (a: number | null, b: number | null) =>
  a == null ? b : b == null ? a : Math.min(a, b);
const maxOrKeep = (a: number | null, b: number | null) =>
  a == null ? b : b == null ? a : Math.max(a, b);

const round2 = (n: number) => Math.round(n * 100) / 100;

export async function getTimesheetEmployee(mobileUserId: string): Promise<TimesheetEmployee | null> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('id', sql.NVarChar(100), mobileUserId)
    .query(`
      SELECT mu.id AS mobileUserId,
        COALESCE(NULLIF(LTRIM(RTRIM(wu.full_name)), ''), NULLIF(LTRIM(RTRIM(mu.full_name)), ''), mu.email) AS name,
        mu.email AS email,
        p.employee_code AS employeeCode,
        p.department AS department,
        p.sat_group AS satGroup
      FROM mobile_users mu
      LEFT JOIN fc_employee_profiles p ON LOWER(p.email) = LOWER(mu.email)
      ${WEB_NAME_APPLY}
      WHERE mu.id = @id
    `);
  const row = result.recordset[0];
  return row
    ? {
        mobileUserId: row.mobileUserId,
        name: row.name,
        email: row.email,
        employeeCode: row.employeeCode ?? null,
        department: row.department ?? null,
        satGroup: row.satGroup ?? null,
      }
    : null;
}

export async function getTimesheet(mobileUserId: string, month: string): Promise<Timesheet | null> {
  const employee = await getTimesheetEmployee(mobileUserId);
  if (!employee) return null;

  const { from, to, last, days } = monthBounds(month);
  const pool = await getReadPool();

  const [detailing, breakdown, adjustments, holidays, reasons, assigned, rosterDuty, deductionRows, rosterAdjustments] =
    await Promise.all([
    pool
      .request()
      .input('id', sql.NVarChar(100), mobileUserId)
      .input('from', sql.Date, from)
      .input('to', sql.Date, to)
      .query(`
        SELECT CONVERT(varchar(10), COALESCE(dr.detail_date, CAST(dr.submitted_at AS DATE)), 23) AS d,
          MIN(dr.start_time) AS reportStart,
          COUNT(*) AS jobs,
          SUM(COALESCE(dr.number_of_detail, 1)) AS detailCount,
          -- Recovery/Breakdown jobs ride the detailing stream too (CRSR job
          -- refs / BREAKDOWN planner slot) — split them out so the incentive
          -- tables can attribute them to RECOVERY, not DETAILING.
          SUM(CASE WHEN dr.time_slot = 'BREAKDOWN'
                     OR UPPER(COALESCE(NULLIF(LTRIM(RTRIM(dr.detail_no)), ''), j.detail_id, '')) LIKE 'CRSR%'
                   THEN 1 ELSE 0 END) AS recoveryFormJobs,
          SUM(CASE WHEN dr.time_slot = 'BREAKDOWN'
                     OR UPPER(COALESCE(NULLIF(LTRIM(RTRIM(dr.detail_no)), ''), j.detail_id, '')) LIKE 'CRSR%'
                   THEN COALESCE(dr.number_of_detail, 1) ELSE 0 END) AS recoveryFormDetails,
          SUM(COALESCE(dr.total_trip_allowance, 0)) AS tripsAmount,
          MIN(dr.overtime_start) AS otStart,
          MAX(dr.overtime_end) AS otEnd,
          SUM(COALESCE(dr.overtime_hours, 0)) AS otHours,
          -- submitted_at is UTC on Prisma-written rows but SGT wall time on
          -- auto-claimed rows (GETDATE inserts) — normalize to SGT for display.
          MAX(CONVERT(varchar(5), CAST(
            CASE WHEN dr.auto_claimed = 1 THEN dr.submitted_at ELSE DATEADD(hour, 8, dr.submitted_at) END
          AS TIME))) AS lastSubmit,
          STRING_AGG(NULLIF(LTRIM(RTRIM(j.detail_id)), ''), ',') AS jobRefs
        FROM detailing_reports dr
        LEFT JOIN fc_detailing_jobs j ON j.id = dr.detailing_job_id
        WHERE dr.mobile_user_id = @id
          AND COALESCE(dr.detail_date, CAST(dr.submitted_at AS DATE)) >= @from
          AND COALESCE(dr.detail_date, CAST(dr.submitted_at AS DATE)) < @to
          AND ${EFFECTIVE_REPORT_SQL}
        GROUP BY CONVERT(varchar(10), COALESCE(dr.detail_date, CAST(dr.submitted_at AS DATE)), 23)
      `),
    pool
      .request()
      .input('id', sql.NVarChar(100), mobileUserId)
      .input('from', sql.Date, from)
      .input('to', sql.Date, to)
      .query(`
        SELECT CONVERT(varchar(10), COALESCE(br.activation_date, CAST(br.submitted_at AS DATE)), 23) AS d,
          MIN(br.activation_time) AS reportStart,
          COUNT(*) AS jobs,
          MIN(br.overtime_start) AS otStart,
          MAX(br.overtime_end) AS otEnd,
          SUM(COALESCE(br.overtime_hours, 0)) AS otHours,
          MAX(CONVERT(varchar(5), CAST(
            CASE WHEN br.auto_claimed = 1 THEN br.submitted_at ELSE DATEADD(hour, 8, br.submitted_at) END
          AS TIME))) AS lastSubmit,
          STRING_AGG(NULLIF(LTRIM(RTRIM(sj.detail_id)), ''), ',') AS jobRefs
        FROM breakdown_reports br
        LEFT JOIN breakdown_cases bc ON bc.id = br.breakdown_case_id
        LEFT JOIN fc_detailing_jobs sj ON sj.id = bc.source_detailing_job_id
        WHERE br.mobile_user_id = @id
          AND COALESCE(br.activation_date, CAST(br.submitted_at AS DATE)) >= @from
          AND COALESCE(br.activation_date, CAST(br.submitted_at AS DATE)) < @to
        GROUP BY CONVERT(varchar(10), COALESCE(br.activation_date, CAST(br.submitted_at AS DATE)), 23)
      `),
    pool
      .request()
      .input('email', sql.NVarChar(255), employee.email.toLowerCase())
      .input('from', sql.Date, from)
      .input('to', sql.Date, to)
      .query(`
        SELECT CONVERT(varchar(10), work_date, 23) AS d,
          attach_out_amount AS attachOut,
          limo_amount AS limo,
          trips_amount_override AS tripsOverride,
          less_standby_hours AS lessStandby,
          start_override AS startOverride,
          end_override AS endOverride,
          remarks,
          incentive_deduction AS incentiveDeduction,
          deduction_remarks AS deductionRemarks
        FROM fc_timesheet_adjustments
        WHERE LOWER(email) = @email AND work_date >= @from AND work_date < @to
      `),
    pool
      .request()
      .input('from', sql.Date, from)
      .input('to', sql.Date, to)
      .query(`
        SELECT CONVERT(varchar(10), holiday_date, 23) AS d, name
        FROM fc_public_holidays
        WHERE holiday_date >= @from AND holiday_date < @to
      `),
    // OT reasons need per-report rows (the aggregations collapse them).
    pool
      .request()
      .input('id', sql.NVarChar(100), mobileUserId)
      .input('from', sql.Date, from)
      .input('to', sql.Date, to)
      .query(`
      SELECT CONVERT(varchar(10), COALESCE(detail_date, CAST(submitted_at AS DATE)), 23) AS d,
        overtime_reason AS reason
      FROM detailing_reports dr
      WHERE dr.mobile_user_id = @id AND dr.overtime_reason IS NOT NULL
        AND COALESCE(dr.detail_date, CAST(dr.submitted_at AS DATE)) >= @from
        AND COALESCE(dr.detail_date, CAST(dr.submitted_at AS DATE)) < @to
        AND ${EFFECTIVE_REPORT_SQL}
      UNION ALL
      SELECT CONVERT(varchar(10), COALESCE(activation_date, CAST(submitted_at AS DATE)), 23) AS d,
        overtime_reason AS reason
      FROM breakdown_reports
      WHERE mobile_user_id = @id AND overtime_reason IS NOT NULL
        AND COALESCE(activation_date, CAST(submitted_at AS DATE)) >= @from
        AND COALESCE(activation_date, CAST(submitted_at AS DATE)) < @to
      `),
    // Earnings Ledger: CCE assignments (Daily WD / Saturday qualifier),
    // Breakdown Roster duty (RECOVERY only) and per-line deductions.
    loadAssignedJobsByDay(mobileUserId, employee.email, from, last),
    loadRosterDutyByDay(mobileUserId, from, last),
    listDeductions(employee.email, from, last),
    rosterAdjustmentsTotal(mobileUserId, month),
  ]);

  // JOB deductions name a report id — resolve each to its incentive table.
  const jobDeductionIds = deductionRows.flatMap((d) => (d.targetKind === 'JOB' && d.targetRef ? [d.targetRef] : []));
  const reportCategories = await loadReportCategories(mobileUserId, from, last, jobDeductionIds);
  const categoryOf = (id: string) => reportCategories.get(id);
  const deductionsByCategory = splitDeductionsByCategory(deductionRows, categoryOf);
  const deductionsByKind = groupDeductionsByKind(deductionRows, categoryOf);
  const deductionsByDay = groupDeductions(deductionRows);

  const byDay = new Map<string, DailyAgg>();
  const agg = (d: string) => {
    let a = byDay.get(d);
    if (!a) {
      a = emptyAgg();
      byDay.set(d, a);
    }
    return a;
  };

  for (const r of detailing.recordset) {
    const a = agg(r.d);
    a.reportStart = minOrKeep(a.reportStart, clockToMin(r.reportStart));
    a.reportEnd = maxOrKeep(a.reportEnd, clockToMin(r.lastSubmit));
    a.otStart = minOrKeep(a.otStart, clockToMin(r.otStart));
    a.otEnd = maxOrKeep(a.otEnd, clockToMin(r.otEnd));
    a.declaredOtHours += Number(r.otHours) || 0;
    a.detailingJobs += Number(r.jobs) || 0;
    a.detailCount += Number(r.detailCount) || 0;
    a.recoveryFormJobs += Number(r.recoveryFormJobs) || 0;
    a.recoveryFormDetails += Number(r.recoveryFormDetails) || 0;
    a.tripsAmount += Number(r.tripsAmount) || 0;
    if (r.jobRefs) a.jobRefs.push(...String(r.jobRefs).split(',').filter(Boolean));
  }
  for (const r of breakdown.recordset) {
    const a = agg(r.d);
    a.reportStart = minOrKeep(a.reportStart, clockToMin(r.reportStart));
    a.reportEnd = maxOrKeep(a.reportEnd, clockToMin(r.lastSubmit));
    a.otStart = minOrKeep(a.otStart, clockToMin(r.otStart));
    a.otEnd = maxOrKeep(a.otEnd, clockToMin(r.otEnd));
    a.declaredOtHours += Number(r.otHours) || 0;
    a.breakdownJobs += Number(r.jobs) || 0;
    if (r.jobRefs) a.jobRefs.push(...String(r.jobRefs).split(',').filter(Boolean));
  }
  for (const r of reasons.recordset) {
    const a = byDay.get(r.d);
    if (a && r.reason) a.otReasons.push(String(r.reason));
  }

  const adjByDay = new Map<string, (typeof adjustments.recordset)[number]>();
  for (const r of adjustments.recordset) adjByDay.set(r.d, r);

  const holidayByDay = new Map<string, string>();
  for (const r of holidays.recordset) holidayByDay.set(r.d, r.name);

  const daysOut: TimesheetDay[] = [];
  for (let i = 1; i <= days; i++) {
    const date = `${month}-${String(i).padStart(2, '0')}`;
    const weekday = isoWeekday(date);
    const a = byDay.get(date) ?? emptyAgg();
    const adj = adjByDay.get(date);

    const hasActivity = a.detailingJobs + a.breakdownJobs > 0;
    const resolved = resolveDayClocks({
      weekday,
      hasActivity,
      reportStart: a.reportStart,
      reportEnd: a.reportEnd,
      otStart: a.otStart,
      otEnd: a.otEnd,
    });

    const start = clockToMin(adj?.startOverride) ?? resolved.start;
    const end = clockToMin(adj?.endOverride) ?? resolved.end;
    const lessStandbyHours = Number(adj?.lessStandby) || 0;

    const computed = computeDay({ weekday, start, end, lessStandbyHours });

    const tripsOverridden = adj?.tripsOverride != null;
    const tripsAmount = tripsOverridden ? Number(adj?.tripsOverride) : round2(a.tripsAmount);
    const attachOutAmount = Number(adj?.attachOut) || 0;
    const limoAmount = Number(adj?.limo) || 0;

    const asg = assigned.get(date);
    const duty = rosterDuty.get(date);
    const ded = deductionsByDay.get(date);
    // A migrated DAY row supersedes the legacy whole-day figure for that date.
    const legacyDeduction = ded?.hasDayRow ? 0 : Number(adj?.incentiveDeduction) || 0;

    daysOut.push({
      date,
      weekday,
      publicHoliday: holidayByDay.get(date) ?? null,
      start: minToClock(start),
      end: minToClock(end),
      timeIn: minToClock(a.reportStart),
      timeOut: minToClock(a.reportEnd),
      otTimeIn: minToClock(a.otStart),
      otTimeOut: minToClock(a.otEnd),
      jobRefs: [...new Set(a.jobRefs)],
      ot15: computed.ot15,
      ot20: computed.ot20,
      workSaturday: computed.workSaturday,
      totalLessMeal: computed.totalLessMeal,
      totalNet: computed.totalNet,
      lessStandbyHours,
      standby: computed.standby,
      otCapped: resolved.otCapped,
      tripsAmount,
      tripsOverridden,
      attachOutAmount,
      limoAmount,
      allowanceTotal: round2(tripsAmount + attachOutAmount + limoAmount),
      detailingJobs: a.detailingJobs,
      breakdownJobs: a.breakdownJobs,
      detailCount: a.detailCount,
      recoveryFormJobs: a.recoveryFormJobs,
      recoveryFormDetails: a.recoveryFormDetails,
      declaredOtHours: round2(a.declaredOtHours),
      otReasons: a.otReasons,
      remarks: adj?.remarks ?? null,
      incentiveDeduction: legacyDeduction,
      deductionRemarks: adj?.deductionRemarks ?? null,
      hasAdjustment: adj != null,
      assignedJobs: asg?.jobIds.size ?? 0,
      assignedRecoveryJobs: asg?.recoveryJobIds.size ?? 0,
      assignedJobRefs: asg?.jobRefs ?? [],
      rosterSlot: duty?.slot ?? null,
      rosterDayType: duty?.dayType ?? null,
      rosterDutyAmount: duty ? round2(duty.amount) : 0,
      lineDeductions: ded?.total ?? 0,
    });
  }

  const totals: TimesheetTotals = {
    ot15: round2(daysOut.reduce((s, d) => s + d.ot15, 0)),
    ot20: round2(daysOut.reduce((s, d) => s + d.ot20, 0)),
    totalLessMeal: round2(daysOut.reduce((s, d) => s + d.totalLessMeal, 0)),
    totalNet: round2(daysOut.reduce((s, d) => s + d.totalNet, 0)),
    standbyDays: daysOut.filter((d) => d.standby).length,
    tripsAmount: round2(daysOut.reduce((s, d) => s + d.tripsAmount, 0)),
    attachOutAmount: round2(daysOut.reduce((s, d) => s + d.attachOutAmount, 0)),
    limoAmount: round2(daysOut.reduce((s, d) => s + d.limoAmount, 0)),
    allowanceTotal: round2(daysOut.reduce((s, d) => s + d.allowanceTotal, 0)),
    detailingJobs: daysOut.reduce((s, d) => s + d.detailingJobs, 0),
    breakdownJobs: daysOut.reduce((s, d) => s + d.breakdownJobs, 0),
    workedDays: daysOut.filter((d) => d.start !== '').length,
    deductions: round2(daysOut.reduce((s, d) => s + d.lineDeductions + d.incentiveDeduction, 0)),
    rosterDuty: round2(daysOut.reduce((s, d) => s + d.rosterDutyAmount, 0)),
  };

  return { employee, month, days: daysOut, totals, deductionsByCategory, deductionsByKind, rosterAdjustments };
}

export interface TimesheetEmployeeListRow extends TimesheetEmployee {
  monthJobs: number;
}

/** Active mobile crew, with the selected month's job count for quick scanning. */
export async function listTimesheetEmployees(month: string): Promise<TimesheetEmployeeListRow[]> {
  const { from, to } = monthBounds(month);
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('from', sql.Date, from)
    .input('to', sql.Date, to)
    .query(`
      SELECT mu.id AS mobileUserId,
        COALESCE(NULLIF(LTRIM(RTRIM(wu.full_name)), ''), NULLIF(LTRIM(RTRIM(mu.full_name)), ''), mu.email) AS name,
        mu.email AS email,
        p.employee_code AS employeeCode,
        p.department AS department,
        p.sat_group AS satGroup,
        (
          SELECT COUNT(*) FROM detailing_reports dr
          WHERE dr.mobile_user_id = mu.id
            AND COALESCE(dr.detail_date, CAST(dr.submitted_at AS DATE)) >= @from
            AND COALESCE(dr.detail_date, CAST(dr.submitted_at AS DATE)) < @to
            AND ${EFFECTIVE_REPORT_SQL}
        ) + (
          SELECT COUNT(*) FROM breakdown_reports br
          WHERE br.mobile_user_id = mu.id
            AND COALESCE(br.activation_date, CAST(br.submitted_at AS DATE)) >= @from
            AND COALESCE(br.activation_date, CAST(br.submitted_at AS DATE)) < @to
        ) AS monthJobs
      FROM mobile_users mu
      LEFT JOIN fc_employee_profiles p ON LOWER(p.email) = LOWER(mu.email)
      ${WEB_NAME_APPLY}
      WHERE mu.active = 1
      ORDER BY name ASC
    `);
  return result.recordset.map((r) => ({
    mobileUserId: r.mobileUserId,
    name: r.name,
    email: r.email,
    employeeCode: r.employeeCode ?? null,
    department: r.department ?? null,
    satGroup: r.satGroup ?? null,
    monthJobs: Number(r.monthJobs) || 0,
  }));
}

export interface AdjustmentInput {
  email: string;
  date: string; // YYYY-MM-DD
  attachOutAmount?: number;
  limoAmount?: number;
  tripsAmountOverride?: number | null;
  lessStandbyHours?: number;
  startOverride?: string | null;
  endOverride?: string | null;
  remarks?: string | null;
  incentiveDeduction?: number | null;
  deductionRemarks?: string | null;
  updatedByUserId?: number;
}

/** Upsert a day's manual figures. Only the provided fields change. */
export async function upsertAdjustment(input: AdjustmentInput): Promise<void> {
  const pool = await getPool();
  const email = input.email.toLowerCase();

  const sets: string[] = [];
  const request = pool
    .request()
    .input('email', sql.NVarChar(255), email)
    .input('date', sql.Date, input.date)
    .input('uid', sql.Int, input.updatedByUserId ?? null);

  if (input.attachOutAmount !== undefined) {
    sets.push('attach_out_amount = @attachOut');
    request.input('attachOut', sql.Decimal(12, 2), input.attachOutAmount);
  }
  if (input.limoAmount !== undefined) {
    sets.push('limo_amount = @limo');
    request.input('limo', sql.Decimal(12, 2), input.limoAmount);
  }
  if (input.tripsAmountOverride !== undefined) {
    sets.push('trips_amount_override = @tripsOverride');
    request.input('tripsOverride', sql.Decimal(12, 2), input.tripsAmountOverride);
  }
  if (input.lessStandbyHours !== undefined) {
    sets.push('less_standby_hours = @lessStandby');
    request.input('lessStandby', sql.Decimal(5, 2), input.lessStandbyHours);
  }
  if (input.startOverride !== undefined) {
    sets.push('start_override = @startOverride');
    request.input('startOverride', sql.VarChar(5), input.startOverride);
  }
  if (input.endOverride !== undefined) {
    sets.push('end_override = @endOverride');
    request.input('endOverride', sql.VarChar(5), input.endOverride);
  }
  if (input.remarks !== undefined) {
    sets.push('remarks = @remarks');
    request.input('remarks', sql.NVarChar(500), input.remarks);
  }
  if (input.incentiveDeduction !== undefined) {
    sets.push('incentive_deduction = @deduction');
    request.input('deduction', sql.Decimal(12, 2), input.incentiveDeduction);
  }
  if (input.deductionRemarks !== undefined) {
    sets.push('deduction_remarks = @deductionRemarks');
    request.input('deductionRemarks', sql.NVarChar(500), input.deductionRemarks);
  }
  if (!sets.length) return;

  // Every fragment in `sets` is a hardcoded literal paired with a parameterized
  // @input above — no identifier or value ever derives from request data.
  await request.query(`
    MERGE fc_timesheet_adjustments AS t
    USING (SELECT @email AS email, @date AS work_date) AS s
      ON t.email = s.email AND t.work_date = s.work_date
    WHEN MATCHED THEN UPDATE SET ${sets.join(', ')}, updated_by_user_id = @uid, updated_at = GETDATE()
    WHEN NOT MATCHED THEN INSERT (email, work_date, ${sets.map((s) => s.split(' = ')[0]).join(', ')}, updated_by_user_id)
      VALUES (s.email, s.work_date, ${sets.map((s) => s.split(' = ')[1]).join(', ')}, @uid);
  `);
}

export interface ProfileInput {
  email: string;
  employeeCode?: string | null;
  department?: string | null;
  satGroup?: string | null;
  updatedByUserId?: number;
}

/** Upsert an employee's payroll identity (code + department). */
export async function upsertEmployeeProfile(input: ProfileInput): Promise<void> {
  const pool = await getPool();
  await pool
    .request()
    .input('email', sql.NVarChar(255), input.email.toLowerCase())
    .input('code', sql.NVarChar(50), input.employeeCode ?? null)
    .input('dept', sql.NVarChar(100), input.department ?? null)
    .input('sat', sql.NVarChar(10), input.satGroup ?? null)
    .input('uid', sql.Int, input.updatedByUserId ?? null)
    .query(`
      MERGE fc_employee_profiles AS t
      USING (SELECT @email AS email) AS s ON t.email = s.email
      WHEN MATCHED THEN UPDATE SET employee_code = @code, department = @dept,
        sat_group = @sat, updated_by_user_id = @uid, updated_at = GETDATE()
      WHEN NOT MATCHED THEN INSERT (email, employee_code, department, sat_group, updated_by_user_id)
        VALUES (s.email, @code, @dept, @sat, @uid);
    `);
}

/* ── Employee Monthly Time Record: incentive rows ─────────────────────────── */

/** Which of the two side-by-side incentive tables a row belongs to —
 *  DETAILING (CRSVC/CRRTL jobs) or RECOVERY (CRSR / breakdown jobs). */
export type IncentiveCategory = 'DETAILING' | 'RECOVERY';

export interface IncentiveRow {
  seq: number;
  category: IncentiveCategory;
  incentiveType: string;
  amountCcr: number | null;
  amountAdmin: number | null;
}

/** The record sheet's stock incentive types — seeds a blank month. */
export const DEFAULT_INCENTIVE_TYPES = [
  '$12/25 OT Trip',
  'Detailing $2',
  '$10 Daily WD Incentive',
  '$20 Saturday Incentive',
  '$2 Mobile Allowance',
  'KPI Incentive $50',
  'Part-Timer $14/Hr',
] as const;

export async function listIncentiveRows(email: string, month: string): Promise<IncentiveRow[]> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('email', sql.NVarChar(255), email.toLowerCase())
    .input('month', sql.VarChar(7), month)
    .query(`
      SELECT seq, category, incentive_type AS incentiveType,
             amount_ccr AS amountCcr, amount_admin AS amountAdmin
      FROM fc_timesheet_incentive_rows
      WHERE LOWER(email) = @email AND period_month = @month
      ORDER BY category ASC, seq ASC
    `);
  return result.recordset.map((r) => ({
    seq: Number(r.seq),
    category: String(r.category).toUpperCase() === 'RECOVERY' ? 'RECOVERY' : 'DETAILING',
    incentiveType: String(r.incentiveType),
    amountCcr: r.amountCcr == null ? null : Number(r.amountCcr),
    amountAdmin: r.amountAdmin == null ? null : Number(r.amountAdmin),
  }));
}

/** Replace one table's incentive rows wholesale — the editor submits the full
 *  list for its category (workshop/job-scope pattern: rows are added, edited
 *  and removed as a set, so a diff-merge buys nothing). The other category's
 *  rows are untouched. */
export async function saveIncentiveRows(args: {
  email: string;
  month: string;
  category: IncentiveCategory;
  rows: { incentiveType: string; amountCcr: number | null; amountAdmin: number | null }[];
  updatedByUserId?: number;
}): Promise<void> {
  const pool = await getPool();
  const email = args.email.toLowerCase();

  const del = pool
    .request()
    .input('email', sql.NVarChar(255), email)
    .input('month', sql.VarChar(7), args.month)
    .input('cat', sql.NVarChar(20), args.category);
  await del.query(
    'DELETE FROM fc_timesheet_incentive_rows WHERE LOWER(email) = @email AND period_month = @month AND category = @cat',
  );

  for (let i = 0; i < args.rows.length; i++) {
    const row = args.rows[i];
    await pool
      .request()
      .input('email', sql.NVarChar(255), email)
      .input('month', sql.VarChar(7), args.month)
      .input('cat', sql.NVarChar(20), args.category)
      .input('seq', sql.Int, i + 1)
      .input('type', sql.NVarChar(100), row.incentiveType.slice(0, 100))
      .input('ccr', sql.Decimal(12, 2), row.amountCcr)
      .input('admin', sql.Decimal(12, 2), row.amountAdmin)
      .input('uid', sql.Int, args.updatedByUserId ?? null)
      .query(`
        INSERT INTO fc_timesheet_incentive_rows (
          email, period_month, category, seq, incentive_type, amount_ccr, amount_admin, updated_by_user_id
        ) VALUES (@email, @month, @cat, @seq, @type, @ccr, @admin, @uid)
      `);
  }
}

export interface MobileClaimOtTrips {
  /** Major-job claim $ on DETAILING jobs (CRSVC/CRRTL refs) for the month. */
  detailing: number;
  /** Major-job claim $ on RECOVERY/BREAKDOWN jobs (CRSR refs) for the month. */
  recovery: number;
}

/** Mobile-derived OT-trip claim totals ($12/25/32/40 tiers), split by the job
 *  identity the claim rode on — CRSR refs are Recovery/Breakdown jobs, all
 *  other refs are Detailing jobs. */
export async function getMobileClaimAmounts(
  mobileUserId: string,
  email: string,
  month: string,
): Promise<MobileClaimOtTrips> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('id', sql.NVarChar(100), mobileUserId)
    .input('email', sql.VarChar(255), email.toLowerCase())
    .input('month', sql.VarChar(7), month)
    .query(`
      SELECT
        COALESCE(SUM(CASE WHEN s.approval_status <> 'REJECTED'
                            AND UPPER(COALESCE(j.detail_id, '')) NOT LIKE 'CRSR%'
                          THEN s.major_claim_amount END), 0) AS majorDetailing,
        COALESCE(SUM(CASE WHEN s.approval_status <> 'REJECTED'
                            AND UPPER(COALESCE(j.detail_id, '')) LIKE 'CRSR%'
                          THEN s.major_claim_amount END), 0) AS majorRecovery
      FROM fc_runner_submissions s
      LEFT JOIN fc_detailing_jobs j ON j.id = s.job_id
      WHERE (s.mobile_user_id = @id OR LOWER(s.ccr_email) = @email)
        AND CONVERT(varchar(7), COALESCE(j.job_date, s.submitted_at), 126) = @month
    `);
  const row = result.recordset[0];
  return {
    detailing: round2(Number(row?.majorDetailing ?? 0)),
    recovery: round2(Number(row?.majorRecovery ?? 0)),
  };
}
