/**
 * Day receipt behind the record sheet's expandable day rows — every dollar of
 * the day itemised as a line the CCE can read, explain and deduct from:
 *
 *   JOB          one per mobile report (detailing_reports carry the claims:
 *                major-job tiers + No. of Detailing × $2 + trip allowance;
 *                breakdown_reports carry no dollars)
 *   DAILY_WD /   per category, when ≥1 job was ASSIGNED that day (dispatch or
 *   SATURDAY     workshop pair) — evidence = the assigned job refs
 *   ROSTER_DUTY  when the employee held a Breakdown Roster slot (RECOVERY)
 *
 * Deductions (fc_timesheet_deductions) attach to their line by
 * (targetKind, targetRef); a deduction whose line no longer exists (report
 * deleted, assignment cancelled) is kept visible on a zero-amount line so it
 * still counts and can still be removed. The legacy whole-day deduction
 * (fc_timesheet_adjustments.incentive_deduction) is `dayDeduction` until a
 * migrated DAY row supersedes it.
 *
 * All money DECIMAL(12,2) SGD.
 * Spec: docs/superpowers/specs/2026-09-04-earnings-ledger-design.md
 */
import sql from 'mssql';
import { getReadPool } from '@/lib/db';
import { SLOT_LABEL, DAY_TYPE_LABEL } from '@/lib/breakdownRoster/types';
import type {
  DayReceipt,
  IncentiveCategory,
  JobFailure,
  LedgerDeduction,
  LedgerLine,
} from '@/lib/earningsLedger/types';
import {
  DAILY_WD_AMOUNT,
  SATURDAY_AMOUNT,
  qualifiesDailyWd,
  qualifiesSaturday,
  receiptTotals,
} from '@/lib/earningsLedger/rules';
import { DETAIL_RATE } from '@/lib/earningsLedger/rates';
import { loadAssignedJobsByDay, type DayAssignments } from './assignments';
import { loadRosterDutyByDay, type RosterDuty } from './rosterDuty';
import { listDeductions } from './deductions';
import { EFFECTIVE_REPORT_SQL } from '@/server/detailing/effectiveReports';

type JobLine = Extract<LedgerLine, { kind: 'JOB' }>;

/** One parsed mobile report (the JOB line minus deductions). */
export type JobReport = Omit<JobLine, 'kind' | 'deductions'>;

export interface LegacyDayDeduction {
  amount: number;
  remarks: string | null;
  at: string; // ISO
}

