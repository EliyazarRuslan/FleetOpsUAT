'use client';

import { Fragment } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import DispatchCell from '@/components/fleet/DispatchCell';
import ResizableTh from '@/components/table-views/ResizableTh';
import type { UseTableViewsResult } from '@/hooks/useTableViews';
import type { ResolvedColumn } from '@/lib/tableViews/types';
import { displaySalesperson, normalizeSalesperson } from '@/lib/salesperson';
import FleetDetailBody from './FleetDetailBody';
import { EditArea, EditCell, InfoCell } from './FleetInlineEditors';
import LastServicingField from './LastServicingField';
import { s, servicingBadge, vehicleTypeTone } from './fleetListing.helpers';
import { FLEET_CELLS, type FleetCellContext } from './fleetListing.cells';
import { FLEET_COLUMN_KEYS, type FleetColumnKey } from './fleetListing.columns';
import type { FleetSaveFn, FleetVehicle } from './fleetListingTypes';

export type SortDir = 'asc' | 'desc';

const SORT_BUTTON_CLASS = 'interactive flex w-full items-center gap-1 p-3 text-left hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400';

/** Header sort control — click to toggle asc/desc. */
function SortButton({ label, columnKey, sortKey, sortDir, onSort }: {
  label: string; columnKey: string; sortKey: string; sortDir: SortDir; onSort: (key: string) => void;
}) {
  const active = sortKey === columnKey;
  return (
    <button
      type="button"
      onClick={() => onSort(columnKey)}
      className={SORT_BUTTON_CLASS}
      aria-label={`Sort by ${label}`}
    >
      {label}
      <span className={`text-3xs leading-none ${active ? 'text-[var(--status-warning-fg)]' : 'text-neutral-300'}`}>
        {active ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}
      </span>
    </button>
  );
}

// Sortable column header — click to toggle asc/desc.
function SortableTh({ label, columnKey, sortKey, sortDir, onSort, className }: {
  label: string; columnKey: string; sortKey: string; sortDir: SortDir;
  onSort: (key: string) => void; className?: string;
}) {
  return (
    <th className={`p-0 text-left label-th ${className ?? ''}`}>
      <SortButton label={label} columnKey={columnKey} sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
    </th>
  );
}

interface RowsProps {
  vehicles: FleetVehicle[];
  expandedId: string | null;
  /** Receives the next expanded id (null collapses). */
  onExpand: (id: string | null) => void;
  handleSave: FleetSaveFn;
  canEdit: (field: string) => boolean;
  dispatchMode: 'fleet' | 'idle';
}

/** What the desktop table needs from useTableViews when saved views are on. */
export type FleetTableViews = Pick<UseTableViewsResult, 'columns' | 'tableClassName' | 'setColumnWidth' | 'resetColumnWidth'>;

interface DesktopTableProps extends RowsProps {
  sortKey: string;
  sortDir: SortDir;
  onSort: (key: string) => void;
  /** Saved views + resizable columns. Absent = the classic fixed 8-column table. */
  views?: FleetTableViews;
}

function ViewsHeader({ views, sortKey, sortDir, onSort }: { views: FleetTableViews } & Pick<DesktopTableProps, 'sortKey' | 'sortDir' | 'onSort'>) {
  const tableWidth = views.columns.reduce((sum, c) => sum + c.width, 0);
  const ariaSort = (c: ResolvedColumn) => {
    if (!c.sortable) return undefined;
    if (sortKey !== c.key) return 'none' as const;
    return sortDir === 'asc' ? 'ascending' as const : 'descending' as const;
  };
  return (
    <tr>
      {views.columns.map((c) => (
        <ResizableTh
          key={c.key}
          column={c}
          tableWidth={tableWidth}
          onResize={views.setColumnWidth}
          onResetWidth={views.resetColumnWidth}
          ariaSort={ariaSort(c)}
          className={c.sortable ? 'p-0 text-left label-th' : 'p-3 text-left label-th'}
        >
          {c.sortable
            ? <SortButton label={c.label} columnKey={c.key} sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
            : c.label}
        </ResizableTh>
      ))}
    </tr>
  );
}

