'use client';

import { FieldShell } from '@/components/ui/form/LockedAdornment';
import Select from '@/components/ui/Select';
import StatusBadge from '@/components/ui/StatusBadge';
import { TruncCell } from '@/components/ui/table';
import { SLOT_LABEL, type RosterCrewMember, type RosterSlot } from '@/lib/breakdownRoster/types';
import { doubleBookedIds } from '@/lib/breakdownRoster/validation';
import { crewName, rowClasses, slotOptions, type RosterRowVm } from '../_lib/rosterGrid.helpers';
import type { RosterField } from '../_lib/rosterTypes';

export type StageCell = (date: string, field: RosterField, value: string) => void;

/** Present only in edit mode: the grid shows dropdowns / inputs instead of plain text. */
export interface RowEditState {
  onStage: StageCell;
  disabled: boolean;
}

interface RowProps {
  row: RosterRowVm;
  crew: readonly RosterCrewMember[];
  edit: RowEditState | null;
  /** Column count, for the inline error row under a double-booked day. */
  colSpan: number;
}

const SLOT_FIELDS: readonly { slot: RosterSlot; field: Exclude<RosterField, 'remarks'> }[] = [
  { slot: 1, field: 'main' },
  { slot: 2, field: 'standby2' },
  { slot: 3, field: 'standby3' },
];

const CELL = 'px-3 py-1.5 align-middle';
const INPUT =
  'kit-text-field h-7 w-full rounded-md border border-neutral-200 bg-surface-raised px-2.5 [--field-padding:0.625rem] text-xs text-ink placeholder:text-neutral-500 focus-visible:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

interface SlotCellProps {
  row: RosterRowVm;
  slot: RosterSlot;
  field: Exclude<RosterField, 'remarks'>;
  crew: readonly RosterCrewMember[];
  edit: RowEditState | null;
  /** This person also holds another slot today. */
  clash: boolean;
}

function SlotCell({ row, slot, field, crew, edit, clash }: SlotCellProps) {
  const value = row.day?.[field] ?? null;
  if (!edit) {
    const name = crewName(crew, value);
    return (
      <td className={`${CELL} text-sm ${name ? 'text-ink' : 'text-decor'}`}>
        <TruncCell text={name} className="max-w-[7.5rem] xl:max-w-[10rem] 2xl:max-w-[16rem]" />
      </td>
    );
  }
  return (
    <td className={CELL}>
      <Select
        selectSize="compact"
        aria-label={`${SLOT_LABEL[slot]} on ${row.dayName} ${row.dayNum}`}
        value={value ?? ''}
        options={slotOptions(crew, value)}
        onChange={(e) => edit.onStage(row.date, field, e.target.value)}
        disabled={edit.disabled}
        error={clash ? 'In two slots' : undefined}
        className="w-[7.5rem] xl:w-40 2xl:w-48"
      />
    </td>
  );
}

function RemarksCell({ row, edit }: Pick<RowProps, 'row' | 'edit'>) {
  const remarks = row.day?.remarks ?? '';
  if (!edit) return <td className={`${CELL} text-sm text-neutral-600`}><TruncCell text={remarks} className="max-w-[8rem] xl:max-w-[14rem] 2xl:max-w-[20rem]" /></td>;
  return (
    <td className={CELL}>
      <div className="w-full min-w-[8rem] xl:min-w-48">
        <FieldShell locked={edit.disabled}>
          <input
            type="text"
            value={remarks}
            maxLength={500}
            placeholder="Remarks"
            aria-label={`Remarks for ${row.dayName} ${row.dayNum}`}
            onChange={(e) => edit.onStage(row.date, 'remarks', e.target.value)}
            disabled={edit.disabled}
            className={INPUT}
          />
        </FieldShell>
      </div>
    </td>
  );
}

function DayCell({ row }: { row: RosterRowVm }) {
  const accent = row.isToday ? 'border-l-2 border-l-[var(--color-primary)]' : 'border-l-2 border-l-transparent';
  return (
    <td className={`${CELL} ${accent} w-24`}>
      <div className="flex items-center gap-2 whitespace-nowrap">
        <span className={`text-sm font-medium ${row.tone === 'weekday' ? 'text-neutral-500' : 'text-[var(--color-primary-accessible)]'}`}>
          {row.dayName}
        </span>
        {/* The Date column only shows from xl. */}
        <span className={`text-sm tabular-nums xl:hidden ${row.isToday ? 'font-semibold text-ink' : 'font-medium text-neutral-700'}`}>{row.dayNum}</span>
        {row.tone === 'holiday' && <StatusBadge tone="warning" size="sm">PH</StatusBadge>}
      </div>
    </td>
  );
}

function ClashRow({ row, crew, ids, colSpan }: { row: RosterRowVm; crew: readonly RosterCrewMember[]; ids: string[]; colSpan: number }) {
  const names = ids.map((id) => crewName(crew, id)).join(' and ');
  return (
    <tr className={rowClasses(row)}>
      <td colSpan={colSpan} className="px-3 pb-2 pt-0">
        <p role="alert" className="text-xs font-medium text-[var(--status-danger-fg)]">
          {names} {ids.length === 1 ? 'is' : 'are'} in two slots on {row.dayName} {row.dayNum}. One person can hold only one slot a day — pick someone else.
        </p>
      </td>
    </tr>
  );
}

/** Day · Date · Main · Standby 2 · Standby 3 · Remarks for one calendar date (+ an inline error row while editing a double booking). */
export default function RosterRow({ row, crew, edit, colSpan }: RowProps) {
  const clashes = edit ? doubleBookedIds(row.day) : [];
  return (
    <>
    <tr className={rowClasses(row)} aria-current={row.isToday ? 'date' : undefined}>
      <DayCell row={row} />
      <td className={`${CELL} hidden w-24 whitespace-nowrap tabular-nums xl:table-cell`}>
        <span className={`text-sm ${row.isToday ? 'font-semibold text-ink' : 'font-medium text-neutral-700'}`}>{row.dayNum}</span>
        {row.isToday && <span className="ml-1.5 text-xs font-semibold text-[var(--color-primary-accessible)]">Today</span>}
      </td>
      {SLOT_FIELDS.map(({ slot, field }) => (
        <SlotCell key={field} row={row} slot={slot} field={field} crew={crew} edit={edit} clash={clashes.includes(row.day?.[field] ?? '')} />
      ))}
      <RemarksCell row={row} edit={edit} />
    </tr>
    {clashes.length > 0 && <ClashRow row={row} crew={crew} ids={clashes} colSpan={colSpan} />}
    </>
  );
}
