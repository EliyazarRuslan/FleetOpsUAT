'use client';

import { Fragment } from 'react';
import { formatDate } from '@/lib/utils';
import ChainChip from '@/components/replacements/ChainChip';
import CoverLoadChip from '@/components/replacements/CoverLoadChip';
import { poolRowTint } from '@/components/replacements/poolStatus';
import { StandbyVehButton } from '@/components/vehicle-availability/MoveAndStandby';
import ExpandedDetail from './ExpandedDetail';
import { EditCell, EditDate } from './PoolEditCells';
import { DaysOutValue, ExpandChevron, PoolAssignCell, PoolStatusSelect } from './PoolRowCells';
import { SortableTh } from './SortableTh';
import type { SortKey, SortState } from './poolSort';
import { UNALLOCATED, s, type PoolGroup, type PoolRowContext, type ReplacementVehicle } from './poolTypes';

interface PoolGroupBandProps {
  groupName: string;
  rowCount: number;
  collapsed: boolean;
  colSpan: number;
  canDelete: boolean;
  onToggle: () => void;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
}

/** Charcoal allocation band: collapse toggle + per-user reorder + delete (managed only). */
function PoolGroupBand({ groupName, rowCount, collapsed, colSpan, canDelete, onToggle, onMove, onDelete }: PoolGroupBandProps) {
  return (
    <tr>
      <td colSpan={colSpan} className="p-0">
        <div className="flex w-full items-center gap-3 bg-[var(--color-charcoal)] px-4 py-2.5">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={!collapsed}
            className="interactive flex flex-1 items-center gap-3 text-left"
          >
            <span className="text-[13px] font-bold uppercase tracking-section text-[var(--color-primary-on-dark)]">{groupName}</span>
            <span className="font-mono text-xs font-semibold tabular-nums text-neutral-200">{rowCount}</span>
            <svg
              className={`size-3 text-neutral-500 transition-transform ${collapsed ? '' : 'rotate-90'}`}
              fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </button>
          {groupName !== UNALLOCATED && (
            <span className="flex items-center gap-1">
              <button
                type="button"
                aria-label={`Move ${groupName} up`}
                title="Move category up (your view only)"
                onClick={() => onMove(-1)}
                className="interactive rounded p-1 text-neutral-400 hover:bg-white/10 hover:text-neutral-200"
              >
                <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" /></svg>
              </button>
              <button
                type="button"
                aria-label={`Move ${groupName} down`}
                title="Move category down (your view only)"
                onClick={() => onMove(1)}
                className="interactive rounded p-1 text-neutral-400 hover:bg-white/10 hover:text-neutral-200"
              >
                <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
              </button>
              {canDelete && (
                <button
                  type="button"
                  aria-label={`Delete category ${groupName}`}
                  title="Delete this category"
                  onClick={onDelete}
                  className="interactive rounded p-1 text-neutral-400 hover:bg-red-500/20 hover:text-red-300"
                >
                  <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              )}
            </span>
          )}
        </div>
      </td>
    </tr>
  );
}

interface PoolRowLgProps {
  v: ReplacementVehicle;
  row: PoolRowContext;
}

function PoolRowLg({ v, row }: PoolRowLgProps) {
  const { assignVehicle, assigningId, onAssign, canEdit, canAssign, onSave, onSwap, chainFor, loadFor, onReleaseRoot, expandedId, onToggleExpanded } = row;
  const isExpanded = expandedId === v.id;
  const toggle = () => onToggleExpanded(isExpanded ? null : v.id);
  return (
    <Fragment>
      <tr
        className={`cursor-pointer transition-colors ${poolRowTint(v.status)} ${isExpanded ? 'bg-[var(--color-primary-50)]' : 'hover:bg-[var(--color-muted-bg)]'}`}
        onClick={toggle}
        // Keyboard parity with the click target (same as PoolTableMd): no
        // dedicated expand button in the row, so the row itself is focusable.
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
        <td className="px-3 py-2.5 text-neutral-600 truncate">{s(v.allocation) || '—'}</td>
        <td className="px-3 py-2.5 text-neutral-500 truncate">{s(v.carParkLocation) || '—'}</td>
        <td className="px-3 py-2.5">
          <span className="flex items-center gap-1.5 min-w-0">
            <ExpandChevron isExpanded={isExpanded} />
            <span className="font-bold text-ink truncate">{v.vehicle}</span>
          </span>
        </td>
        <td className="px-3 py-2.5 min-w-0" title={`${s(v.makeModel)}${v.colour ? ` · ${s(v.colour)}` : ''}`}>
          <span className="block truncate text-neutral-600">{s(v.makeModel) || '—'}</span>
          {v.colour && <span className="block truncate text-2xs text-neutral-400">{s(v.colour)}</span>}
        </td>
        <td className="px-3 py-2.5 text-neutral-500 whitespace-nowrap">{v.ord ? formatDate(v.ord) : '—'}</td>
        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
          <PoolStatusSelect v={v} canEdit={canEdit} onSave={onSave} />
        </td>
        <td className="px-3 py-2.5 text-neutral-500 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
          <EditDate value={v.dateOut} field="dateOut" id={v.id} onSave={onSave} disabled={!canEdit('dateOut')} />
        </td>
        <td className="px-3 py-2.5 text-center whitespace-nowrap">
          <DaysOutValue daysOut={v.daysOut} />
        </td>
        <td className="px-3 py-2.5 text-neutral-500 whitespace-nowrap">{v.dateReadyToReturn ? formatDate(v.dateReadyToReturn) : '—'}</td>
        <td className="px-3 py-2.5 min-w-[240px]" onClick={(e) => e.stopPropagation()}>
          <EditCell value={s(v.remarks)} field="remarks" id={v.id} onSave={onSave} disabled={!canEdit('remarks')} />
        </td>
        <td className="px-3 py-2.5 min-w-0" onClick={(e) => e.stopPropagation()}>
          <span className="flex flex-wrap items-center gap-1">
            <EditCell value={s(v.replacementFor)} field="replacementFor" id={v.id} onSave={onSave} disabled={!canEdit('replacementFor')} />
            <ChainChip root={s(v.replacementFor)} summary={chainFor(v.replacementFor)} />
            <CoverLoadChip load={loadFor(v.vehicle)} />
          </span>
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
          <StandbyVehButton vehicleNo={v.vehicle} source="pool" />
        </td>
      </tr>

      {isExpanded && (
        <tr>
          <td colSpan={assignVehicle ? 13 : 12} className="p-0" onClick={(e) => e.stopPropagation()}>
            <ExpandedDetail v={v} onSave={onSave} onSwap={onSwap} canEdit={canEdit} canAssign={canAssign} chainSummary={chainFor(v.replacementFor)} load={loadFor(v.vehicle)} onReleaseRoot={onReleaseRoot} />
          </td>
        </tr>
      )}
    </Fragment>
  );
}

