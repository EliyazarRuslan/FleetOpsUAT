'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { useId } from 'react';
import { fmtDate } from '@/lib/format/date';
import ChainChip from '@/components/replacements/ChainChip';
import CoverLoadChip from '@/components/replacements/CoverLoadChip';
import OpenCoversList from '@/components/replacements/OpenCoversList';
import type { ChainSummary, CoverLoad } from '@/lib/replacementChain';
import Select from '@/components/ui/Select';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import { UNCATEGORISED } from '@/components/vehicle-availability/statusVocabulary';
import { poolDaysOutClass } from '@/components/replacements/daysOut';
import { MoveMenu, StandbyVehButton } from '@/components/vehicle-availability/MoveAndStandby';
import { usePoolCategories } from '@/hooks/usePoolCategories';
import { EditArea, EditCell, EditDate } from './PoolEditCells';
import WashVehicleButton from './WashVehicleButton';
import { NO_ACTION_TITLE, NO_EDIT_TITLE, s, type ReplacementVehicle } from './poolTypes';

/** Pool row actions: send to any availability tab, or flag on the Standby view. */
function PoolMoveActions({ v }: { v: ReplacementVehicle }) {
  return (
    <>
      <StandbyVehButton vehicleNo={v.vehicle} source="pool" />
      <MoveMenu context={{ kind: 'pool', id: v.id, vehicleNo: v.vehicle, covering: v.replacementFor }} />
    </>
  );
}

function FieldRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <span className="label-section text-neutral-500">{label}</span>
      <div className="mt-0.5 text-xs text-neutral-700 min-w-0 break-words">{children}</div>
    </div>
  );
}

/** Category picker — moves a pool vehicle between category bands (writes `category`). */
function CategorySelect({ v, onSave, disabled = false }: { v: ReplacementVehicle; onSave: (id: string, key: string, val: string) => void; disabled?: boolean }) {
  const { data: categories } = usePoolCategories();
  const current = s(v.category).trim();
  const names = (categories ?? []).map((c) => c.name);
  const options = current && !names.includes(current) ? [current, ...names] : names;
  return (
    <div className="max-w-[14rem]">
      <Select
        aria-label="Category"
        selectSize="compact"
        value={current}
        disabled={disabled}
        options={[{ value: '', label: UNCATEGORISED }, ...options.map((c) => ({ value: c, label: c }))]}
        onChange={(e) => { if (e.target.value !== current) onSave(v.id, 'category', e.target.value); }}
      />
    </div>
  );
}

/** Customer from the customer master list; an existing name outside the list stays valid. */
function CustomerField({ v, onSave, disabled }: { v: ReplacementVehicle; onSave: (id: string, key: string, val: string) => void; disabled: boolean }) {
  const id = useId();
  const current = s(v.customer);
  if (disabled) return <EditCell value={current} field="customer" id={v.id} onSave={onSave} variant="box" disabled />;
  return (
    <LookupCombobox
      kind="customer"
      id={id}
      aria-label="Customer"
      value={current}
      onChange={(next) => { if (next !== current) onSave(v.id, 'customer', next); }}
    />
  );
}

interface ExpandedDetailProps {
  v: ReplacementVehicle;
  onSave: (id: string, key: string, val: string) => void;
  onSwap?: (rootVehicle: string) => void;
  canEdit: (field: string) => boolean;
  canAssign?: boolean;
  chainSummary?: ChainSummary;
  /** Every root this vehicle is currently out for (multi-root cover). */
  load?: CoverLoad;
  onReleaseRoot?: (vehicle: string, root: string, releasedStatus: string) => void;
}

