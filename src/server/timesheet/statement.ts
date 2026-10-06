/**
 * "Statement <MMM YYYY>" sheet rows for the Excel time record — every ledger
 * line and every deduction of the month, itemised, plus a totals row. Pure:
 * the export feeds it the month's days (for weekday / PH labels) and the day
 * receipts already loaded for the days with activity.
 *
 * Column semantics (all money DECIMAL(12,2) SGD):
 *   Line row       — Gross = line amount, Net = amount − Σ its deductions.
 *   Deduction row  — Deduction = amount, Reason = remarks · by · date; no Net,
 *                    because the parent line's Net already absorbs it.
 *   Legacy DAY row — Deduction = amount, Net = −amount (no line absorbs it;
 *                    it counts against DETAILING like the auto amounts do).
 *   TOTAL row      — column sums, so Σ Net = Σ Gross − Σ Deduction holds on
 *                    the sheet itself (the per-day ≥ 0 clamp of the receipt
 *                    totals is deliberately not applied to an itemised list).
 *   Visit / Amended / Change reason / Detail reason / Remarks — job-line
 *                    evidence only: visit number on multi-visit jobs, every
 *                    amendment hop as "old → new" with its reason, why No. of
 *                    Detail is above 1, and the CCR's remarks.
 */
import type { DayReceipt, IncentiveCategory, LedgerDeduction, LedgerLine } from '@/lib/earningsLedger/types';
import { DAY_TYPE_LABEL, SLOT_LABEL } from '@/lib/breakdownRoster/types';
import type { TimesheetDay } from './timesheet';

/** The only day facts the statement needs (weekday / PH labelling). */
export type StatementDay = Pick<TimesheetDay, 'date' | 'weekday' | 'publicHoliday'>;

export const STATEMENT_COLUMNS = [
  'Date', 'Line', 'Category', 'Job / Slot', 'Visit', 'Evidence', 'Gross $', 'Deduction $', 'Reason', 'Net $',
  'Amended', 'Change reason', 'Detail reason', 'Remarks',
] as const;

export interface StatementRow {
  date: string;
  line: string;
  category: IncentiveCategory | '';
  ref: string;
  /** "02" on a multi-visit job line, else ''. */
  visit: string;
  evidence: string;
  gross: number | null;
  deduction: number | null;
  reason: string;
  net: number | null;
  /** "1 → 2; 2 → 3" — every amendment hop of the line, else ''. */
  amended: string;
  /** The amendment reasons, in the same order as `amended`. */
  changeReason: string;
  detailReason: string;
  remarks: string;
}

/** The four amendment-evidence columns, blank on every non-job row. */
const NO_AMENDMENT = { visit: '', amended: '', changeReason: '', detailReason: '', remarks: '' } as const;

type JobLine = Extract<LedgerLine, { kind: 'JOB' }>;

function jobAmendmentColumns(line: JobLine): Pick<StatementRow, keyof typeof NO_AMENDMENT> {
  const amendments = line.amendments ?? [];
  return {
    visit: line.visitSeq ? String(line.visitSeq).padStart(2, '0') : '',
    amended: amendments.map((a) => `${a.fromDetails} → ${a.toDetails}`).join('; '),
    changeReason: amendments.map((a) => a.reason).join('; '),
    detailReason: line.detailReason ?? '',
    remarks: line.remarks ?? '',
  };
}

const LINE_LABEL: Record<LedgerLine['kind'], string> = {
  JOB: 'Job report',
  DAILY_WD: '$10 Daily WD',
  SATURDAY: '$20 Saturday',
  ROSTER_DUTY: 'Roster duty',
};

const WEEKDAY_SHORT = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const round2 = (n: number) => Math.round(n * 100) / 100;

/** "Tue 01 Sep" (+ " · PH" when the day is a public holiday). */
export function statementDateLabel(date: string, day: StatementDay | undefined): string {
  const [, m, d] = date.split('-').map(Number);
  const weekday = day ? WEEKDAY_SHORT[day.weekday] ?? '' : '';
  const base = `${weekday ? `${weekday} ` : ''}${String(d).padStart(2, '0')} ${MONTH_SHORT[m - 1] ?? ''}`;
  return day?.publicHoliday ? `${base} · PH` : base;
}

