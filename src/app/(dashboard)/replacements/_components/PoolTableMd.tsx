'use client';

import { Fragment } from 'react';
import ChainChip from '@/components/replacements/ChainChip';
import CoverLoadChip from '@/components/replacements/CoverLoadChip';
import { PlateCell, RowOpenButton, rowClickProps } from '@/components/ui/table';
import { EditCell } from './PoolEditCells';
import { DaysOutValue, PoolAssignCell, PoolStatusSelect } from './PoolRowCells';
import { SortableTh } from './SortableTh';
import type { SortKey, SortState } from './poolSort';
import { s, type PoolRowContext, type ReplacementVehicle } from './poolTypes';

function PoolRowMd({ v, row }: { v: ReplacementVehicle; row: PoolRowContext }) {
  const { assignVehicle, assigningId, onAssign, canEdit, canAssign, onSave, chainFor, loadFor, expandedId, onToggleExpanded } = row;
  const isOpen = expandedId === v.id;
  const open = () => onToggleExpanded(v.id);
  return (
    <Fragment>
      <tr
        className={`cursor-pointer transition-colors ${isOpen ? 'bg-[var(--color-primary-50)]' : 'hover:bg-[var(--color-muted-bg)]'}`}
        {...rowClickProps(open)}
      >
        {assignVehicle && (
          <PoolAssignCell v={v} assignVehicle={assignVehicle} isAssigning={assigningId === v.id} onAssign={onAssign} canEdit={canEdit} canAssign={canAssign} />
        )}
        <td className="px-3 py-2.5">
          <RowOpenButton onOpen={open} label={v.vehicle}>
            <PlateCell plate={v.vehicle} className="font-semibold" />
          </RowOpenButton>
        </td>
        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
          <PoolStatusSelect v={v} canEdit={canEdit} onSave={onSave} />
        </td>
        <td className="px-3 py-2.5 text-right whitespace-nowrap">
          <DaysOutValue daysOut={v.daysOut} />
        </td>
        <td className="px-3 py-2.5 min-w-0" onClick={(e) => e.stopPropagation()}>
          <span className="flex flex-wrap items-center gap-1">
            <EditCell value={s(v.replacementFor)} field="replacementFor" id={v.id} onSave={onSave} disabled={!canEdit('replacementFor')} />
            <ChainChip root={s(v.replacementFor)} summary={chainFor(v.replacementFor)} />
            <CoverLoadChip load={loadFor(v.vehicle)} />
          </span>
        </td>
      </tr>
    </Fragment>
  );
}

interface PoolTableMdProps {
  pageVehicles: ReplacementVehicle[];
  sort: SortState | null;
  onSort: (key: SortKey) => void;
  row: PoolRowContext;
}

/** Compact table — md to lg · light header. */
export default function PoolTableMd({ pageVehicles, sort, onSort, row }: PoolTableMdProps) {
  const { assignVehicle } = row;
  return (
    <div className="crm-list-table hidden md:block lg:hidden">
      <table className="w-full text-xs table-fixed">
        <thead>
          <tr className="border-b border-neutral-200">
            {assignVehicle && <th className="px-3 py-2.5 w-10"><span className="sr-only">Assign</span></th>}
            <SortableTh label="Vehicle" sortKey="vehicle" sort={sort} onSort={onSort} className="text-left w-28" />
            <SortableTh label="Status" sortKey="status" sort={sort} onSort={onSort} className="text-left w-56" />
            <SortableTh label="Days out" sortKey="daysOut" sort={sort} onSort={onSort} className="text-right w-24" />
            <SortableTh label="Replacement for" sortKey="replacementFor" sort={sort} onSort={onSort} className="text-left" />
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {pageVehicles.map((v) => (
            <PoolRowMd key={v.id} v={v} row={row} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
