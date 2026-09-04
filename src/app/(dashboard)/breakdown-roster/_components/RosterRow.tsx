'use client';

import Select from '@/components/ui/Select';
import StatusBadge from '@/components/ui/StatusBadge';
import { SLOT_LABEL, type RosterCrewMember, type RosterSlot } from '@/lib/breakdownRoster/types';
import { crewName, rowClasses, slotOptions, type RosterRowVm } from '../_lib/rosterGrid.helpers';
import type { RosterField } from '../_lib/rosterTypes';

export type StageCell = (date: string, field: RosterField, value: string) => void;

interface RowProps {
  row: RosterRowVm;
  crew: readonly RosterCrewMember[];
  canEdit: boolean;
  onStage: StageCell;
}

const SLOT_FIELDS: readonly { slot: RosterSlot; field: Exclude<RosterField, 'remarks'> }[] = [
  { slot: 1, field: 'main' },
  { slot: 2, field: 'standby2' },
  { slot: 3, field: 'standby3' },
];

const CELL = 'px-3 py-1.5 align-middle';
const INPUT =
  'h-7 w-full rounded-lg border border-neutral-200 bg-white px-2.5 text-xs text-neutral-900 placeholder:text-neutral-400 focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20';

interface SlotCellProps {
  row: RosterRowVm;
  slot: RosterSlot;
  field: Exclude<RosterField, 'remarks'>;
  crew: readonly RosterCrewMember[];
  canEdit: boolean;
  onStage: StageCell;
}

function SlotCell({ row, slot, field, crew, canEdit, onStage }: SlotCellProps) {
  const value = row.day?.[field] ?? null;
  if (!canEdit) {
    const name = crewName(crew, value);
    return <td className={`${CELL} text-sm ${name ? 'text-charcoal' : 'text-neutral-400'}`}>{name || '—'}</td>;
  }
  return (
    <td className={CELL}>
      <Select
        selectSize="compact"
        aria-label={`${SLOT_LABEL[slot]} on ${row.dayName} ${row.dayNum}`}
        value={value ?? ''}
        options={slotOptions(crew, value)}
        onChange={(e) => onStage(row.date, field, e.target.value)}
        className="min-w-36"
      />
    </td>
  );
}

function RemarksCell({ row, canEdit, onStage }: Pick<RowProps, 'row' | 'canEdit' | 'onStage'>) {
  const remarks = row.day?.remarks ?? '';
  if (!canEdit) return <td className={`${CELL} text-xs text-neutral-600`}>{remarks || <span className="text-neutral-300">—</span>}</td>;
  return (
    <td className={CELL}>
      <input
        type="text"
        value={remarks}
        maxLength={500}
        placeholder="Remarks"
        aria-label={`Remarks for ${row.dayName} ${row.dayNum}`}
        onChange={(e) => onStage(row.date, 'remarks', e.target.value)}
        className={INPUT}
      />
    </td>
  );
}

/** Day · Date · Main · Standby 2 · Standby 3 · Remarks for one calendar date. */
export default function RosterRow({ row, crew, canEdit, onStage }: RowProps) {
  const accent = row.isToday ? 'border-l-2 border-l-[var(--color-primary)]' : 'border-l-2 border-l-transparent';
  return (
    <tr className={rowClasses(row)} aria-current={row.isToday ? 'date' : undefined}>
      <td className={`${CELL} ${accent} w-24`}>
        <div className="flex items-center gap-2">
          <span className={`text-xs font-semibold uppercase tracking-[var(--tracking-label)] ${row.tone === 'weekday' ? 'text-neutral-500' : 'text-[var(--color-primary-accessible)]'}`}>
            {row.dayName}
          </span>
          {row.tone === 'holiday' && <StatusBadge tone="warning" size="sm">PH</StatusBadge>}
        </div>
      </td>
      <td className={`${CELL} w-20 tabular-nums`}>
        <span className={`text-sm ${row.isToday ? 'font-bold text-charcoal' : 'font-medium text-neutral-700'}`}>{row.dayNum}</span>
        {row.isToday && <span className="ml-1.5 text-3xs font-semibold uppercase tracking-[var(--tracking-label)] text-[var(--color-primary-accessible)]">Today</span>}
      </td>
      {SLOT_FIELDS.map(({ slot, field }) => (
        <SlotCell key={field} row={row} slot={slot} field={field} crew={crew} canEdit={canEdit} onStage={onStage} />
      ))}
      <RemarksCell row={row} canEdit={canEdit} onStage={onStage} />
    </tr>
  );
}