/** Replacement & Rental band: chain chips, swap, editable rental fields, per-root release. */
function ReplacementRentalSection({ v, onSave, onSwap, canEdit, canAssign = true, chainSummary, load, onReleaseRoot }: ExpandedDetailProps) {
  return (
    <>
      <div className="mt-4 pt-3 border-t border-[var(--color-warm-border)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex flex-wrap items-center gap-2">
            <span className="label-section text-neutral-500">Replacement &amp; rental</span>
            <ChainChip root={s(v.replacementFor)} summary={chainSummary} />
            <CoverLoadChip load={load} />
          </span>
          <span className="flex items-center gap-2">
          <PoolMoveActions v={v} />
          {v.replacementFor && onSwap && (
            <button
              type="button"
              onClick={() => onSwap(v.replacementFor!)}
              disabled={!canEdit('replacementFor') || !canAssign}
              title={!canAssign
                ? NO_ACTION_TITLE
                : canEdit('replacementFor')
                  ? `Assign a different vehicle to cover ${v.replacementFor} — ${v.vehicle} is released automatically`
                  : NO_EDIT_TITLE}
              // flat-allow: button — warning action
              className={`interactive touch-hit rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--status-warning-fg)] hover:bg-[var(--status-warning-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${DISABLED_CONTROL}`}
            >
              Swap replacement
            </button>
          )}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 sm:gap-x-6 gap-y-3 mt-2">
          <FieldRow label="Reason"><EditCell value={s(v.replacementReason)} field="replacementReason" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('replacementReason')} /></FieldRow>
          <FieldRow label="Reservation date"><span className="text-xs">{v.reservationDate ? fmtDate(v.reservationDate) : '—'}</span></FieldRow>
          <FieldRow label="Test drive date"><EditDate value={v.testDriveDate} field="testDriveDate" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('testDriveDate')} /></FieldRow>
          <FieldRow label="Roll-out date"><span className="text-xs">{v.rollOutDate ? fmtDate(v.rollOutDate) : '—'}</span></FieldRow>
          <FieldRow label="Wash"><WashVehicleButton vehicleNumber={v.vehicle} /></FieldRow>
          <FieldRow label="Rental (short term)"><EditCell value={s(v.rentalPeriodSt)} field="rentalPeriodSt" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('rentalPeriodSt')} /></FieldRow>
          <FieldRow label="Rental (long term)"><EditCell value={s(v.rentalPeriodLt)} field="rentalPeriodLt" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('rentalPeriodLt')} /></FieldRow>
        </div>
        {load && load.roots.length > 0 && onReleaseRoot && (
          <OpenCoversList
            load={load}
            canRelease={canEdit('replacementFor') && canAssign}
            onRelease={(root, status) => onReleaseRoot(v.vehicle, root, status)}
          />
        )}
      </div>
    </>
  );
}

/** Row detail body — rendered inside PoolDetailDrawer (never inside the scrolling table). */
export default function ExpandedDetail({ v, onSave, onSwap, canEdit, canAssign = true, chainSummary, load, onReleaseRoot }: ExpandedDetailProps) {
  return (
    <div className="bg-surface-raised px-4 py-4 sm:px-6 sm:py-5">

      {/* Remarks (prominent) */}
      <div className="mb-4 border-b border-[var(--color-warm-border)] pb-4">
        <span className="label-section text-neutral-500">Remarks</span>
        <div className="mt-1">
          <EditArea value={s(v.remarks)} field="remarks" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('remarks')} />
        </div>
      </div>

      {/* Detail grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 sm:gap-x-6 gap-y-3">
        <FieldRow label="Category"><CategorySelect v={v} onSave={onSave} disabled={!canEdit('category')} /></FieldRow>
        <FieldRow label="Allocation"><span className="text-xs">{s(v.allocation) || '—'}</span></FieldRow>
        <FieldRow label="OBU unit"><span className="text-xs">{s(v.obuUnit) || '—'}</span></FieldRow>
        <FieldRow label="Colour"><span className="text-xs">{s(v.colour) || '—'}</span></FieldRow>
        <FieldRow label="ORD"><span className="text-xs tabular-nums">{v.ord ? fmtDate(v.ord) : '—'}</span></FieldRow>
        <FieldRow label="VEP install"><span className="text-xs">{s(v.vepInstall) || '—'}</span></FieldRow>
        <FieldRow label="Date out"><EditDate value={v.dateOut} field="dateOut" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('dateOut')} /></FieldRow>
        <FieldRow label="Days out">
          {v.daysOut != null ? (
            <span className={`text-xs ${poolDaysOutClass(v.daysOut)}`}>{v.daysOut} days</span>
          ) : <span className="text-xs">—</span>}
        </FieldRow>
        <FieldRow label="Ready to return"><span className="text-xs">{v.dateReadyToReturn ? fmtDate(v.dateReadyToReturn) : '—'}</span></FieldRow>
        <FieldRow label="Car park"><EditCell value={s(v.carParkLocation)} field="carParkLocation" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('carParkLocation')} /></FieldRow>
        <FieldRow label="Car park (driver)"><EditCell value={s(v.carParkDriver)} field="carParkDriver" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('carParkDriver')} /></FieldRow>
        <FieldRow label="In-car camera"><EditCell value={s(v.inCarCamera)} field="inCarCamera" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('inCarCamera')} /></FieldRow>
        <FieldRow label="Ownership"><EditCell value={s(v.ownership)} field="ownership" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('ownership')} /></FieldRow>
        <FieldRow label="Mileage"><EditCell value={s(v.mileage)} field="mileage" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('mileage')} /></FieldRow>
        <FieldRow label="Location"><EditCell value={s(v.location)} field="location" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('location')} /></FieldRow>
        <FieldRow label="Customer"><CustomerField v={v} onSave={onSave} disabled={!canEdit('customer')} /></FieldRow>
        <FieldRow label="LE"><EditCell value={s(v.le)} field="le" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('le')} /></FieldRow>
        <FieldRow label="New remarks"><EditCell value={s(v.newRemarks)} field="newRemarks" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('newRemarks')} /></FieldRow>
      </div>

      <ReplacementRentalSection v={v} onSave={onSave} onSwap={onSwap} canEdit={canEdit} canAssign={canAssign} chainSummary={chainSummary} load={load} onReleaseRoot={onReleaseRoot} />
    </div>
  );
}
