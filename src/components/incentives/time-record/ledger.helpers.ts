import { DAY_TYPE_LABEL, SLOT_LABEL, SLOT_SHORT, type RosterSlot } from '@/lib/breakdownRoster/types';
import { DAILY_WD_AMOUNT, SATURDAY_AMOUNT } from '@/lib/earningsLedger/rules';
import { OUTSOURCE_TIERS, REPLACEMENT_TIERS, TIER_EFFECTIVE_FROM, describeTiers, type TierBand } from '@/lib/earningsLedger/tiers';
import { DETAIL_RATE, KPI_AMOUNT, KPI_JOB_TARGET } from '@/server/timesheet/autoIncentives';
import type { AutoAmounts, AutoAmountsView, EarningsPulse, IncentiveCategory, IncentiveRow, LedgerLine, LedgerTargetKind, TimesheetDay } from './types';

/* ------------------------------------------------------------------ *
 * Pure derivations for the Earnings Ledger UI (Employee Monthly Time
 * Record). Everything here is render-free so the React functions stay flat.
 * ------------------------------------------------------------------ */

const round2 = (n: number): number => Math.round(n * 100) / 100;
export const fmtMoney = (n: number): string => n.toFixed(2);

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

/** "Jan 2026" from "2026-01". */
function fmtMonthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTH_SHORT[m - 1] ?? ''} ${y}`.trim();
}

/* ── AUTO amounts ──────────────────────────────────────────────────── */

/** Which auto-fed bucket an incentive-type label maps to. */
export type AutoKey = 'breakdown' | 'otTrip' | 'detailing' | 'dailyWd' | 'saturday' | 'kpi' | 'outsource' | 'replacement';

/** Order matters: 'breakdown' is tested first so "Breakdown incentives" can
 *  never fall into another bucket even if a catalogue label mentions details. */
const AUTO_KEY_MATCHERS: ReadonlyArray<readonly [string, AutoKey]> = [
  ['breakdown incentive', 'breakdown'], // only the roster-duty row, not "Breakdown Job (Office Hour)" etc.
  ['ot trip', 'otTrip'],
  ['detailing', 'detailing'],
  ['daily wd', 'dailyWd'],
  ['saturday', 'saturday'],
  ['kpi', 'kpi'],
  ['outsource job', 'outsource'],
  ['replacement issued', 'replacement'],
];

const AUTO_FIELD: Readonly<Record<AutoKey, keyof AutoAmounts>> = {
  breakdown: 'breakdownRosterAmount',
  otTrip: 'otTripAmount',
  detailing: 'detailingAmount',
  dailyWd: 'dailyWdAmount',
  saturday: 'saturdayAmount',
  kpi: 'kpiAmount',
  outsource: 'outsourceTierAmount',
  replacement: 'replacementTierAmount',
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

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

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
    return n === 0 ? [] : [{ date: d.date, label: `${plural(n, 'detail')} × $${DETAIL_RATE}`, amount: n * DETAIL_RATE }];
  });
}

/** Note: unlike the other evidence rows, the tier count is not the same
 *  set as `d.jobRefs` (all breakdown reports that day), so no ref suffix
 *  is appended here — it would misattribute refs to the towing-vendor /
 *  replacement subset. */
function countRows(
  days: readonly TimesheetDay[],
  pick: (d: TimesheetDay) => number,
  noun: string,
): EvidenceRow[] {
  return days.flatMap((d) => {
    const n = pick(d);
    return n === 0 ? [] : [{ date: d.date, label: plural(n, noun), amount: null }];
  });
}

const outsourceOf = (d: TimesheetDay): number => d.outsourceJobs;
const replacementOf = (d: TimesheetDay): number => d.replacementJobs;

/** Shared shape for the two flat Recovery tier incentives: a rule sentence
 *  keyed on the month's running count, and the days behind it. Pays nothing
 *  (and shows no evidence) on the Detailing table. */
function tierWhy(
  pick: (d: TimesheetDay) => number,
  noun: string,
  source: string,
  tiers: readonly TierBand[],
): (days: readonly TimesheetDay[], category: IncentiveCategory) => WhyAmount {
  return (days, category) => {
    if (category !== 'RECOVERY') {
      return { rule: 'Recovery only — this row pays nothing on the Detailing table.', rows: [] };
    }
    const total = days.reduce((s, d) => s + pick(d), 0);
    return {
      rule: `Flat monthly amount keyed on the month's ${source} (${plural(total, noun)} so far): ${describeTiers(tiers)}. Recovery only, from ${fmtMonthLabel(TIER_EFFECTIVE_FROM)}.`,
      rows: countRows(days, pick, noun),
    };
  };
}

const WEEKDAYS = [1, 2, 3, 4, 5] as const;
const SATURDAY = [6] as const;

const WHY_BUILDERS: Readonly<Record<AutoKey, (days: readonly TimesheetDay[], category: IncentiveCategory) => WhyAmount>> = {
  dailyWd: (days, category) => ({
    rule: `$${DAILY_WD_AMOUNT} for every Mon–Fri on which the CCE assigned at least one ${CATEGORY_WORD[category]} job — a submitted report is not required.`,
    rows: assignedRows(days, category, WEEKDAYS, DAILY_WD_AMOUNT),
  }),
  saturday: (days, category) => ({
    rule: `$${SATURDAY_AMOUNT} for every Saturday on which the CCE assigned at least one ${CATEGORY_WORD[category]} job.`,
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
    rule: `$${DETAIL_RATE} × No. of Detailing keyed on the month's detailing reports.`,
    rows: detailRows(days),
  }),
  kpi: (days, category) => {
    const total = days.reduce((s, d) => s + submittedForCategory(d, category), 0);
    return {
      rule: `$${KPI_AMOUNT} once the ${CATEGORY_WORD[category]} table reaches ${KPI_JOB_TARGET} jobs in the month (${total} so far).`,
      rows: [],
    };
  },
  outsource: tierWhy(outsourceOf, 'outsource job', 'breakdown reports with a towing vendor', OUTSOURCE_TIERS),
  replacement: tierWhy(replacementOf, 'replacement', 'breakdown reports with a replacement vehicle issued', REPLACEMENT_TIERS),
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
  DAILY_WD: `$${DAILY_WD_AMOUNT} Daily WD incentive`,
  SATURDAY: `$${SATURDAY_AMOUNT} Saturday incentive`,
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

/** Which amount a row shows: the keyed value wins, otherwise the AUTO net. */
export function effectiveCcr(r: IncentiveRow, amounts: AutoAmountsView): number | null {
  return r.amountCcr ?? autoCell(r.incentiveType, amounts)?.net ?? null;
}
