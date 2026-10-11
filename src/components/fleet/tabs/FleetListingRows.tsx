'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { PLATE_COL, PlateCell, TD, TH, TruncCell, visibleColumns } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import CceText from '@/components/fleet/CceText';
import { cceLabel, cleanCce } from '@/components/fleet/cceDisplay';
import DispatchCell from '@/components/fleet/DispatchCell';
import { displaySalesperson, normalizeSalesperson } from '@/lib/salesperson';
import FleetDetailBody from './FleetDetailBody';
import { EditArea, EditCell, InfoCell } from './FleetInlineEditors';
import LastServicingField from './LastServicingField';
import { BELOW_WIDE, FLEET_COLUMNS, type FleetColumn } from './fleetListingColumns';
import { s, servicingBadge, vehicleTypeTone } from './fleetListing.helpers';
import type { FleetSaveFn, FleetVehicle } from './fleetListingTypes';

export type SortDir = 'asc' | 'desc';

// Sortable column header — click to toggle asc/desc.
function SortableTh({ label, columnKey, sortKey, sortDir, onSort, className }: {
  label: string; columnKey: string; sortKey: string; sortDir: SortDir;
  onSort: (key: string) => void; className?: string;
}) {
  const active = sortKey === columnKey;
  return (
    <th className={cn('label-th p-0 text-left', className)} aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button
        type="button"
        onClick={() => onSort(columnKey)}
        className="interactive flex w-full items-center gap-1 whitespace-nowrap px-3 py-2 text-left hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        aria-label={`Sort by ${label}`}
      >
        {label}
        <span aria-hidden className={cn('text-xs leading-none', active ? 'text-amber-600' : 'text-neutral-300')}>
          {active ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}
        </span>
      </button>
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

interface DesktopTableProps extends RowsProps {
  sortKey: string;
  sortDir: SortDir;
  onSort: (key: string) => void;
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg className={cn('size-3 shrink-0 text-neutral-400 transition-transform', open && 'rotate-90')} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
    </svg>
  );
}

/** Caps for the long text cells: tight below xl, roomier as the card widens. */
const TEXT_CAP = 'max-w-[8rem] xl:max-w-[11rem] 2xl:max-w-[16rem]';

function VehicleCell({ v, open }: { v: FleetVehicle; open: boolean }) {
  return (
    <>
      {/* Wraps the type badge under the plate when the column is narrow. */}
      <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <span className="flex items-center gap-1.5">
          <Chevron open={open} />
          <PlateCell plate={s(v.vehicleNumber)} className="font-semibold" />
        </span>
        {s(v.vehicleType) && <StatusBadge tone={vehicleTypeTone(s(v.vehicleType))} size="sm">{s(v.vehicleType)}</StatusBadge>}
      </span>
      {s(v.model) && <TruncCell text={s(v.model)} className={cn(BELOW_WIDE, 'mt-0.5 max-w-[8rem] pl-[18px] text-xs text-neutral-500 xl:max-w-[11rem]')} />}
    </>
  );
}

/** Customer, with the salesperson stacked beneath it below 2xl. */
function CustomerCell({ v }: { v: FleetVehicle }) {
  const sales = displaySalesperson(s(v.salesman));
  return (
    <>
      <TruncCell text={s(v.customerName)} className={TEXT_CAP} />
      {normalizeSalesperson(s(v.salesman)) && <TruncCell text={`Sales: ${sales}`} className={cn(BELOW_WIDE, TEXT_CAP, 'text-xs text-neutral-500')} />}
    </>
  );
}

/** CCE, with the backup CCE stacked beneath it below 2xl. */
function CceCell({ v }: { v: FleetVehicle }) {
  const backup = cleanCce(v.backupCce);
  return (
    <>
      <CceText value={v.cceOwner} className={TEXT_CAP} />
      {backup && <TruncCell text={`Backup: ${backup}`} className={cn(BELOW_WIDE, TEXT_CAP, 'text-xs font-normal text-neutral-500')} />}
    </>
  );
}

function ServicingCell({ v }: { v: FleetVehicle }) {
  const badge = servicingBadge(s(v.servicingOverdue));
  return badge ? <StatusBadge tone={badge.tone} size="sm">{badge.text}</StatusBadge> : <span className="text-neutral-300">—</span>;
}

function DispatchFor({ v, mode }: { v: FleetVehicle; mode: 'fleet' | 'idle' }) {
  return <DispatchCell vehicleNumber={s(v.vehicleNumber)} vehicleModel={s(v.model)} customerName={s(v.customerName)} cceOwner={s(v.cceOwner)} mode={mode} />;
}

/** One desktop cell, by column key. */
function FleetCell({ col, v, open, dispatchMode }: { col: FleetColumn; v: FleetVehicle; open: boolean; dispatchMode: 'fleet' | 'idle' }) {
  switch (col.key) {
    case 'vehicle': return <td className={cn(TD, PLATE_COL)}><VehicleCell v={v} open={open} /></td>;
    case 'customer': return <td className={cn(TD, 'text-neutral-700')}><CustomerCell v={v} /></td>;
    case 'model': return <td className={cn(TD, col.className, 'text-neutral-700')}><TruncCell text={s(v.model)} /></td>;
    case 'cce': return <td className={cn(TD, 'font-medium text-neutral-700')}><CceCell v={v} /></td>;
    case 'backup': return <td className={cn(TD, col.className, 'text-neutral-600')}><CceText value={v.backupCce} emptyLabel="—" /></td>;
    case 'salesperson': return <td className={cn(TD, col.className, 'whitespace-nowrap text-neutral-600')}>{displaySalesperson(s(v.salesman))}</td>;
    case 'servicing': return <td className={TD}><ServicingCell v={v} /></td>;
    case 'dispatch': return <td className={TD} onClick={(e) => e.stopPropagation()}><DispatchFor v={v} mode={dispatchMode} /></td>;
  }
}

function FleetRow({ v, cols, isExpanded, onExpand, handleSave, canEdit, dispatchMode }: Omit<RowsProps, 'vehicles' | 'expandedId'> & { v: FleetVehicle; cols: FleetColumn[]; isExpanded: boolean }) {
  const toggle = () => onExpand(isExpanded ? null : v.id);
  return (
    <>
      <tr
        className={cn('cursor-pointer transition-colors', isExpanded ? 'bg-amber-50/40' : 'hover:bg-amber-50/30')}
        tabIndex={0}
        aria-expanded={isExpanded}
        onClick={toggle}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
        }}
      >
        {cols.map((col) => <FleetCell key={col.key} col={col} v={v} open={isExpanded} dispatchMode={dispatchMode} />)}
      </tr>
      {isExpanded && (
        <tr>
          <td colSpan={cols.length} className="p-0" onClick={(e) => e.stopPropagation()}>
            <FleetDetailBody v={v} svcBadge={servicingBadge(s(v.servicingOverdue))} handleSave={handleSave} canEdit={canEdit} />
          </td>
        </tr>
      )}
    </>
  );
}

