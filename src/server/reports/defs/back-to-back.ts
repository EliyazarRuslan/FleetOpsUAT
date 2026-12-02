// Direct Manager — Back-To-Back: the customer's car R went back while the
// replacement A stayed out and the customer's other car B was collected
// instead. Read from the fc_back_to_back ledger; with the table not yet
// migrated the report returns empty sheets with a note (never throws).
import { getReadPool } from '@/lib/db';
import { BACK_TO_BACK_LIST_MAX_LIMIT, listBackToBack } from '@/server/backToBack/ledger';
import { hasBackToBackTable } from '@/server/backToBack/schema';
import { backToBackReasonLine, BACK_TO_BACK_REASON_LABELS } from '@/lib/backToBack/reasons';
import { BACK_TO_BACK_STATUS_LABELS } from '@/lib/backToBack/office';
import type { BackToBackClosedHow, BackToBackRecord } from '@/lib/backToBack/types';
import type { ReportDef, ReportResult, ReportSheet } from '../types';
import { fmtDate } from '../range';
import { byCountDesc, countBy, groupBy } from '../aggregate';
import { cols } from '../sheets';
import { TOP_N } from '../viz';

const NOT_SET_UP_NOTE = 'Back-To-Back is not set up on this database yet, so there is nothing to report.';
const BASIS_NOTE =
  'Rows are Back-To-Backs created in the range (Singapore dates). Days pending run from when the Back-To-Back was made (for a chain, from the first one in the chain) to when it was closed or undone, or to now while it is still open.';

const MS_PER_DAY = 86_400_000;

const CLOSED_HOW_LABELS: Record<BackToBackClosedHow, string> = {
  SWAP: 'Replacement collected on the second car’s return',
  SEPARATE: 'Replacement collected separately',
  CHAINED: 'Became the next Back-To-Back',
};

const LIST_COLUMNS = cols(
  ['date', 'Date'],
  ['company', 'Company'],
  ['customerVehicle', 'Customer Car (R)'],
  ['plannedVehicle', 'Replacement (A)'],
  ['actualVehicle', 'Collected Instead (B)'],
  ['reason', 'Reason'],
  ['ccr', 'CCR'],
  ['status', 'Status'],
  ['closedHow', 'Closed How'],
  ['daysPending', 'Days Pending'],
);

const emptySheets = (note: string): ReportResult => ({
  sheets: [
    { name: 'Back-To-Back', note, columns: LIST_COLUMNS, rows: [] },
    { name: 'By Customer', note, columns: cols(['company', 'Company'], ['count', 'Back-To-Backs'], ['open', 'Open'], ['avgDays', 'Avg Days Pending'], ['maxDays', 'Max Days Pending']), rows: [] },
    { name: 'By Reason', note, columns: cols(['reason', 'Reason'], ['count', 'Back-To-Backs']), rows: [] },
    { name: 'Replacements Pending', note, columns: cols(['date', 'Date'], ['company', 'Company'], ['plannedVehicle', 'Replacement (A)'], ['customerVehicle', 'Customer Car (R)'], ['actualVehicle', 'Collected Instead (B)'], ['daysPending', 'Days Pending']), rows: [] },
  ],
});

/** Whole days between two ISO instants (never negative). */
function daysBetween(fromIso: string | null, toMs: number): number {
  const from = fromIso ? Date.parse(fromIso) : NaN;
  if (Number.isNaN(from)) return 0;
  return Math.max(0, Math.floor((toMs - from) / MS_PER_DAY));
}

