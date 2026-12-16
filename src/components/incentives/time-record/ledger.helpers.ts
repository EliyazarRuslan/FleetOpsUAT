import { DAY_TYPE_LABEL, SLOT_LABEL, SLOT_SHORT, type RosterSlot } from '@/lib/breakdownRoster/types';
import { DAILY_WD_AMOUNT, SATURDAY_AMOUNT } from '@/lib/earningsLedger/rules';
import { DETAIL_RATE, KPI_AMOUNT, KPI_JOB_TARGET } from '@/server/timesheet/autoIncentives';
import type { StatStripItem } from '@/components/ui/stat/StatStrip';
import { fmtDate } from '@/lib/format/date';
import { fmtCount, fmtMoney, fmtMoneyShort } from '@/lib/format/number';
import type { AutoAmounts, AutoAmountsView, EarningsPulse, IncentiveCategory, IncentiveRow, LedgerLine, LedgerTargetKind, TimesheetDay } from './types';

/* ------------------------------------------------------------------ *
 * Pure derivations for the Earnings Ledger UI (Employee Monthly Time
 * Record). Everything here is render-free so the React functions stay flat.
 * ------------------------------------------------------------------ */

const round2 = (n: number): number => Math.round(n * 100) / 100;
export { fmtMoney };

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** "4 Sep" from "2026-09-04". */
export function fmtDayShort(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  return `${d} ${MONTH_SHORT[m - 1] ?? ''}`.trim();
}