/** Desktop / tablet table — light header, one line per row, expandable detail. */
export function FleetDesktopTable({ vehicles, expandedId, onExpand, handleSave, canEdit, dispatchMode, sortKey, sortDir, onSort }: DesktopTableProps) {
  const cols = visibleColumns(FLEET_COLUMNS, vehicles);
  return (
    <div className="crm-list-table hidden overflow-x-auto md:block">
      <table className="w-full text-sm">
        <thead>
          <tr>
            {cols.map((col) => col.sortKey
              ? <SortableTh key={col.key} label={col.label} columnKey={col.sortKey} sortKey={sortKey} sortDir={sortDir} onSort={onSort} className={col.key === 'vehicle' ? PLATE_COL : col.className} />
              : <th key={col.key} className={cn(TH, col.className)}>{col.label}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {vehicles.map((v) => (
            <FleetRow key={v.id} v={v} cols={cols} isExpanded={expandedId === v.id} onExpand={onExpand} handleSave={handleSave} canEdit={canEdit} dispatchMode={dispatchMode} />
          ))}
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
                  <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-charcoal">{s(v.vehicleNumber)}</span>
                  {s(v.vehicleType) && <StatusBadge tone={vehicleTypeTone(s(v.vehicleType))} size="sm">{s(v.vehicleType)}</StatusBadge>}
                </span>
                <p className="mt-0.5 truncate text-xs text-neutral-500" title={s(v.customerName)}>{s(v.customerName) || '—'}</p>
              </div>
              {svcBadge && <StatusBadge tone={svcBadge.tone} size="sm" className="shrink-0">{svcBadge.text}</StatusBadge>}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-neutral-500">
              {s(v.model) && <span>Model: {s(v.model)}</span>}
              <span>CCE: {cceLabel(v.cceOwner)}</span>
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
                    <h4 className="text-xs font-semibold text-charcoal">Operations</h4>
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
                    <h4 className="text-xs font-semibold text-charcoal">Servicing</h4>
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
                    <h4 className="text-xs font-semibold text-charcoal">Remarks</h4>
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