function lineRef(line: LedgerLine): string {
  switch (line.kind) {
    case 'JOB':
      return [line.jobRef, line.vehicleNumber].filter(Boolean).join(' · ');
    case 'ROSTER_DUTY':
      return `${SLOT_LABEL[line.slot]} (${DAY_TYPE_LABEL[line.dayType]})`;
    default:
      return line.evidence.jobRefs.join(', ');
  }
}

function jobEvidence(line: Extract<LedgerLine, { kind: 'JOB' }>): string {
  const parts: string[] = [];
  if (line.startTime) parts.push(`start ${line.startTime}`);
  if (line.majorClaimAmount > 0) parts.push(`major $${line.majorClaimAmount.toFixed(2)}`);
  if (line.numDetails > 0) parts.push(`${line.numDetails} detail${line.numDetails === 1 ? '' : 's'}`);
  if (line.otStart && line.otEnd) parts.push(`OT ${line.otStart}–${line.otEnd}`);
  return parts.join(' · ');
}

function lineEvidence(line: LedgerLine): string {
  return line.kind === 'JOB' ? jobEvidence(line) : line.evidence.note;
}

function deductionReason(d: LedgerDeduction): string {
  return [d.remarks, d.byName ? `by ${d.byName}` : null, d.at ? d.at.slice(0, 10) : null]
    .filter(Boolean)
    .join(' · ');
}

function lineRows(date: string, line: LedgerLine): StatementRow[] {
  const deducted = round2(line.deductions.reduce((s, d) => s + d.amount, 0));
  const head: StatementRow = {
    date,
    line: LINE_LABEL[line.kind],
    category: line.category,
    ref: lineRef(line),
    evidence: lineEvidence(line),
    gross: line.amount,
    deduction: null,
    reason: '',
    net: round2(line.amount - deducted),
    ...(line.kind === 'JOB' ? jobAmendmentColumns(line) : NO_AMENDMENT),
  };
  const rows = line.deductions.map<StatementRow>((d) => ({
    date,
    line: 'Deduction',
    category: line.category,
    ref: head.ref,
    evidence: `on ${LINE_LABEL[line.kind]}`,
    gross: null,
    deduction: d.amount,
    reason: deductionReason(d),
    net: null,
    ...NO_AMENDMENT,
  }));
  return [head, ...rows];
}

function legacyDayRow(date: string, d: LedgerDeduction): StatementRow {
  return {
    date,
    line: 'Whole-day deduction (legacy)',
    category: 'DETAILING',
    ref: '',
    evidence: 'not attached to a line',
    gross: null,
    deduction: d.amount,
    reason: deductionReason(d),
    net: -d.amount,
    ...NO_AMENDMENT,
  };
}

function totalsRow(rows: readonly StatementRow[]): StatementRow {
  const sum = (pick: (r: StatementRow) => number | null) =>
    round2(rows.reduce((s, r) => s + (pick(r) ?? 0), 0));
  return {
    date: 'TOTAL',
    line: '',
    category: '',
    ref: '',
    evidence: `${rows.length} row${rows.length === 1 ? '' : 's'}`,
    gross: sum((r) => r.gross),
    deduction: sum((r) => r.deduction),
    reason: '',
    net: sum((r) => r.net),
    ...NO_AMENDMENT,
  };
}

/**
 * Rows for the Statement sheet, in date order, ending with a TOTAL row. Days
 * without a receipt (no activity) produce no rows.
 */
export function statementRows(days: readonly StatementDay[], receipts: readonly DayReceipt[]): StatementRow[] {
  const dayByDate = new Map(days.map((d) => [d.date, d]));
  const ordered = [...receipts].sort((a, b) => a.date.localeCompare(b.date));

  const rows = ordered.flatMap((receipt) => {
    const label = statementDateLabel(receipt.date, dayByDate.get(receipt.date));
    const lines = receipt.lines.flatMap((line) => lineRows(label, line));
    return receipt.dayDeduction ? [...lines, legacyDayRow(label, receipt.dayDeduction)] : lines;
  });

  return [...rows, totalsRow(rows)];
}