/** Last calendar day of a "yyyy-mm" month, as "yyyy-mm-dd". */
export function lastDayOfMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(days).padStart(2, '0')}`;
}

/* ── AUTO amounts ──────────────────────────────────────────────────── */

/** Which auto-fed bucket an incentive-type label maps to. */
export type AutoKey = 'breakdown' | 'otTrip' | 'detailing' | 'dailyWd' | 'saturday' | 'kpi';

/** Order matters: 'breakdown' is tested first so "Breakdown incentives" can
 *  never fall into another bucket even if a catalogue label mentions details. */
const AUTO_KEY_MATCHERS: ReadonlyArray<readonly [string, AutoKey]> = [
  ['breakdown incentive', 'breakdown'], // only the roster-duty row, not "Breakdown Job (Office Hour)" etc.
  ['ot trip', 'otTrip'],
  ['detailing', 'detailing'],
  ['daily wd', 'dailyWd'],
  ['saturday', 'saturday'],
  ['kpi', 'kpi'],
];

const AUTO_FIELD: Readonly<Record<AutoKey, keyof AutoAmounts>> = {
  breakdown: 'breakdownRosterAmount',
  otTrip: 'otTripAmount',
  detailing: 'detailingAmount',
  dailyWd: 'dailyWdAmount',
  saturday: 'saturdayAmount',
  kpi: 'kpiAmount',
};

/** Deduction kinds that attach to exactly one AUTO row. JOB / DAY deductions
 *  cannot be split between "OT Trip" and "Detailing $2", so they stay on the
 *  table's footer line instead. */
const ROW_DEDUCTION_KIND: Readonly<Partial<Record<AutoKey, LedgerTargetKind>>> = {
  dailyWd: 'DAILY_WD',
  saturday: 'SATURDAY',
  breakdown: 'ROSTER_DUTY',
};

export function autoKeyFor(type: string): AutoKey | null {
  const t = type.toLowerCase();
  return AUTO_KEY_MATCHERS.find(([needle]) => t.includes(needle))?.[1] ?? null;
}

/** Gross auto amount for a type label; null when not auto-fed or zero. */
export function autoGross(type: string, amounts: AutoAmounts): number | null {
  const key = autoKeyFor(type);
  if (!key) return null;
  return amounts[AUTO_FIELD[key]] || null;
}

/** Deductions aimed at this row's own line kind (0 without a per-kind split). */
export function rowDeduction(type: string, amounts: AutoAmountsView): number {
  const key = autoKeyFor(type);
  const kind = key ? ROW_DEDUCTION_KIND[key] : undefined;
  return kind ? (amounts.deductionsByKind?.[kind] ?? 0) : 0;
}

export interface AutoCell {
  gross: number;
  deduction: number;
  net: number;
}

/** What the AUTO chip shows: "AUTO 10.00 −5.00" → net 5.00. */
export function autoCell(type: string, amounts: AutoAmountsView): AutoCell | null {
  const gross = autoGross(type, amounts);
  if (gross == null) return null;
  const deduction = Math.min(rowDeduction(type, amounts), gross);
  return { gross, deduction: round2(deduction), net: round2(gross - deduction) };
}

/** Category deductions not attributed to any AUTO row: JOB / DAY kinds, or the
 *  whole `deductionsAmount` when the server sent no per-kind split. */
export function unattributedDeductions(amounts: AutoAmountsView, autoTypes: readonly string[]): number {
  const attributed = autoTypes.reduce((s, t) => s + rowDeduction(t, amounts), 0);
  return round2(Math.max((amounts.deductionsAmount ?? 0) - attributed, 0));
}

/* ── "Why this amount" evidence ────────────────────────────────────── */

export interface EvidenceRow {
  date: string;
  label: string;
  amount: number | null;
}

export interface WhyAmount {
  /** One sentence stating the rule behind the number. */
  rule: string;
  rows: EvidenceRow[];
}

const CATEGORY_WORD: Readonly<Record<IncentiveCategory, string>> = {
  DETAILING: 'detailing',
  RECOVERY: 'recovery',
};

/** Jobs the CCE assigned that day, in this table's category. */
export function assignedForCategory(d: TimesheetDay, category: IncentiveCategory): number {
  return category === 'RECOVERY'
    ? d.assignedRecoveryJobs ?? 0
    : Math.max((d.assignedJobs ?? 0) - (d.assignedRecoveryJobs ?? 0), 0);
}

/** Reports submitted that day, in this table's category (same split as the day grid). */
export function submittedForCategory(d: TimesheetDay, category: IncentiveCategory): number {
  return category === 'RECOVERY'
    ? d.breakdownJobs + d.recoveryFormJobs
    : Math.max(d.detailingJobs - d.recoveryFormJobs, 0);
}

const plural = (n: number, word: string): string => fmtCount(n, word);

function refsSuffix(refs: readonly string[]): string {
  if (refs.length === 0) return '';
  const shown = refs.slice(0, 3).join(', ');
  return refs.length > 3 ? ` · ${shown} +${refs.length - 3}` : ` · ${shown}`;
}

function assignedRows(days: readonly TimesheetDay[], category: IncentiveCategory, weekdays: readonly number[], amount: number): EvidenceRow[] {
  const weekdaySet = new Set(weekdays);
  return days.flatMap((d) => {
    const n = assignedForCategory(d, category);
    if (n === 0 || !weekdaySet.has(d.weekday)) return [];
    return [{ date: d.date, label: `${plural(n, 'job')} assigned${refsSuffix(d.assignedJobRefs ?? [])}`, amount }];
  });
}

function rosterRows(days: readonly TimesheetDay[]): EvidenceRow[] {
  return days.flatMap((d) =>
    d.rosterSlot == null
      ? []
      : [{
          date: d.date,
          label: `${SLOT_SHORT[d.rosterSlot]} ${SLOT_LABEL[d.rosterSlot]}${d.rosterDayType ? ` · ${DAY_TYPE_LABEL[d.rosterDayType]}` : ''}`,
          amount: d.rosterDutyAmount ?? 0,
        }],
  );
}

function submittedRows(days: readonly TimesheetDay[], category: IncentiveCategory): EvidenceRow[] {
  return days.flatMap((d) => {
    const n = submittedForCategory(d, category);
    return n === 0 ? [] : [{ date: d.date, label: `${plural(n, 'job')} submitted${refsSuffix(d.jobRefs)}`, amount: null }];
  });
}

function detailRows(days: readonly TimesheetDay[]): EvidenceRow[] {
  return days.flatMap((d) => {
    const n = Math.max(d.detailCount - d.recoveryFormDetails, 0);
    return n === 0 ? [] : [{ date: d.date, label: `${plural(n, 'detail')} × ${fmtMoneyShort(DETAIL_RATE)}`, amount: n * DETAIL_RATE }];
  });
}

const WEEKDAYS = [1, 2, 3, 4, 5] as const;
const SATURDAY = [6] as const;

const WHY_BUILDERS: Readonly<Record<AutoKey, (days: readonly TimesheetDay[], category: IncentiveCategory) => WhyAmount>> = {
  dailyWd: (days, category) => ({
    rule: `${fmtMoneyShort(DAILY_WD_AMOUNT)} for every Mon–Fri on which the CCE assigned at least one ${CATEGORY_WORD[category]} job — a submitted report is not required.`,
    rows: assignedRows(days, category, WEEKDAYS, DAILY_WD_AMOUNT),
  }),
  saturday: (days, category) => ({
    rule: `${fmtMoneyShort(SATURDAY_AMOUNT)} for every Saturday on which the CCE assigned at least one ${CATEGORY_WORD[category]} job.`,
    rows: assignedRows(days, category, SATURDAY, SATURDAY_AMOUNT),
  }),
  breakdown: (days) => ({
    rule: 'Breakdown Roster duty allowance (Recovery only): the rate card by slot and day type for every day this SRT was rostered, plus any roster adjustments for the month.',
    rows: rosterRows(days),
  }),
  otTrip: (days, category) => ({
    rule: `Sum of the major-job claim tiers keyed on the month's ${CATEGORY_WORD[category]} reports.`,
    rows: submittedRows(days, category),
  }),
  detailing: (days) => ({
    rule: `${fmtMoneyShort(DETAIL_RATE)} × No. of Detailing keyed on the month's detailing reports.`,
    rows: detailRows(days),
  }),
  kpi: (days, category) => {
    const total = days.reduce((s, d) => s + submittedForCategory(d, category), 0);
    return {
      rule: `${fmtMoneyShort(KPI_AMOUNT)} once the ${CATEGORY_WORD[category]} table reaches ${KPI_JOB_TARGET} jobs in the month (${total} so far).`,
      rows: [],
    };
  },
};