export interface PoolGroupControls {
  collapsedGroups: ReadonlySet<string>;
  onToggleGroup: (name: string) => void;
  orderedCategoryNames: string[];
  managedNames: Set<string>;
  onMoveCategory: (visibleNames: string[], name: string, dir: -1 | 1) => void;
  onRequestDeleteCategory: (pending: { name: string; count: number }) => void;
}

interface PoolTableLgProps {
  groups: PoolGroup[];
  groupControls: PoolGroupControls;
  sort: SortState | null;
  onSort: (key: SortKey) => void;
  row: PoolRowContext;
}

/**
 * Full table — lg+ · gold list-page header band · allocation group bands.
 * Sheet-order columns trimmed to fit without horizontal scroll: OBU,
 * Colour (merged into Make & Model), New Remarks, VEP Install, Based on
 * Driver and Location live in the expanded row detail below instead.
 * Allocation lives in the group band. Car Park (fed by the sheet's "Parking"
 * column via car_park_location) sits between Allocation and Vehicle, as in
 * the ops workbook.
 */
export default function PoolTableLg({ groups, groupControls, sort, onSort, row }: PoolTableLgProps) {
  const { collapsedGroups, onToggleGroup, orderedCategoryNames, managedNames, onMoveCategory, onRequestDeleteCategory } = groupControls;
  const { assignVehicle } = row;
  return (
    <div className="crm-list-table rt-scroll hidden lg:block">
      <table className="w-full min-w-[1180px] text-xs table-fixed">
        <thead>
          <tr className="border-b border-neutral-200">
            {assignVehicle && <th className="px-3 py-2.5 w-10"><span className="sr-only">Assign</span></th>}
            <SortableTh label="Allocation" sortKey="allocation" sort={sort} onSort={onSort} className="text-left w-24" />
            <SortableTh label="Car Park" sortKey="carParkLocation" sort={sort} onSort={onSort} className="text-left w-24" />
            <SortableTh label="Vehicle" sortKey="vehicle" sort={sort} onSort={onSort} className="text-left w-24" />
            <SortableTh label="Make & Model" sortKey="makeModel" sort={sort} onSort={onSort} className="text-left w-44" />
            <SortableTh label="ORD" sortKey="ord" sort={sort} onSort={onSort} className="text-left w-20" />
            <SortableTh label="Status" sortKey="status" sort={sort} onSort={onSort} className="text-left w-28" />
            <SortableTh label="Date Out" sortKey="dateOut" sort={sort} onSort={onSort} className="text-left w-20" />
            <SortableTh label="Days Out" sortKey="daysOut" sort={sort} onSort={onSort} className="text-center w-14" />
            <SortableTh label="Ready to Return" sortKey="dateReadyToReturn" sort={sort} onSort={onSort} className="text-left w-24" />
            <SortableTh label="Remarks" sortKey="remarks" sort={sort} onSort={onSort} className="text-left w-72 min-w-[240px]" />
            <SortableTh label="Replacement For" sortKey="replacementFor" sort={sort} onSort={onSort} className="text-left w-28" />
            <th className="px-3 py-2.5 label-th text-left w-28">Standby</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {groups.map(([groupName, groupRows]) => (
            <Fragment key={groupName}>
              <PoolGroupBand
                groupName={groupName}
                rowCount={groupRows.length}
                collapsed={collapsedGroups.has(groupName)}
                colSpan={assignVehicle ? 13 : 12}
                canDelete={managedNames.has(groupName)}
                onToggle={() => onToggleGroup(groupName)}
                onMove={(dir) => onMoveCategory(orderedCategoryNames, groupName, dir)}
                onDelete={() => onRequestDeleteCategory({ name: groupName, count: groupRows.length })}
              />
              {!collapsedGroups.has(groupName) && groupRows.map((v) => (
                <PoolRowLg key={v.id} v={v} row={row} />
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
