'use client';

import { Fragment } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import { TableGroupRow } from '@/components/ui/table';
import { fmtMonth } from '@/lib/format/date';
import { SLOT_LABEL, type RosterCrewMember } from '@/lib/breakdownRoster/types';
import type { RosterRowVm } from '../_lib/rosterGrid.helpers';
import RosterRow, { type StageCell } from './RosterRow';

interface Props {
  month: string;
  rows: RosterRowVm[];
  crew: readonly RosterCrewMember[];
  holidayCount: number;
  canEdit: boolean;
  editing: boolean;
  /** Unsaved cells in the edit draft. */
  editCount: number;
  saving: boolean;
  onStage: StageCell;
}

// Below xl the date number sits in the Day cell, so the grid fits its card at 1024px.
const COLUMNS: readonly { label: string; className?: string }[] = [
  { label: 'Day' },
  { label: 'Date', className: 'hidden xl:table-cell' },
  { label: SLOT_LABEL[1] },
  { label: SLOT_LABEL[2] },
  { label: SLOT_LABEL[3] },
  { label: 'Remarks' },
];

function ModeBadge({ canEdit, editing, editCount }: Pick<Props, 'canEdit' | 'editing' | 'editCount'>) {
  if (editing) {
    return (
      <StatusBadge tone="info" size="sm">
        {editCount === 0 ? 'Editing' : `Editing · ${editCount} unsaved change${editCount === 1 ? '' : 's'}`}
      </StatusBadge>
    );
  }
  return canEdit ? null : <StatusBadge tone="neutral" size="sm">View only</StatusBadge>;
}

function GridHeader({ month, holidayCount, ...mode }: Pick<Props, 'month' | 'holidayCount' | 'canEdit' | 'editing' | 'editCount'>) {
  return (
    <div className="flex flex-col gap-2 border-b border-[var(--color-warm-border)] bg-surface-raised px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <h2 className="text-base font-semibold text-[var(--color-band-fg)]">{fmtMonth(month)}</h2>
      <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-500">
        <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-sm border border-[var(--color-warm-border)] bg-[var(--color-cream)]" aria-hidden />Sat / Sun</span>
        <span className="inline-flex items-center gap-1.5"><StatusBadge tone="warning" size="sm">PH</StatusBadge>{holidayCount} public holiday{holidayCount === 1 ? '' : 's'}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-0.5 bg-[var(--color-primary)]" aria-hidden />Today</span>
        <ModeBadge {...mode} />
      </div>
    </div>
  );
}

/** Month grid: one row per date, Wednesday duty-week bands, Sat/Sun/PH tint, today accent. Read-only until Edit roster. */
export default function RosterGrid({ month, rows, crew, holidayCount, canEdit, editing, editCount, saving, onStage }: Props) {
  const editState = editing ? { onStage, disabled: saving } : null;
  return (
    <section
      className={`card overflow-hidden ${editing ? 'ring-2 ring-[color-mix(in_srgb,var(--color-primary)_30%,transparent)]' : ''}`}
      aria-label={`Roster for ${fmtMonth(month)}`}
    >
      <GridHeader month={month} holidayCount={holidayCount} canEdit={canEdit} editing={editing} editCount={editCount} />
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-[var(--color-muted-bg)]">
              {COLUMNS.map((c) => (
                <th key={c.label} scope="col" className={`label-th whitespace-nowrap px-3 py-2.5 ${c.className ?? ''}`}>{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Fragment key={row.date}>
                {row.dividerLabel && <TableGroupRow colSpan={COLUMNS.length} label={row.dividerLabel} />}
                <RosterRow row={row} crew={crew} edit={editState} colSpan={COLUMNS.length} />
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
