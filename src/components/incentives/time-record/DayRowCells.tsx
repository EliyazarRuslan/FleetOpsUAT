'use client';

import { CELL } from './dayRow.helpers';
import { dayDeductionTotal, fmtMoney } from './ledger.helpers';
import RosterSlotChip from './RosterSlotChip';
import { DOW_LABELS, type TimesheetDay } from './types';

/* ------------------------------------------------------------------ *
 * Cell groups for one day row of the Employee Monthly Time Record.
 * Pure presentational — all derivations come from `dayRowFlags()` in dayRow.helpers.
 * ------------------------------------------------------------------ */

const OT_HIGHLIGHT = 'font-semibold text-[var(--color-primary-dark,#b47500)]';

export function DayDateCells({
  d,
  isSunday,
  dateLabel,
}: {
  d: TimesheetDay;
  isSunday: boolean;
  dateLabel: string;
}) {
  return (
    <>
      <td className={`${CELL} w-16 whitespace-nowrap pl-3 text-left font-semibold text-ink`}>{dateLabel}</td>
      <td className={`${CELL} w-14 text-left text-xs font-semibold whitespace-nowrap ${isSunday ? 'text-neutral-500' : 'text-neutral-500'}`}>
        {DOW_LABELS[d.weekday]}
        {d.publicHoliday && (
          <span className="ml-1 rounded bg-[var(--color-warning)]/15 px-1 py-px text-xs font-bold text-[var(--status-warning-fg)]">PH</span>
        )}
        {d.rosterSlot != null && (
          <span className="ml-1.5 inline-flex align-middle">
            <RosterSlotChip slot={d.rosterSlot} dayType={d.rosterDayType} amount={d.rosterDutyAmount} />
          </span>
        )}
      </td>
    </>
  );
}

const XL_COL = 'hidden xl:table-cell';
/** The stacked out-time copy, shown only below xl where the out columns hide. */
const STACKED_OUT = 'block xl:hidden';

export function DayTimeCells({ d, worked, hasOt }: { d: TimesheetDay; worked: boolean; hasOt: boolean }) {
  const otCap = d.otCapped && <span className="ml-0.5 text-xs text-[var(--status-warning-fg)]" title="Past midnight — capped">†</span>;
  return (
    <>
      <td className={CELL}>
        {worked ? d.timeIn : ''}
        {worked && d.timeOut && <span className={STACKED_OUT}>{d.timeOut}</span>}
      </td>
      <td className={`${CELL} ${XL_COL}`}>{worked ? d.timeOut : ''}</td>
      <td className={`${CELL} ${hasOt ? OT_HIGHLIGHT : ''}`}>
        {d.otTimeIn}
        {d.otTimeOut && <span className={STACKED_OUT}>{d.otTimeOut}{otCap}</span>}
      </td>
      <td className={`${CELL} ${XL_COL} ${hasOt ? OT_HIGHLIGHT : ''}`}>
        {d.otTimeOut}
        {otCap}
      </td>
    </>
  );
}

export function DayOtReasonCell({ d }: { d: TimesheetDay }) {
  return (
    <td className={`${CELL} text-left`}>
      {d.otReasons.length > 0 && <span className="mr-1.5 text-neutral-700">{d.otReasons.join('; ')}</span>}
      {d.jobRefs.map((ref) => (
        <span key={ref} className="mr-1 rounded bg-neutral-100 px-1.5 py-px tabular-nums text-xs text-neutral-500">
          {ref}
        </span>
      ))}
    </td>
  );
}

export function DayRemarksCell({ d, remarks }: { d: TimesheetDay; remarks: string }) {
  const deducted = dayDeductionTotal(d);
  return (
    <td className={`${CELL} text-left text-xs font-semibold text-neutral-600`}>
      {remarks}
      {deducted > 0 && (
        <span
          className="ml-1 rounded bg-[var(--status-danger-bg)] px-1 py-px text-xs font-bold text-[var(--status-danger-fg)] tabular-nums"
          title={d.deductionRemarks ?? 'Deductions this day — open the day for the receipt'}
        >
          −${fmtMoney(deducted)}
        </span>
      )}
    </td>
  );
}