export interface DayReceiptInputs {
  date: string;
  reports: readonly JobReport[];
  assignments: DayAssignments | undefined;
  duty: RosterDuty | undefined;
  deductions: readonly LedgerDeduction[];
  legacy: LegacyDayDeduction | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** ISO weekday Mon=1..Sun=7 for a YYYY-MM-DD string. */
function isoWeekday(dateIso: string): number {
  const d = new Date(`${dateIso}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** "12,25" → 37. Tolerates blanks/junk — non-numeric fragments count 0. */
export function sumTierCsv(csv: string | null): number {
  if (!csv) return 0;
  return round2(
    csv
      .split(/[,;/]/)
      .map((s) => Number(s.replace(/[^0-9.]/g, '')))
      .reduce((s, n) => s + (Number.isFinite(n) ? n : 0), 0),
  );
}

const CATEGORIES: readonly IncentiveCategory[] = ['DETAILING', 'RECOVERY'];

const isCategory = (v: string | null): v is IncentiveCategory => v === 'DETAILING' || v === 'RECOVERY';

/** Assigned job refs for one category — recovery refs, or everything else. */
const assignedFor = (a: DayAssignments | undefined, cat: IncentiveCategory): string[] => {
  if (!a) return [];
  if (cat === 'RECOVERY') return a.recoveryJobRefs;
  const recovery = new Set(a.recoveryJobRefs);
  return a.jobRefs.filter((ref) => !recovery.has(ref));
};

const pluralJobs = (n: number) => `${n} job${n === 1 ? '' : 's'}`;

function dailyLines(date: string, assignments: DayAssignments | undefined): LedgerLine[] {
  const weekday = isoWeekday(date);
  const out: LedgerLine[] = [];
  for (const category of CATEGORIES) {
    const refs = assignedFor(assignments, category);
    const evidence = { jobRefs: refs, note: `${pluralJobs(refs.length)} assigned by CCE` };
    if (qualifiesDailyWd(weekday, refs.length)) {
      out.push({ kind: 'DAILY_WD', id: `DAILY_WD:${category}`, category, amount: DAILY_WD_AMOUNT, evidence, deductions: [] });
    }
    if (qualifiesSaturday(weekday, refs.length)) {
      out.push({ kind: 'SATURDAY', id: `SATURDAY:${category}`, category, amount: SATURDAY_AMOUNT, evidence, deductions: [] });
    }
  }
  return out;
}

function rosterLine(duty: RosterDuty | undefined): LedgerLine | null {
  if (!duty) return null;
  return {
    kind: 'ROSTER_DUTY',
    id: 'ROSTER_DUTY',
    category: 'RECOVERY',
    slot: duty.slot,
    dayType: duty.dayType,
    amount: round2(duty.amount),
    evidence: { jobRefs: [], note: `${SLOT_LABEL[duty.slot]} duty · ${DAY_TYPE_LABEL[duty.dayType]}` },
    deductions: [],
  };
}

/** Zero-amount placeholder for a deduction whose line no longer exists. */
function orphanLine(d: LedgerDeduction): LedgerLine | null {
  const category = isCategory(d.targetRef) ? d.targetRef : 'DETAILING';
  const gone = { jobRefs: [] as string[], note: 'Line no longer qualifies — deduction kept' };
  switch (d.targetKind) {
    case 'JOB':
      return {
        kind: 'JOB', id: d.targetRef ?? `JOB:${d.id}`, category, jobRef: null, vehicleNumber: null,
        startTime: null, otStart: null, otEnd: null, numDetails: 0, majorClaimAmount: 0, detailAmount: 0,
        tripAllowance: 0, amount: 0, deductions: [],
      };
    case 'DAILY_WD':
    case 'SATURDAY':
      return { kind: d.targetKind, id: `${d.targetKind}:${category}`, category, amount: 0, evidence: gone, deductions: [] };
    case 'ROSTER_DUTY':
      return {
        kind: 'ROSTER_DUTY', id: 'ROSTER_DUTY', category: 'RECOVERY', slot: 1, dayType: 'WEEKDAY', amount: 0,
        evidence: gone, deductions: [],
      };
    default:
      return null;
  }
}

/** Line a deduction belongs to: JOB by report id, DAILY_WD/SATURDAY by category, ROSTER_DUTY the roster line. */
function lineFor(lines: LedgerLine[], d: LedgerDeduction): LedgerLine | undefined {
  if (d.targetKind === 'JOB') return lines.find((l) => l.kind === 'JOB' && l.id === d.targetRef);
  if (d.targetKind === 'ROSTER_DUTY') return lines.find((l) => l.kind === 'ROSTER_DUTY');
  if (d.targetKind === 'DAILY_WD' || d.targetKind === 'SATURDAY') {
    return lines.find((l) => l.kind === d.targetKind && l.category === d.targetRef);
  }
  return undefined;
}

function attachDeductions(lines: LedgerLine[], deductions: readonly LedgerDeduction[]): LedgerLine[] {
  const out = lines.map((l) => ({ ...l, deductions: [...l.deductions] })) as LedgerLine[];
  for (const d of deductions) {
    if (d.targetKind === 'DAY') continue;
    let line = lineFor(out, d);
    if (!line) {
      const orphan = orphanLine(d);
      if (!orphan) continue;
      out.push(orphan);
      line = orphan;
    }
    line.deductions.push(d);
  }
  return out;
}

/** Pure receipt assembly — exported for tests. */
export function buildDayReceipt(input: DayReceiptInputs): DayReceipt {
  const jobLines: LedgerLine[] = input.reports.map((r) => ({ ...r, kind: 'JOB', deductions: [] }));
  const roster = rosterLine(input.duty);
  const base = [...jobLines, ...dailyLines(input.date, input.assignments), ...(roster ? [roster] : [])];
  const lines = attachDeductions(base, input.deductions);

  // Migrated DAY rows supersede the legacy whole-day figure (never both);
  // the first row is shown, every row counts.
  const dayRows = input.deductions.filter((d) => d.targetKind === 'DAY');
  const dayAmount = dayRows.length
    ? round2(dayRows.reduce((s, d) => s + d.amount, 0))
    : round2(input.legacy?.amount ?? 0);
  const dayDeduction: LedgerDeduction | null =
    dayRows[0] ??
    (input.legacy && input.legacy.amount > 0
      ? {
          id: 0,
          date: input.date,
          targetKind: 'DAY',
          targetRef: null,
          amount: round2(input.legacy.amount),
          remarks: input.legacy.remarks ?? '',
          byName: null,
          at: input.legacy.at,
        }
      : null);

  const money = receiptTotals(lines, dayAmount);
  const recoveryJobs = input.reports.filter((r) => r.category === 'RECOVERY').length;
  return {
    date: input.date,
    lines,
    dayDeduction,
    totals: {
      jobs: input.reports.length,
      detailingJobs: input.reports.length - recoveryJobs,
      recoveryJobs,
      ...money,
      tripAllowance: round2(input.reports.reduce((s, r) => s + r.tripAllowance, 0)),
    },
  };
}

/* ── Loaders ─────────────────────────────────────────────────────────────── */

const str = (v: unknown): string | null => (v == null ? null : String(v));

async function loadReports(mobileUserId: string, date: string): Promise<JobReport[]> {
  const pool = await getReadPool();
  const [detailing, breakdown] = await Promise.all([
    pool
      .request()
      .input('id', sql.NVarChar(100), mobileUserId)
      .input('date', sql.Date, date)
      .query(`
        SELECT dr.id,
          COALESCE(NULLIF(LTRIM(RTRIM(dr.detail_no)), ''), j.detail_id) AS jobRef,
          dr.vehicle_number AS vehicleNumber,
          dr.start_time AS startTime,
          dr.time_slot AS timeSlot,
          COALESCE(dr.number_of_detail, 1) AS numDetails,
          dr.major_job_claim AS majorClaimTiers,
          COALESCE(dr.total_trip_allowance, 0) AS tripAllowance,
          dr.overtime_start AS otStart,
          dr.overtime_end AS otEnd,
          dr.failed_at AS failedAt,
          dr.failed_by AS failedBy,
          dr.failure_reason AS failureReason,
          dr.failure_reviewed_at AS failureReviewedAt,
          dr.failure_reviewed_by AS failureReviewedBy
        FROM detailing_reports dr
        LEFT JOIN fc_detailing_jobs j ON j.id = dr.detailing_job_id
        WHERE dr.mobile_user_id = @id
          AND COALESCE(dr.detail_date, CAST(dr.submitted_at AS DATE)) = @date
          AND ${EFFECTIVE_REPORT_SQL}
        ORDER BY dr.start_time ASC, dr.submitted_at ASC
      `),
    pool
      .request()
      .input('id', sql.NVarChar(100), mobileUserId)
      .input('date', sql.Date, date)
      .query(`
        SELECT br.id,
          sj.detail_id AS jobRef,
          br.vehicle_number AS vehicleNumber,
          br.activation_time AS startTime,
          br.overtime_start AS otStart,
          br.overtime_end AS otEnd
        FROM breakdown_reports br
        LEFT JOIN breakdown_cases bc ON bc.id = br.breakdown_case_id
        LEFT JOIN fc_detailing_jobs sj ON sj.id = bc.source_detailing_job_id
        WHERE br.mobile_user_id = @id
          AND COALESCE(br.activation_date, CAST(br.submitted_at AS DATE)) = @date
        ORDER BY br.activation_time ASC, br.submitted_at ASC
      `),
  ]);

  const reports: JobReport[] = detailing.recordset.map((r) => {
    const jobRef = str(r.jobRef);
    // Same identity rule as the timesheet split: CRSR ref / BREAKDOWN slot
    // means a Recovery job that rode the detailing lane.
    const isRecovery =
      String(r.timeSlot ?? '').toUpperCase() === 'BREAKDOWN' || (jobRef ?? '').toUpperCase().startsWith('CRSR');
    const majorClaimAmount = sumTierCsv(str(r.majorClaimTiers));
    const numDetails = Number(r.numDetails) || 0;
    const detailAmount = round2(numDetails * DETAIL_RATE);
    return {
      id: String(r.id),
      category: isRecovery ? 'RECOVERY' : 'DETAILING',
      jobRef,
      vehicleNumber: str(r.vehicleNumber),
      startTime: str(r.startTime),
      otStart: str(r.otStart),
      otEnd: str(r.otEnd),
      numDetails,
      majorClaimAmount,
      detailAmount,
      tripAllowance: round2(Number(r.tripAllowance) || 0),
      amount: round2(majorClaimAmount + detailAmount),
      ...failureOf(r),
    };
  });
  for (const r of breakdown.recordset) {
    reports.push({
      id: String(r.id),
      category: 'RECOVERY',
      jobRef: str(r.jobRef),
      vehicleNumber: str(r.vehicleNumber),
      startTime: str(r.startTime),
      otStart: str(r.otStart),
      otEnd: str(r.otEnd),
      numDetails: 0,
      majorClaimAmount: 0,
      detailAmount: 0,
      tripAllowance: 0,
      amount: 0,
    });
  }
  return reports;
}

const isoOrNull = (v: unknown): string | null =>
  v instanceof Date ? v.toISOString() : v ? String(v) : null;

/** The failed-visit marker on an auto report row, or nothing for a normal row. */
export function failureOf(r: Record<string, unknown>): { failure?: JobFailure } {
  const at = isoOrNull(r.failedAt);
  if (!at) return {};
  return {
    failure: {
      at,
      by: str(r.failedBy),
      reason: str(r.failureReason),
      reviewedAt: isoOrNull(r.failureReviewedAt),
      reviewedBy: str(r.failureReviewedBy),
    },
  };
}

async function loadLegacyDayDeduction(email: string, date: string): Promise<LegacyDayDeduction | null> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('email', sql.NVarChar(255), email.toLowerCase())
    .input('date', sql.Date, date)
    .query(`
      SELECT incentive_deduction AS amount, deduction_remarks AS remarks, updated_at AS at
      FROM fc_timesheet_adjustments
      WHERE LOWER(email) = @email AND work_date = @date
    `);
  const row = result.recordset[0];
  if (!row || !(Number(row.amount) > 0)) return null;
  const at = row.at instanceof Date ? row.at.toISOString() : row.at ? String(row.at) : `${date}T00:00:00.000Z`;
  return { amount: Number(row.amount), remarks: str(row.remarks), at };
}

/** One employee's itemised receipt for one day. */
export async function getDayReceipt(mobileUserId: string, email: string, date: string): Promise<DayReceipt> {
  const [reports, assignments, duty, deductions, legacy] = await Promise.all([
    loadReports(mobileUserId, date),
    loadAssignedJobsByDay(mobileUserId, email, date, date),
    loadRosterDutyByDay(mobileUserId, date, date),
    listDeductions(email, date, date),
    loadLegacyDayDeduction(email, date),
  ]);
  return buildDayReceipt({
    date,
    reports,
    assignments: assignments.get(date),
    duty: duty.get(date),
    deductions,
    legacy,
  });
}
