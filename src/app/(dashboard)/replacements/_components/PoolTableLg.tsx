'use client';

import { Fragment, useMemo } from 'react';
import { PlateCell, rowToggleProps } from '@/components/ui/table';
import { fmtDate } from '@/lib/format/date';
import ChainChip from '@/components/replacements/ChainChip';
import CoverLoadChip from '@/components/replacements/CoverLoadChip';
import { StandbyVehButton } from '@/components/vehicle-availability/MoveAndStandby';
import ExpandedDetail from './ExpandedDetail';
import { EditCell, EditDate } from './PoolEditCells';
import { DaysOutValue, ExpandChevron, PoolAssignCell, PoolStatusSelect } from './PoolRowCells';
import { SortableTh } from './SortableTh';
import { POOL_COL_VISIBILITY as VIS, poolOptionalColumns, poolVisibleColumnCount, type PoolOptionalColumns } from './poolColumns';
import { usePoolWidthTier } from './usePoolWidthTier';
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

/** Light allocation band: collapse toggle + per-user reorder + delete (managed only). */
function PoolGroupBand({ groupName, rowCount, collapsed, colSpan, canDelete, onToggle, onMove, onDelete }: PoolGroupBandProps) {
  return (
    <tr>
      <td colSpan={colSpan} className="p-0">
        <div className="flex w-full items-center gap-3 group-band px-4 py-2">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={!collapsed}
            className="interactive flex flex-1 items-center gap-3 text-left"
          >
            <span className="group-band-label">{groupName}</span>
            <span className="group-band-count">{rowCount}</span>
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
                className="interactive rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-charcoal"
              >
                <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" /></svg>
              </button>
              <button
                type="button"
                aria-label={`Move ${groupName} down`}
                title="Move category down (your view only)"
                onClick={() => onMove(1)}
                className="interactive rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-charcoal"
              >
                <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
              </button>
              {canDelete && (
                <button
                  type="button"
                  aria-label={`Delete category ${groupName}`}
                  title="Delete this category"
                  onClick={onDelete}
                  className="interactive rounded p-1 text-neutral-400 hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)]"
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

/** Plate (+ chevron); below xl the Make & model column is hidden and the model stacks here. */
function PoolVehicleCell({ v, isExpanded }: { v: ReplacementVehicle; isExpanded: boolean }) {
  return (
    <td className="px-3 py-2.5">
      <span className="flex items-center gap-1.5">
        <ExpandChevron isExpanded={isExpanded} />
        <PlateCell plate={v.vehicle} className="font-semibold" />
      </span>
      {v.makeModel && (
        <span className={`${VIS.belowXl} block truncate pl-[18px] text-neutral-500`} title={s(v.makeModel)}>{s(v.makeModel)}</span>
      )}
    </td>
  );
}

/** Editable date out; below xl the Days out column is hidden and the count stacks here. */
function PoolDateOutCell({ v, canEdit, onSave }: Pick<PoolRowContext, 'canEdit' | 'onSave'> & { v: ReplacementVehicle }) {
  return (
    <td className="px-3 py-2.5 text-neutral-500 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
      <EditDate value={v.dateOut} field="dateOut" id={v.id} onSave={onSave} disabled={!canEdit('dateOut')} />
      {v.daysOut != null && <span className={`${VIS.belowXl} block`}><DaysOutValue daysOut={v.daysOut} /> out</span>}
    </td>
  );
}

interface PoolRowLgProps {
  v: ReplacementVehicle;
  row: PoolRowContext;
  cols: PoolOptionalColumns;
  colSpan: number;
}

function PoolRowLg({ v, row, cols, colSpan }: PoolRowLgProps) {
  const { assignVehicle, assigningId, onAssign, canEdit, canAssign, onSave, onSwap, chainFor, loadFor, onReleaseRoot, expandedId, onToggleExpanded } = row;
  const isExpanded = expandedId === v.id;
  return (
    <Fragment>
      <tr
        className={`cursor-pointer transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-charcoal ${isExpanded ? 'bg-[var(--color-primary-50)]' : 'hover:bg-[var(--color-muted-bg)]'}`}
        {...rowToggleProps(isExpanded, () => onToggleExpanded(isExpanded ? null : v.id))}
      >
        {assignVehicle && (
          <PoolAssignCell v={v} assignVehicle={assignVehicle} isAssigning={assigningId === v.id} onAssign={onAssign} canEdit={canEdit} canAssign={canAssign} />
        )}
        {cols.allocation && <td className={`${VIS.wide} px-3 py-2.5 text-neutral-600 truncate`} title={s(v.allocation) || undefined}>{s(v.allocation) || '—'}</td>}
        {cols.carPark && <td className={`${VIS.wide} px-3 py-2.5 text-neutral-500 truncate`} title={s(v.carParkLocation) || undefined}>{s(v.carParkLocation) || '—'}</td>}
        <PoolVehicleCell v={v} isExpanded={isExpanded} />
        <td className={`${VIS.xl} px-3 py-2.5 min-w-0`} title={`${s(v.makeModel)}${v.colour ? ` · ${s(v.colour)}` : ''}`}>
          <span className="block truncate text-neutral-600">{s(v.makeModel) || '—'}</span>
          {v.colour && <span className="block truncate text-xs text-neutral-400">{s(v.colour)}</span>}
        </td>
        <td className={`${VIS.ord} px-3 py-2.5 text-neutral-500 whitespace-nowrap`}>{v.ord ? fmtDate(v.ord) : '—'}</td>
        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
          <PoolStatusSelect v={v} canEdit={canEdit} onSave={onSave} />
        </td>
        <PoolDateOutCell v={v} canEdit={canEdit} onSave={onSave} />
        <td className={`${VIS.xl} px-3 py-2.5 text-right whitespace-nowrap`}>
          <DaysOutValue daysOut={v.daysOut} />
        </td>
        <td className="px-3 py-2.5 text-neutral-500 whitespace-nowrap">{v.dateReadyToReturn ? fmtDate(v.dateReadyToReturn) : '—'}</td>
        <td className={`${VIS.remarks} px-3 py-2.5`} onClick={(e) => e.stopPropagation()}>
          <EditCell value={s(v.remarks)} field="remarks" id={v.id} onSave={onSave} disabled={!canEdit('remarks')} />
        </td>
        <td className="px-3 py-2.5 min-w-0" onClick={(e) => e.stopPropagation()}>
          <span className="flex flex-wrap items-center gap-1">
            <EditCell value={s(v.replacementFor)} field="replacementFor" id={v.id} onSave={onSave} disabled={!canEdit('replacementFor')} />
            <ChainChip root={s(v.replacementFor)} summary={chainFor(v.replacementFor)} />
            <CoverLoadChip load={loadFor(v.vehicle)} />
          </span>
        </td>
        <td className={`${VIS.wide} px-3 py-2.5 whitespace-nowrap`} onClick={(e) => e.stopPropagation()}>
          <StandbyVehButton vehicleNo={v.vehicle} source="pool" />
        </td>
      </tr>

      {isExpanded && (
        <tr>
          <td colSpan={colSpan} className="p-0" onClick={(e) => e.stopPropagation()}>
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
 * Full table — lg+ · light header · allocation group bands. Plate, status and
 * dates never truncate; Allocation / Car park hide when every row is blank.
 * Make & model and Remarks take the leftover width and truncate (tooltip).
 * Lower-priority columns appear only on wider screens (POOL_COL_VISIBILITY);
 * the expanded row always carries them.
 * Sheet-order columns trimmed to the essentials: OBU,
 * Colour (merged into Make & Model), New Remarks, VEP Install, Based on
 * Driver and Location live in the expanded row detail below instead.
 * Allocation lives in the group band. Car Park (fed by the sheet's "Parking"
 * column via car_park_location) sits between Allocation and Vehicle, as in
 * the ops workbook.
 */
export default function PoolTableLg({ groups, groupControls, sort, onSort, row }: PoolTableLgProps) {
  const { collapsedGroups, onToggleGroup, orderedCategoryNames, managedNames, onMoveCategory, onRequestDeleteCategory } = groupControls;
  const { assignVehicle } = row;
  const cols = useMemo(() => poolOptionalColumns(groups.flatMap(([, rows]) => rows)), [groups]);
  const tier = usePoolWidthTier();
  const colSpan = poolVisibleColumnCount(cols, Boolean(assignVehicle), tier);
  return (
    <div className="crm-list-table rt-scroll hidden lg:block">
      <table className="w-full min-w-[700px] text-xs table-fixed xl:min-w-[960px]">
        <thead>
          <tr className="border-b border-neutral-200">
            {assignVehicle && <th className="px-3 py-2.5 w-10"><span className="sr-only">Assign</span></th>}
            {cols.allocation && <SortableTh label="Allocation" sortKey="allocation" sort={sort} onSort={onSort} className={`${VIS.wide} text-left w-24`} />}
            {cols.carPark && <SortableTh label="Car park" sortKey="carParkLocation" sort={sort} onSort={onSort} className={`${VIS.wide} text-left w-24`} />}
            <SortableTh label="Vehicle" sortKey="vehicle" sort={sort} onSort={onSort} className="text-left w-32 xl:w-28" />
            <SortableTh label="Make & model" sortKey="makeModel" sort={sort} onSort={onSort} className={`${VIS.xl} text-left`} />
            <SortableTh label="ORD" sortKey="ord" sort={sort} onSort={onSort} className={`${VIS.ord} text-left w-24`} />
            <SortableTh label="Status" sortKey="status" sort={sort} onSort={onSort} className="text-left w-56" />
            <SortableTh label="Date out" sortKey="dateOut" sort={sort} onSort={onSort} className="text-left w-28" />
            <SortableTh label="Days out" sortKey="daysOut" sort={sort} onSort={onSort} className={`${VIS.xl} text-right w-24`} />
            <SortableTh label="Ready to return" sortKey="dateReadyToReturn" sort={sort} onSort={onSort} className="text-left w-28 xl:w-36" />
            <SortableTh label="Remarks" sortKey="remarks" sort={sort} onSort={onSort} className={`${VIS.remarks} text-left`} />
            <SortableTh label="Replacement for" sortKey="replacementFor" sort={sort} onSort={onSort} className="text-left w-36" />
            <th className={`${VIS.wide} px-3 py-2.5 label-th text-left w-40`}>Standby</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {groups.map(([groupName, groupRows]) => (
            <Fragment key={groupName}>
              <PoolGroupBand
                groupName={groupName}
                rowCount={groupRows.length}
                collapsed={collapsedGroups.has(groupName)}
                colSpan={colSpan}
                canDelete={managedNames.has(groupName)}
                onToggle={() => onToggleGroup(groupName)}
                onMove={(dir) => onMoveCategory(orderedCategoryNames, groupName, dir)}
                onDelete={() => onRequestDeleteCategory({ name: groupName, count: groupRows.length })}
              />
              {!collapsedGroups.has(groupName) && groupRows.map((v) => (
                <PoolRowLg key={v.id} v={v} row={row} cols={cols} colSpan={colSpan} />
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
