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
 * (targetKind, targetRef); a JOB deduction filed against a since-amended
 * report follows the supersedes chain to the live row. A deduction whose line
 * no longer exists (report deleted, assignment cancelled) is kept visible on a
 * zero-amount line so it still counts and can still be removed.
 *
 * Only effective reports (superseded_at IS NULL) are read; each amended line
 * also carries its visit seq, CCR remarks, the amendment chain and its most
 * recent post-approval delta (`pendingDelta`, whatever its status). A
 * post-approval amendment's money is paid only once its delta is APPROVED:
 * while the latest delta is PENDING or REJECTED its amountDelta is netted
 * out of the line (a negative delta therefore adds the money back). The
 * legacy whole-day deduction (fc_timesheet_adjustments.incentive_deduction)
 * is `dayDeduction` until a migrated DAY row supersedes it.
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
  LineAmendment,
  LinePendingDelta,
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
  /** Superseded report id → live report id, so old deductions follow the amendment chain. */
  supersededIds?: ReadonlyMap<string, string>;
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

/** A JOB deduction filed against a since-amended report re-targets the live row. */
function followChain(d: LedgerDeduction, supersededIds: ReadonlyMap<string, string> | undefined): LedgerDeduction {
  if (d.targetKind !== 'JOB' || !d.targetRef) return d;
  const live = supersededIds?.get(d.targetRef);
  return live ? { ...d, targetRef: live } : d;
}