/** Rule sentence + evidence days behind an AUTO amount; null for non-auto types. */
export function whyAmount(type: string, category: IncentiveCategory, days: readonly TimesheetDay[]): WhyAmount | null {
  const key = autoKeyFor(type);
  return key ? WHY_BUILDERS[key](days, category) : null;
}

/* ── Day rows ──────────────────────────────────────────────────────── */

/** Red chip on the day row: line deductions plus the legacy whole-day one. */
export function dayDeductionTotal(d: TimesheetDay): number {
  return round2((d.lineDeductions ?? 0) + (d.incentiveDeduction ?? 0));
}

/* ── Receipt lines ─────────────────────────────────────────────────── */

const LINE_LABEL: Readonly<Record<Exclude<LedgerLine['kind'], 'JOB'>, string>> = {
  DAILY_WD: `${fmtMoneyShort(DAILY_WD_AMOUNT)} Daily WD incentive`,
  SATURDAY: `${fmtMoneyShort(SATURDAY_AMOUNT)} Saturday incentive`,
  ROSTER_DUTY: 'Breakdown roster duty',
};

/** Human label for a receipt line (job ref for JOB lines). */
export function lineLabel(line: LedgerLine): string {
  if (line.kind === 'JOB') return line.jobRef ?? 'Job report';
  if (line.kind === 'ROSTER_DUTY') return `${LINE_LABEL.ROSTER_DUTY} · ${SLOT_SHORT[line.slot]}`;
  return LINE_LABEL[line.kind];
}

/** targetRef the deduction API expects for a line. */
export function deductionTargetRef(line: LedgerLine): string | null {
  if (line.kind === 'JOB') return line.id;
  if (line.kind === 'ROSTER_DUTY') return null;
  return line.category;
}

/** What is still deductible on a line after its existing deductions. */
export function lineRemaining(line: LedgerLine): number {
  const taken = line.deductions.reduce((s, d) => s + d.amount, 0);
  return round2(Math.max(line.amount - taken, 0));
}

/** Validate the Deduct dialog's inputs; returns an error message or null. */
export function validateDeduction(amountText: string, remarks: string, remaining: number): string | null {
  const amount = Number(amountText);
  if (amountText.trim() === '' || !Number.isFinite(amount) || amount <= 0) return 'Enter an amount above 0.00';
  if (round2(amount) > remaining) return `Only ${fmtMoney(remaining)} is left on this line`;
  if (remarks.trim().length < 3) return 'Give a reason (at least 3 characters)';
  return null;
}

/* ── Earnings Pulse ────────────────────────────────────────────────── */

export interface SparkBar {
  date: string;
  net: number;
  slot: RosterSlot | null;
  /** 0–100, relative to the month's best day. */
  heightPct: number;
  isToday: boolean;
  isFuture: boolean;
}

