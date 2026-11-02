'use client';

import { Fragment } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import { SLOT_LABEL, type RosterCrewMember } from '@/lib/breakdownRoster/types';
import type { RosterRowVm } from '../_lib/rosterGrid.helpers';
import { fmtMonthLabel } from '../_lib/rosterUrl';
import RosterRow, { type StageCell } from './RosterRow';

interface Props {
  month: string;
  rows: RosterRowVm[];
  crew: readonly RosterCrewMember[];
  holidayCount: number;
  canEdit: boolean;
  onStage: StageCell;
}

const COLUMNS = ['Day', 'Date', SLOT_LABEL[1], SLOT_LABEL[2], SLOT_LABEL[3], 'Remarks'];

function WeekDividerRow({ label }: { label: string }) {
  return (
    <tr>
      <td colSpan={COLUMNS.length} className="border-t-2 border-[var(--color-warm-border)] bg-surface-raised px-4 pb-1 pt-3">
        <span className="text-2xs font-semibold uppercase tracking-[var(--tracking-eyebrow)] text-[var(--color-primary-accessible)]">{label}</span>
      </td>
    </tr>
  );
}

function GridHeader({ month, holidayCount, canEdit }: { month: string; holidayCount: number; canEdit: boolean }) {
  return (
    <div className="flex flex-col gap-2 border-b-[3px] border-[var(--color-primary)] bg-[var(--color-band-bg)] px-4 py-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-eyebrow)] text-[var(--color-primary-accessible)]">Duty roster</p>
        <h2 className="mt-0.5 text-base font-semibold text-[var(--color-band-fg)]">{fmtMonthLabel(month)}</h2>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-2xs text-[var(--color-band-fg-muted)]">
        <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-sm border border-[var(--color-warm-border)] bg-[var(--color-cream)]" aria-hidden />Sat / Sun</span>
        <span className="inline-flex items-center gap-1.5"><StatusBadge tone="warning" size="sm">PH</StatusBadge>{holidayCount} public holiday{holidayCount === 1 ? '' : 's'}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-0.5 bg-[var(--color-primary)]" aria-hidden />Today</span>
        {!canEdit && <StatusBadge tone="neutral" size="sm">View only</StatusBadge>}
      </div>
    </div>
  );
}

/** Month grid: one row per date, Wednesday duty-week bands, Sat/Sun/PH tint, today accent. */
export default function RosterGrid({ month, rows, crew, holidayCount, canEdit, onStage }: Props) {
  return (
    <section className="card overflow-hidden" aria-label={`Roster for ${fmtMonthLabel(month)}`}>
      <GridHeader month={month} holidayCount={holidayCount} canEdit={canEdit} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse text-left">
          <thead>
            <tr className="bg-neutral-50/80">
              {COLUMNS.map((c) => (
                <th key={c} scope="col" className="label-th px-3 py-2.5">{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Fragment key={row.date}>
                {row.dividerLabel && <WeekDividerRow label={row.dividerLabel} />}
                <RosterRow row={row} crew={crew} canEdit={canEdit} onStage={onStage} />
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
