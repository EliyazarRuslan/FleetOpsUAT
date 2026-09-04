import { dayOfWeek } from '@/lib/breakdownRoster/rotation';
import {
  DAY_TYPES,
  DAY_TYPE_LABEL,
  ROSTER_SLOTS,
  SLOT_LABEL,
  type PayoutReport,
  type RosterCrewMember,
  type RosterDay,
  type RosterSlot,
} from '@/lib/breakdownRoster/types';

/**
 * Pure row builders for the Breakdown Roster payout export
 * (`/api/export/breakdown-roster-payout?month=yyyy-mm`). Each function returns
 * plain row objects for `XLSX.utils.json_to_sheet`; the first row's keys fix the
 * column order. Money is SGD DECIMAL(12,2) carried as numbers so Excel can sum.
 */

export type SheetRow = Record<string, string | number>;

const SLOT_ORDINAL: Readonly<Record<RosterSlot, string>> = { 1: '1st', 2: '2nd', 3: '3rd' };
const WEEKDAY_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const PERSON = 'Person';
const DUTY = 'Duty $';
const ADJ = 'Adjustments $';
const TOTAL = 'Total $';

/** "Mon–Fri 1st", "Sat 2nd", "Sun / PH 3rd" … in day-type-major order. */
export function payoutAmountColumns(): string[] {
  return DAY_TYPES.flatMap((dt) => ROSTER_SLOTS.map((slot) => `${DAY_TYPE_LABEL[dt]} ${SLOT_ORDINAL[slot]}`));
}

const daysColumn = (dt: (typeof DAY_TYPES)[number]) => `Days ${DAY_TYPE_LABEL[dt]}`;

/**
 * One row per person (report order), then a "Total" footer. When the month has
 * dates with no roster row at all, a final note row lists them so the payroll
 * reader sees the gap the UI banner shows.
 */
export function payoutSheetRows(report: PayoutReport): SheetRow[] {
  const amountCols = payoutAmountColumns();
  const rows: SheetRow[] = report.rows.map((r) => {
    const row: SheetRow = { [PERSON]: r.name };
    DAY_TYPES.forEach((dt, i) => {
      ROSTER_SLOTS.forEach((slot, j) => {
        row[amountCols[i * ROSTER_SLOTS.length + j]] = r.cells[slot][dt].amount;
      });
    });
    for (const dt of DAY_TYPES) row[daysColumn(dt)] = r.workingDays[dt];
    row[DUTY] = r.dutyAmount;
    row[ADJ] = r.adjustments;
    row[TOTAL] = r.total;
    return row;
  });

  const numericKeys = [...amountCols, ...DAY_TYPES.map(daysColumn), DUTY, ADJ, TOTAL];
  const footer: SheetRow = { [PERSON]: 'Total' };
  for (const key of numericKeys) {
    footer[key] = Math.round(rows.reduce((s, r) => s + Number(r[key] ?? 0), 0) * 100) / 100;
  }
  const out = [...rows, footer];

  if (report.missingDates.length > 0) {
    out.push({ [PERSON]: '' });
    out.push({ [PERSON]: `Unrostered dates (${report.missingDates.length}): ${report.missingDates.join(', ')}` });
  }
  return out;
}

/**
 * The workbook's daily grid: Day · Date · Main · Standby 2 · Standby 3 · Remarks.
 * User ids resolve to crew names (unknown ids fall back to the raw id). Pass the
 * month's holiday set to tag the weekday like the workbook did ("Thursday (PH)").
 */
export function rosterSheetRows(
  days: readonly RosterDay[],
  crew: readonly RosterCrewMember[],
  holidays: ReadonlySet<string> = new Set(),
): SheetRow[] {
  const nameOf = new Map(crew.map((c) => [c.userId, c.name]));
  const person = (id: string | null) => (id ? nameOf.get(id) ?? id : '');
  return [...days]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((d) => ({
      Day: `${WEEKDAY_NAME[dayOfWeek(d.date)]}${holidays.has(d.date) ? ' (PH)' : ''}`,
      Date: d.date,
      [SLOT_LABEL[1]]: person(d.main),
      [SLOT_LABEL[2]]: person(d.standby2),
      [SLOT_LABEL[3]]: person(d.standby3),
      Remarks: d.remarks ?? '',
    }));
}