function attachDeductions(
  lines: LedgerLine[],
  deductions: readonly LedgerDeduction[],
  supersededIds?: ReadonlyMap<string, string>,
): LedgerLine[] {
  const out = lines.map((l) => ({ ...l, deductions: [...l.deductions] })) as LedgerLine[];
  for (const raw of deductions) {
    if (raw.targetKind === 'DAY') continue;
    const d = followChain(raw, supersededIds);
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
  const lines = attachDeductions(base, input.deductions, input.supersededIds);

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

interface LoadedReports {
  reports: JobReport[];
  /** Superseded report id → live report id for every amended line of the day. */
  supersededIds: Map<string, string>;
}

async function loadReports(mobileUserId: string, date: string): Promise<LoadedReports> {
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
          dr.failure_reviewed_by AS failureReviewedBy,
          dr.visit_seq AS visitSeq,
          dr.remarks AS remarks,
          dr.detail_reason AS detailReason,
          dr.supersedes_report_id AS supersedesReportId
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

  const chain = detailing.recordset.length ? await loadAmendmentChain(pool, mobileUserId, date) : EMPTY_CHAIN;

  const reports: JobReport[] = detailing.recordset.map((r) => {
    const jobRef = str(r.jobRef);
    // Same identity rule as the timesheet split: CRSR ref / BREAKDOWN slot
    // means a Recovery job that rode the detailing lane.
    const isRecovery =
      String(r.timeSlot ?? '').toUpperCase() === 'BREAKDOWN' || (jobRef ?? '').toUpperCase().startsWith('CRSR');
    const majorClaimAmount = sumTierCsv(str(r.majorClaimTiers));
    const numDetails = Number(r.numDetails) || 0;
    const pendingDelta = chain.latestDeltas.get(String(r.id)) ?? null;
    const unapproved = unapprovedAmount(pendingDelta);
    const detailAmount = clampMoney(numDetails * DETAIL_RATE - unapproved);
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
      amount: clampMoney(majorClaimAmount + numDetails * DETAIL_RATE - unapproved),
      ...failureOf(r),
      visitSeq: r.visitSeq == null ? null : Number(r.visitSeq),
      remarks: str(r.remarks),
      detailReason: str(r.detailReason),
      ...amendmentsOf(chain, String(r.id)),
      pendingDelta,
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
  return { reports, supersededIds: chain.supersededIds };
}

/* ── Amendment chain ─────────────────────────────────────────────────────── */

interface AmendmentChain {
  /** Live report id → amendments, newest first. */
  amendments: ReadonlyMap<string, LineAmendment[]>;
  /** Live report id → its most recent post-approval delta, whatever its status. */
  latestDeltas: ReadonlyMap<string, LinePendingDelta>;
  /** Superseded report id → live report id. */
  supersededIds: Map<string, string>;
}

const EMPTY_CHAIN: AmendmentChain = { amendments: new Map(), latestDeltas: new Map(), supersededIds: new Map() };

const clampMoney = (n: number) => Math.max(0, round2(n));

/** Money on the line that finance has not signed off: the latest delta unless it is APPROVED. */
function unapprovedAmount(delta: LinePendingDelta | null): number {
  if (!delta || delta.approvalStatus === 'APPROVED') return 0;
  return delta.amountDelta;
}

type ReadPool = Awaited<ReturnType<typeof getReadPool>>;

const dayRequest = (pool: ReadPool, mobileUserId: string, date: string) =>
  pool.request().input('id', sql.NVarChar(100), mobileUserId).input('date', sql.Date, date);

/** Each live amended report's chain of predecessors (depth 0 = the live row). */
const CHAIN_SQL = `
  ;WITH chain AS (
    SELECT cur.id AS line_id, cur.id, cur.supersedes_report_id, cur.number_of_detail, cur.amended_by,
      cur.amended_via, cur.change_reason, cur.submitted_at, 0 AS depth
    FROM detailing_reports cur
    WHERE cur.mobile_user_id = @id AND cur.superseded_at IS NULL AND cur.supersedes_report_id IS NOT NULL
      AND COALESCE(cur.detail_date, CAST(cur.submitted_at AS DATE)) = @date
    UNION ALL
    SELECT c.line_id, p.id, p.supersedes_report_id, p.number_of_detail, p.amended_by,
      p.amended_via, p.change_reason, p.submitted_at, c.depth + 1
    FROM chain c JOIN detailing_reports p ON p.id = c.supersedes_report_id
  )
  SELECT line_id, id, supersedes_report_id AS prev_id, number_of_detail, amended_by, amended_via,
    change_reason, submitted_at, depth
  FROM chain ORDER BY line_id, depth
`;

/** Top-ups on the day's live reports, newest first. */
const DELTAS_SQL = `
  SELECT d.id, d.report_id, d.details_delta, d.amount_delta, d.reason, d.approval_status
  FROM fc_runner_submission_deltas d
  JOIN detailing_reports dr ON dr.id = d.report_id
  WHERE dr.mobile_user_id = @id AND dr.superseded_at IS NULL
    AND COALESCE(dr.detail_date, CAST(dr.submitted_at AS DATE)) = @date
  ORDER BY d.created_at DESC
`;

/** Every superseded id behind each of the day's live reports. */
const ALIAS_SQL = `
  ;WITH live AS (
    SELECT id FROM detailing_reports WHERE mobile_user_id = @id AND superseded_at IS NULL
      AND COALESCE(detail_date, CAST(submitted_at AS DATE)) = @date
  ), chain AS (
    SELECT l.id AS new_id, r.supersedes_report_id AS old_id
    FROM live l JOIN detailing_reports r ON r.id = l.id WHERE r.supersedes_report_id IS NOT NULL
    UNION ALL
    SELECT c.new_id, p.supersedes_report_id
    FROM chain c JOIN detailing_reports p ON p.id = c.old_id WHERE p.supersedes_report_id IS NOT NULL
  )
  SELECT old_id, new_id FROM chain WHERE old_id IS NOT NULL
`;

async function loadAmendmentChain(pool: ReadPool, mobileUserId: string, date: string): Promise<AmendmentChain> {
  const [chain, deltas, aliases] = await Promise.all([
    dayRequest(pool, mobileUserId, date).query(CHAIN_SQL),
    dayRequest(pool, mobileUserId, date).query(DELTAS_SQL),
    dayRequest(pool, mobileUserId, date).query(ALIAS_SQL),
  ]);
  return {
    amendments: groupAmendments(chain.recordset),
    latestDeltas: latestDeltas(deltas.recordset),
    supersededIds: new Map(aliases.recordset.map((r) => [String(r.old_id), String(r.new_id)])),
  };
}

const viaOf = (v: unknown): LineAmendment['via'] => (v === 'MOBILE' || v === 'WEB' ? v : null);

/** Chain rows (ordered line_id, depth) → one hop per (row, predecessor) pair, newest first. */
function groupAmendments(rows: Record<string, unknown>[]): Map<string, LineAmendment[]> {
  const byLine = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const key = String(row.line_id);
    byLine.set(key, [...(byLine.get(key) ?? []), row]);
  }
  const out = new Map<string, LineAmendment[]>();
  for (const [lineId, hops] of byLine) {
    const sorted = [...hops].sort((a, b) => Number(a.depth) - Number(b.depth));
    const amendments = sorted.flatMap((row, i) => {
      const prev = sorted[i + 1];
      if (!prev) return [];
      return [{
        fromDetails: Number(prev.number_of_detail ?? 0),
        toDetails: Number(row.number_of_detail ?? 0),
        by: str(row.amended_by),
        at: isoOrNull(row.submitted_at) ?? '',
        reason: str(row.change_reason) ?? '',
        via: viaOf(row.amended_via),
      }];
    });
    if (amendments.length) out.set(lineId, amendments);
  }
  return out;
}

const statusOf = (v: unknown): LinePendingDelta['approvalStatus'] =>
  v === 'APPROVED' || v === 'REJECTED' ? v : 'PENDING';

/** Most recent delta per live report, whatever its status (rows arrive newest first). */
function latestDeltas(rows: Record<string, unknown>[]): Map<string, LinePendingDelta> {
  const out = new Map<string, LinePendingDelta>();
  for (const row of rows) {
    const reportId = String(row.report_id);
    if (out.has(reportId)) continue;
    out.set(reportId, {
      id: Number(row.id),
      detailsDelta: Number(row.details_delta) || 0,
      amountDelta: round2(Number(row.amount_delta) || 0),
      reason: str(row.reason) ?? '',
      approvalStatus: statusOf(row.approval_status),
    });
  }
  return out;
}

/** The `amendments` key only when the line has a chain (keeps unamended lines unchanged). */
function amendmentsOf(chain: AmendmentChain, reportId: string): { amendments?: LineAmendment[] } {
  const amendments = chain.amendments.get(reportId);
  return amendments ? { amendments } : {};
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
  const [loaded, assignments, duty, deductions, legacy] = await Promise.all([
    loadReports(mobileUserId, date),
    loadAssignedJobsByDay(mobileUserId, email, date, date),
    loadRosterDutyByDay(mobileUserId, date, date),
    listDeductions(email, date, date),
    loadLegacyDayDeduction(email, date),
  ]);
  return buildDayReceipt({
    date,
    reports: loaded.reports,
    assignments: assignments.get(date),
    duty: duty.get(date),
    deductions,
    legacy,
    supersededIds: loaded.supersededIds,
  });
}