function LegacyHeader({ sortKey, sortDir, onSort }: Pick<DesktopTableProps, 'sortKey' | 'sortDir' | 'onSort'>) {
  return (
    <tr>
      <SortableTh label="Vehicle" columnKey="vehicleNumber" sortKey={sortKey} sortDir={sortDir} onSort={onSort} className="w-28" />
      <SortableTh label="Customer" columnKey="customerName" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
      <SortableTh label="Model" columnKey="model" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
      <SortableTh label="CCE" columnKey="cceOwner" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
      <SortableTh label="Backup" columnKey="backupCce" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
      <SortableTh label="Salesperson" columnKey="salesman" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
      <SortableTh label="Servicing" columnKey="servicingOverdue" sortKey={sortKey} sortDir={sortDir} onSort={onSort} className="w-28" />
      <th className="p-3 text-left label-th w-56">Dispatch</th>
    </tr>
  );
}

const LEGACY_CELLS = FLEET_COLUMN_KEYS.map((key) => ({ key, extra: '' }));

/** Desktop / Tablet table — gold list-page header band. */
export function FleetDesktopTable({ vehicles, expandedId, onExpand, handleSave, canEdit, dispatchMode, sortKey, sortDir, onSort, views }: DesktopTableProps) {
  const cells = views
    ? views.columns.map((c) => ({ key: c.key as FleetColumnKey, extra: `fc-cw-${c.index}` }))
    : LEGACY_CELLS;
  return (
    <div className="crm-list-table hidden md:block overflow-x-auto">
      <table className={views ? `${views.tableClassName} text-xs` : 'w-full text-xs'}>
        <thead>
          {views
            ? <ViewsHeader views={views} sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
            : <LegacyHeader sortKey={sortKey} sortDir={sortDir} onSort={onSort} />}
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {vehicles.map((v) => {
            const isExpanded = expandedId === v.id;
            const svcBadge = servicingBadge(s(v.servicingOverdue));
            const ctx: FleetCellContext = { isExpanded, svcBadge, dispatchMode, fixed: Boolean(views) };

            return (
              <Fragment key={v.id}>
                <tr
                  className={`cursor-pointer transition-colors ${isExpanded ? 'bg-[var(--status-warning-bg)]/40' : 'hover:bg-[var(--status-warning-bg)]/30'}`}
                  tabIndex={0}
                  onClick={() => onExpand(isExpanded ? null : v.id)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onExpand(isExpanded ? null : v.id);
                    }
                  }}
                >
                  {cells.map(({ key, extra }) => FLEET_CELLS[key](v, ctx, extra))}
                </tr>

                {isExpanded && (
                  <tr>
                    <td colSpan={cells.length} className="p-0" onClick={(e) => e.stopPropagation()}>
                      <FleetDetailBody v={v} svcBadge={svcBadge} handleSave={handleSave} canEdit={canEdit} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Mobile cards. */
export function FleetMobileCards({ vehicles, expandedId, onExpand, handleSave, canEdit, dispatchMode }: RowsProps) {
  return (
    <div className="md:hidden divide-y divide-neutral-100">
      {vehicles.map((v) => {
        const svcBadge = servicingBadge(s(v.servicingOverdue));
        return (
          <div
            key={v.id}
            className="px-4 py-3 space-y-1 cursor-pointer hover:bg-neutral-50/50 min-h-[44px]"
            onClick={() => onExpand(expandedId === v.id ? null : v.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onExpand(expandedId === v.id ? null : v.id);
              }
            }}
            role="button"
            tabIndex={0}
            aria-expanded={expandedId === v.id}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <svg className={`size-3 text-neutral-400 transition-transform shrink-0 ${expandedId === v.id ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                  <span className="font-bold text-ink text-sm">{s(v.vehicleNumber)}</span>
                  {s(v.vehicleType) && <StatusBadge tone={vehicleTypeTone(s(v.vehicleType))} size="sm">{s(v.vehicleType)}</StatusBadge>}
                </span>
                <p className="text-xs text-neutral-500 truncate mt-0.5">{s(v.customerName) || '—'}</p>
              </div>
              {svcBadge && <StatusBadge tone={svcBadge.tone} size="sm" className="shrink-0">{svcBadge.text}</StatusBadge>}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-neutral-500">
              {s(v.model) && <span>Model: {s(v.model)}</span>}
              {s(v.cceOwner) && <span>CCE: {s(v.cceOwner)}</span>}
              {normalizeSalesperson(s(v.salesman)) && <span>Sales: {displaySalesperson(s(v.salesman))}</span>}
            </div>
            <div className="pt-1">
              <DispatchCell
                vehicleNumber={s(v.vehicleNumber)}
                vehicleModel={s(v.model)}
                customerName={s(v.customerName)}
                cceOwner={s(v.cceOwner)}
                mode={dispatchMode}
              />
            </div>
            {expandedId === v.id && (
              <div
                className="pt-3 space-y-4"
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                role="presentation"
              >
                {/* Operations */}
                <div className="rounded-lg border border-neutral-200 overflow-hidden">
                  <div className="bg-neutral-50 px-3 py-1.5 border-b border-neutral-200">
                    <h4 className="text-xs font-semibold text-ink">Operations</h4>
                  </div>
                  <div className="px-3 py-2 grid grid-cols-2 gap-2">
                    <div><span className="text-xs text-neutral-500">Workshop</span><div className="mt-0.5"><EditCell value={s(v.workshop)} rowId={v.id} field="workshop" onSave={handleSave} disabled={!canEdit('workshop')} /></div></div>
                    <div><span className="text-xs text-neutral-500">Accident To</span><div className="mt-0.5"><EditCell value={s(v.accidentTo)} rowId={v.id} field="accidentTo" onSave={handleSave} /></div></div>
                    <div><span className="text-xs text-neutral-500">Towing Vendor</span><div className="mt-0.5"><EditCell value={s(v.towingVendor)} rowId={v.id} field="towingVendor" onSave={handleSave} /></div></div>
                    <div><span className="text-xs text-neutral-500">Tow Phone</span><div className="mt-0.5"><EditCell value={s(v.towPhone)} rowId={v.id} field="towPhone" onSave={handleSave} /></div></div>
                  </div>
                </div>
                {/* Servicing */}
                <div className="rounded-lg border border-neutral-200 overflow-hidden">
                  <div className="bg-neutral-50 px-3 py-1.5 border-b border-neutral-200">
                    <h4 className="text-xs font-semibold text-ink">Servicing</h4>
                  </div>
                  <div className="px-3 py-2 space-y-2">
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <LastServicingField v={v} />
                      <InfoCell label="Next SVC" value={s(v.nextServicingDate)} />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div><span className="text-xs text-neutral-500">App Booked</span><div className="mt-0.5"><EditCell value={s(v.servicingAppBooked)} rowId={v.id} field="servicingAppBooked" onSave={handleSave} disabled={!canEdit('servicingAppBooked')} /></div></div>
                      <div><span className="text-xs text-neutral-500">FMP</span><div className="mt-0.5"><EditCell value={s(v.dpsFmp)} rowId={v.id} field="dpsFmp" onSave={handleSave} disabled={!canEdit('dpsFmp')} /></div></div>
                    </div>
                  </div>
                </div>
                {/* Remarks */}
                <div className="rounded-lg border border-neutral-200 overflow-hidden">
                  <div className="bg-neutral-50 px-3 py-1.5 border-b border-neutral-200">
                    <h4 className="text-xs font-semibold text-ink">Remarks</h4>
                  </div>
                  <div className="px-3 py-2 space-y-2">
                    <div><span className="text-xs text-neutral-500 block mb-1">Warranty</span><EditArea value={s(v.warrantyRemarks)} rowId={v.id} field="warrantyRemarks" onSave={handleSave} disabled={!canEdit('warrantyRemarks')} /></div>
                    <div><span className="text-xs text-neutral-500 block mb-1">User Remarks</span><EditArea value={s(v.userRemarks)} rowId={v.id} field="userRemarks" onSave={handleSave} disabled={!canEdit('userRemarks')} /></div>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