/** Days a row has been waiting: chain root's start, to close/undo, else now. */
export function daysPending(
  row: BackToBackRecord,
  rootCreatedAt: string | null,
  nowMs: number,
): number {
  const end = row.status === 'CLOSED' ? row.closedAt : row.status === 'UNDONE' ? row.undoneAt : null;
  const endMs = end ? Date.parse(end) : nowMs;
  return daysBetween(rootCreatedAt ?? row.createdAt, Number.isNaN(endMs) ? nowMs : endMs);
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Pure: ledger rows (+ chain-root start times by id) → the four sheets. */
export function buildBackToBackSheets(
  rows: readonly BackToBackRecord[],
  rootStarts: ReadonlyMap<number, string | null>,
  nowMs: number,
): ReportSheet[] {
  const enriched = rows.map((row) => {
    const root = row.chainRootId != null ? rootStarts.get(row.chainRootId) ?? null : null;
    const start = Date.parse(root ?? row.createdAt ?? '');
    return { row, days: daysPending(row, root, nowMs), start: Number.isNaN(start) ? Infinity : start };
  });

  const list: Record<string, unknown>[] = enriched.map(({ row, days }) => ({
    date: fmtDate(row.createdAt),
    company: row.company || '(no company)',
    customerVehicle: row.customerVehicle,
    plannedVehicle: row.plannedVehicle,
    actualVehicle: row.actualVehicle,
    reason: backToBackReasonLine(row.reason, row.reasonText),
    ccr: row.createdByName,
    status: BACK_TO_BACK_STATUS_LABELS[row.status] ?? row.status,
    closedHow: row.closedHow ? CLOSED_HOW_LABELS[row.closedHow] : '',
    daysPending: days,
  }));

  const byCompany = groupBy(enriched, ({ row }) => row.company || '(no company)');
  const customers = [...byCompany.entries()]
    .map(([company, items]) => {
      const days = items.map((i) => i.days);
      return {
        company,
        count: items.length,
        open: items.filter((i) => i.row.status === 'OPEN').length,
        avgDays: round1(days.reduce((a, b) => a + b, 0) / items.length),
        maxDays: Math.max(...days),
      };
    })
    .sort((a, b) => b.count - a.count || a.company.localeCompare(b.company));

  const reasons = byCountDesc(countBy(rows, (r) => BACK_TO_BACK_REASON_LABELS[r.reason] ?? r.reason)).map(
    ([reason, count]) => ({ reason, count }),
  );

  const pending = enriched
    .filter(({ row }) => row.status === 'OPEN')
    .sort((a, b) => a.start - b.start || a.row.id - b.row.id)
    .map(({ row, days }) => ({
      date: fmtDate(row.createdAt),
      company: row.company || '(no company)',
      plannedVehicle: row.plannedVehicle,
      customerVehicle: row.customerVehicle,
      actualVehicle: row.actualVehicle,
      daysPending: days,
    }));

  const empty = emptySheets('').sheets;
  return [
    { ...empty[0], note: BASIS_NOTE, rows: list },
    { ...empty[1], rows: customers },
    { ...empty[2], rows: reasons },
    { ...empty[3], note: 'Open Back-To-Backs only: replacements still with the customer, oldest first.', rows: pending },
  ].map((s) => (s.note === '' ? { ...s, note: undefined } : s));
}

async function build(range: { from: string; to: string }): Promise<ReportResult> {
  const pool = await getReadPool();
  if (!(await hasBackToBackTable(pool))) return emptySheets(NOT_SET_UP_NOTE);
  const rows = await listBackToBack({ from: range.from, to: range.to, limit: BACK_TO_BACK_LIST_MAX_LIMIT });
  const rootIds = [...new Set(rows.flatMap((r) => (r.chainRootId != null ? [r.chainRootId] : [])))];
  const rootRows = rootIds.length > 0 ? await listBackToBack({ ids: rootIds, limit: BACK_TO_BACK_LIST_MAX_LIMIT }) : [];
  const rootStarts = new Map(rootRows.map((r) => [r.id, r.createdAt] as const));
  const sheets = buildBackToBackSheets(rows, rootStarts, Date.now());
  if (rows.length >= BACK_TO_BACK_LIST_MAX_LIMIT) {
    sheets[0] = {
      ...sheets[0],
      note: `${BASIS_NOTE} Showing the first ${BACK_TO_BACK_LIST_MAX_LIMIT} \u2014 narrow the date range.`,
    };
  }
  return { sheets };
}

export const BACK_TO_BACK_REPORTS: ReportDef[] = [
  {
    key: 'back-to-back',
    group: 'manager',
    label: 'Back-To-Back',
    description: 'Customer cars handed back while the replacement stayed out, by customer and reason, with replacements still pending.',
    viz: {
      kpis: [
        { label: 'Back-To-Backs', sheet: 'Back-To-Back', agg: 'count', format: 'int' },
        { label: 'Replacements Pending', sheet: 'Replacements Pending', agg: 'count', format: 'int' },
        { label: 'Longest Pending (Days)', sheet: 'Replacements Pending', agg: 'first', column: 'daysPending', format: 'int' },
      ],
      charts: [
        { type: 'donut', title: 'By Reason', sheet: 'By Reason', x: 'reason', y: 'count', format: 'int', limit: 6 },
        { type: 'hbar', title: `Back-To-Backs by Customer (top ${TOP_N})`, sheet: 'By Customer', x: 'company', y: 'count', format: 'int', limit: TOP_N },
        { type: 'bar', title: 'Open vs Total by Customer', sheet: 'By Customer', x: 'company', y: ['open', 'count'], format: 'int', limit: TOP_N },
      ],
      tableSheet: 'Back-To-Back',
    },
    build,
  },
];