export function sparklineBars(daily: EarningsPulse['daily'], today: string): SparkBar[] {
  const max = daily.reduce((m, d) => Math.max(m, d.net), 0);
  return daily.map((d) => ({
    date: d.date,
    net: d.net,
    slot: d.slot,
    heightPct: max > 0 ? Math.round((Math.max(d.net, 0) / max) * 100) : 0,
    isToday: d.date === today,
    isFuture: d.date > today,
  }));
}

export interface PulseDelta {
  amount: number;
  /** Percent change vs previous month; null when there was no previous base. */
  pct: number | null;
  direction: 'up' | 'down' | 'flat';
}

/** Month-to-date vs the previous month's net; null when no comparison exists. */
export function pulseDelta(monthToDate: number, previousMonth: number | null): PulseDelta | null {
  if (previousMonth == null) return null;
  const amount = round2(monthToDate - previousMonth);
  const pct = previousMonth > 0 ? Math.round((amount / previousMonth) * 100) : null;
  const direction = amount > 0 ? 'up' : amount < 0 ? 'down' : 'flat';
  return { amount, pct, direction };
}

/** "SGD 24.00" / "-SGD 5.00" — a money figure for a KPI tile. */
export function fmtDollars(n: number, negative = false): string {
  return fmtMoney(negative ? -Math.abs(n) : n);
}

/** True when `month` (YYYY-MM) ended before `today` (YYYY-MM-DD). */
export function isPastMonth(month: string, today: string): boolean {
  return month < today.slice(0, 7);
}

/** Earnings heading period: a finished month is the "Full month", the current one is "to date". */
export function pulsePeriodLabel(month: string, today: string): string {
  return isPastMonth(month, today) ? 'Full month' : 'to date';
}

/** The Earnings Pulse KPI tiles: net to date, its four sources, and (while the month runs) the month-end projection. */
export function pulseStats(pulse: EarningsPulse, complete = false): StatStripItem[] {
  const items: StatStripItem[] = [
    { key: 'net', label: complete ? 'Net incentives for the month' : 'Net incentives earned', value: fmtDollars(pulse.monthToDate) },
    { key: 'jobs', label: 'Job incentives', value: fmtDollars(pulse.detailing) },
    { key: 'duty', label: 'Recovery duty', value: fmtDollars(pulse.recoveryDuty) },
    { key: 'trips', label: 'OT trips', value: fmtDollars(pulse.otTrips) },
    { key: 'deductions', label: 'Deductions', value: fmtDollars(pulse.deductions, true) },
  ];
  if (complete) return items;
  return [...items, { key: 'projected', label: 'Projected month end', value: fmtDollars(pulse.projectedMonthEnd), sub: `By ${fmtDate(lastDayOfMonth(pulse.month))}` }];
}

/** Which amount a row shows: the keyed value wins, otherwise the AUTO net. */
export function effectiveCcr(r: IncentiveRow, amounts: AutoAmountsView): number | null {
  return r.amountCcr ?? autoCell(r.incentiveType, amounts)?.net ?? null;
}

/** Receipt body item: a job-group header before the first visit of a multi-visit job, or a line. */
export type ReceiptItem =
  | { kind: 'group'; ref: string; visits: number }
  | { kind: 'line'; line: LedgerLine };

/** Lines in receipt order, with one "<ref> · n visits" header before the first line of every job that has 2+ visit lines. */
export function groupedLines(lines: readonly LedgerLine[]): ReceiptItem[] {
  const visitsByRef = new Map<string, number>();
  for (const line of lines) {
    if (line.kind === 'JOB' && line.jobRef) visitsByRef.set(line.jobRef, (visitsByRef.get(line.jobRef) ?? 0) + 1);
  }
  const headed = new Set<string>();
  return lines.flatMap<ReceiptItem>((line) => {
    const ref = line.kind === 'JOB' ? line.jobRef : null;
    const visits = ref ? visitsByRef.get(ref) ?? 0 : 0;
    if (!ref || visits < 2 || headed.has(ref)) return [{ kind: 'line', line }];
    headed.add(ref);
    return [{ kind: 'group', ref, visits }, { kind: 'line', line }];
  });
}

/** A failed visit's line counts as reviewed once the CCE tapped OK or deducted from it. */
export function isFailureReviewed(line: Extract<LedgerLine, { kind: 'JOB' }>): boolean {
  return Boolean(line.failure?.reviewedAt) || line.deductions.length > 0;
}
