'use client';

import { useSyncExternalStore } from 'react';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import DayEditor from './DayEditor';
import { DayDateCells, DayOtReasonCell, DayRemarksCell, DayTimeCells } from './DayRowCells';
import { dayHasActivity, visibleDays } from './dayActivity';
import { CELL, dayRowFlags, dayRowId } from './dayRow.helpers';
import { getHideIdleServerSnapshot, getHideIdleSnapshot, setHideIdle, subscribeHideIdle } from './hideIdleDaysPref';
import { fmtDayShort } from './ledger.helpers';
import type { Timesheet, TimesheetDay } from './types';

const DAY_COLUMNS = 10;
const TH = 'whitespace-nowrap px-2 py-2 font-semibold';
const XL_COL = 'hidden xl:table-cell';

function useHideIdleDays(): boolean {
  return useSyncExternalStore(subscribeHideIdle, getHideIdleSnapshot, getHideIdleServerSnapshot);
}

/**
 * The day grid of the time record: one row per day, fed by the mobile
 * reports. Clicking a day opens its receipt/editor. Days with no activity are
 * hidden by default (per-viewer toggle); weekends and off days that are shown
 * stay muted.
 */
export default function DayGrid({
  ts,
  editingDate,
  canEdit,
  onEditingChange,
}: {
  ts: Timesheet;
  editingDate: string | null;
  canEdit: boolean;
  onEditingChange: (date: string | null) => void;
}) {
  const hideIdle = useHideIdleDays();
  const days = visibleDays(ts.days, hideIdle, editingDate);
  const hidden = ts.days.length - days.length;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-neutral-500">
          {hidden > 0 ? `${days.length} of ${ts.days.length} days shown` : `${ts.days.length} days`}
        </p>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-charcoal">
          <input
            type="checkbox"
            checked={hideIdle}
            onChange={(e) => setHideIdle(e.target.checked)}
            className="size-4 rounded border-neutral-300 accent-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
          />
          Hide days with no activity
        </label>
      </div>

      {days.length === 0 ? (
        <EmptyState
          compact
          title="No activity this month"
          description="No jobs, OT, roster duty or remarks recorded yet."
          action={<Button variant="link" size="sm" onClick={() => setHideIdle(false)}>Show all days</Button>}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm 2xl:min-w-[1020px]">
            <DayGridHead />
            <tbody>
              {days.map((d) => (
                <DayRow
                  key={d.date}
                  day={d}
                  editing={editingDate === d.date}
                  canEdit={canEdit}
                  email={ts.employee.email}
                  mobileUserId={ts.employee.mobileUserId}
                  onToggle={() => onEditingChange(editingDate === d.date ? null : d.date)}
                  onClose={() => onEditingChange(null)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DayGridHead() {
  return (
    <thead>
      <tr className="border-b border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] text-xs text-neutral-600">
        <th className={`${TH} rounded-tl-lg px-3 text-left`} colSpan={2}>Date</th>
        {/* Below xl each out-time stacks under its in-time (one column per pair), so the grid fits its card at 1024px. */}
        <th className={`${TH} 2xl:w-20`}>Time in<span className="xl:hidden"> / out</span></th>
        <th className={`${TH} ${XL_COL} 2xl:w-20`}>Time out</th>
        <th className={`${TH} 2xl:w-24`}>OT time in<span className="xl:hidden"> / out</span></th>
        <th className={`${TH} ${XL_COL} 2xl:w-24`}>OT time out</th>
        <th className={`${TH} text-left`}>OT reason / job no.</th>
        <th className={`${TH} 2xl:w-24`}>Detailing</th>
        <th className={`${TH} 2xl:w-24`}>Recovery</th>
        <th className={`${TH} rounded-tr-lg text-left`}>Remarks</th>
      </tr>
    </thead>
  );
}

function DayRow({
  day: d,
  editing,
  canEdit,
  email,
  mobileUserId,
  onToggle,
  onClose,
}: {
  day: TimesheetDay;
  editing: boolean;
  canEdit: boolean;
  email: string;
  mobileUserId: string;
  onToggle: () => void;
  onClose: () => void;
}) {
  const { isSunday, worked, hasOt, remarks, detailingCount, recoveryCount, rowBg } = dayRowFlags(d);
  const muted = dayHasActivity(d) ? '' : 'text-neutral-400';

  return (
    <>
      <tr
        id={dayRowId(d.date)}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggle();
          }
        }}
        tabIndex={0}
        aria-expanded={editing}
        className={['interactive cursor-pointer hover:bg-[var(--color-primary)]/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-charcoal', rowBg, muted].join(' ')}
        title={d.publicHoliday ?? undefined}
      >
        <DayDateCells d={d} isSunday={isSunday} dateLabel={fmtDayShort(d.date)} />
        <DayTimeCells d={d} worked={worked} hasOt={hasOt} />
        <DayOtReasonCell d={d} />
        <td className={`${CELL} font-semibold text-charcoal`}>{detailingCount > 0 ? detailingCount : ''}</td>
        <td className={`${CELL} font-semibold text-charcoal`}>{recoveryCount > 0 ? recoveryCount : ''}</td>
        <DayRemarksCell d={d} remarks={remarks} />
      </tr>
      {editing && (
        <DayEditor email={email} mobileUserId={mobileUserId} day={d} colSpan={DAY_COLUMNS} canEdit={canEdit} onClose={onClose} />
      )}
    </>
  );
}
