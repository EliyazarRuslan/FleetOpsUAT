'use client';

import { Fragment } from 'react';
import ChainChip from '@/components/replacements/ChainChip';
import CoverLoadChip from '@/components/replacements/CoverLoadChip';
import { poolRowTint } from '@/components/replacements/poolStatus';
import ExpandedDetail from './ExpandedDetail';
import { EditCell } from './PoolEditCells';
import { DaysOutValue, ExpandChevron, PoolAssignCell, PoolStatusSelect } from './PoolRowCells';
import { SortableTh } from './SortableTh';
import type { SortKey, SortState } from './poolSort';
import { s, type PoolRowContext, type ReplacementVehicle } from './poolTypes';

function PoolRowMd({ v, row }: { v: ReplacementVehicle; row: PoolRowContext }) {
  const { assignVehicle, assigningId, onAssign, canEdit, canAssign, onSave, onSwap, chainFor, loadFor, onReleaseRoot, expandedId, onToggleExpanded } = row;
  const isExpanded = expandedId === v.id;
  const toggle = () => onToggleExpanded(isExpanded ? null : v.id);
  return (
    <Fragment>
      <tr
        className={`cursor-pointer transition-colors ${poolRowTint(v.status)} ${isExpanded ? 'bg-[var(--color-primary-50)]' : 'hover:bg-[var(--color-muted-bg)]'}`}
        onClick={toggle}
        // Keyboard parity with the click target: the md layout has no button
        // inside the row (the lg layout does), so the row itself is focusable.
        tabIndex={0}
        aria-expanded={isExpanded}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggle();
          }
        }}
      >
        {assignVehicle && (
          <PoolAssignCell v={v} assignVehicle={assignVehicle} isAssigning={assigningId === v.id} onAssign={onAssign} canEdit={canEdit} canAssign={canAssign} />
        )}
        <td className="px-3 py-2.5">
          <span className="flex items-center gap-1.5 min-w-0">
            <ExpandChevron isExpanded={isExpanded} />
            <span className="font-bold text-charcoal truncate">{v.vehicle}</span>
          </span>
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

      {isExpanded && (
        <tr>
          <td colSpan={assignVehicle ? 5 : 4} className="p-0" onClick={(e) => e.stopPropagation()}>
            <ExpandedDetail v={v} onSave={onSave} onSwap={onSwap} canEdit={canEdit} canAssign={canAssign} chainSummary={chainFor(v.replacementFor)} load={loadFor(v.vehicle)} onReleaseRoot={onReleaseRoot} />
          </td>
        </tr>
      )}
    </Fragment>
  );
}

interface PoolTableMdProps {
  pageVehicles: ReplacementVehicle[];
  sort: SortState | null;
  onSort: (key: SortKey) => void;
  row: PoolRowContext;
}

/** Compact table — md to lg · gold list-page header band. */
export default function PoolTableMd({ pageVehicles, sort, onSort, row }: PoolTableMdProps) {
  const { assignVehicle } = row;
  return (
    <div className="crm-list-table hidden md:block lg:hidden">
      <table className="w-full text-xs table-fixed">
        <thead>
          <tr className="border-b border-neutral-200">
            {assignVehicle && <th className="px-3 py-2.5 w-10"><span className="sr-only">Assign</span></th>}
            <SortableTh label="Vehicle" sortKey="vehicle" sort={sort} onSort={onSort} className="text-left w-28" />
            <SortableTh label="Status" sortKey="status" sort={sort} onSort={onSort} className="text-left w-44" />
            <SortableTh label="Days" sortKey="daysOut" sort={sort} onSort={onSort} className="text-right w-16" />
            <SortableTh label="Replacement For" sortKey="replacementFor" sort={sort} onSort={onSort} className="text-left" />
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
