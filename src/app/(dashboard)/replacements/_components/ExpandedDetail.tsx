'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { formatDate } from '@/lib/utils';
import { toast } from '@/components/ui/Toast';
import ChainChip from '@/components/replacements/ChainChip';
import CoverLoadChip from '@/components/replacements/CoverLoadChip';
import OpenCoversList from '@/components/replacements/OpenCoversList';
import type { ChainSummary, CoverLoad } from '@/lib/replacementChain';
import { poolStatusPill } from '@/components/replacements/poolStatus';
import { MoveMenu, StandbyVehButton } from '@/components/vehicle-availability/MoveAndStandby';
import { usePoolCategories } from '@/hooks/usePoolCategories';
import { agingClass } from '../../_lib/agingClass';
import { EditArea, EditCell, EditDate } from './PoolEditCells';
import { NO_ACTION_TITLE, NO_EDIT_TITLE, s, type ReplacementVehicle } from './poolTypes';

function WashVehicleCheckbox({ vehicleNumber }: { vehicleNumber: string }) {
  const queryClient = useQueryClient();
  const [sent, setSent] = useState(false);

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/wash-jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vehicleNumber,
          washVendor: 'TBA',
          notes: 'Queued from Replacement Pool',
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Failed to queue wash job');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to queue wash job');
      return json.data;
    },
    onSuccess: () => {
      setSent(true);
      queryClient.invalidateQueries({ queryKey: ['wash-jobs'] });
      toast.success(`${vehicleNumber} queued for wash`);
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-neutral-700" title="Create wash job under Wash Jobs module">
      <input
        type="checkbox"
        checked={sent}
        disabled={mutation.isPending || sent}
        onChange={() => {
          if (!sent && !mutation.isPending) mutation.mutate();
        }}
        className="size-4 rounded border-neutral-300 text-[var(--color-primary)] focus:ring-[var(--color-primary)]/40"
      />
      <span className={sent ? 'font-semibold text-[var(--color-primary-dark)]' : ''}>
        {mutation.isPending ? 'Queuing…' : sent ? 'Queued for wash' : 'Wash Vehicle'}
      </span>
    </label>
  );
}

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
      <span className="label-section text-neutral-400">{label}</span>
      <div className="mt-0.5 text-xs text-neutral-700 min-w-0 break-words">{children}</div>
    </div>
  );
}

/** Shared expanded-detail body — reused across mobile card, md table, lg table. */
/** Category picker — moves a pool vehicle between category bands (writes `category`). */
function CategorySelect({ v, onSave, disabled = false }: { v: ReplacementVehicle; onSave: (id: string, key: string, val: string) => void; disabled?: boolean }) {
  const { data: categories } = usePoolCategories();
  const current = s(v.category);
  const names = (categories ?? []).map((c) => c.name);
  const options = current && !names.includes(current) ? [current, ...names] : names;
  return (
    <select
      value={current}
      aria-label="Category"
      disabled={disabled}
      title={disabled ? NO_EDIT_TITLE : undefined}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => { if (e.target.value !== current) onSave(v.id, 'category', e.target.value); }}
      className={`h-7 w-full max-w-[14rem] rounded-lg border border-neutral-200 bg-surface-raised px-2 text-xs font-medium text-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/40 ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
    >
      <option value="">Unallocated</option>
      {options.map((c) => <option key={c} value={c}>{c}</option>)}
    </select>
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
      <div className="mt-4 pt-3 border-t border-neutral-100">
        <div className="flex items-center justify-between gap-2">
          <span className="flex flex-wrap items-center gap-2">
            <span className="label-section text-neutral-400">Replacement &amp; Rental</span>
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
              className="interactive rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--status-warning-fg)] hover:bg-[var(--status-warning-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-[var(--status-warning-border)]"
            >
              Swap replacement
            </button>
          )}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 sm:gap-x-6 gap-y-3 mt-2">
          <FieldRow label="Reason"><EditCell value={s(v.replacementReason)} field="replacementReason" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('replacementReason')} /></FieldRow>
          <FieldRow label="Reservation Date"><span className="text-xs">{v.reservationDate ? formatDate(v.reservationDate) : '—'}</span></FieldRow>
          <FieldRow label="Test Drive Date"><EditDate value={v.testDriveDate} field="testDriveDate" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('testDriveDate')} /></FieldRow>
          <FieldRow label="Roll-out Date"><span className="text-xs">{v.rollOutDate ? formatDate(v.rollOutDate) : '—'}</span></FieldRow>
          <FieldRow label="Wash"><WashVehicleCheckbox vehicleNumber={v.vehicle} /></FieldRow>
          <FieldRow label="Rental (Short Term)"><EditCell value={s(v.rentalPeriodSt)} field="rentalPeriodSt" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('rentalPeriodSt')} /></FieldRow>
          <FieldRow label="Rental (Long Term)"><EditCell value={s(v.rentalPeriodLt)} field="rentalPeriodLt" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('rentalPeriodLt')} /></FieldRow>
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

export default function ExpandedDetail({ v, onSave, onSwap, canEdit, canAssign = true, chainSummary, load, onReleaseRoot }: ExpandedDetailProps) {
  return (
    <div className="border-t border-neutral-200 bg-surface-raised px-4 py-4 sm:px-6 sm:py-5">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-4 pb-3 border-b border-neutral-100">
        <span className="text-sm font-bold text-ink">{v.vehicle}</span>
        <span className="text-xs text-neutral-500 truncate max-w-full">{s(v.makeModel)}</span>
        {v.colour && (
          <>
            <span className="text-xs text-neutral-400 hidden sm:inline">|</span>
            <span className="text-xs text-neutral-500">{s(v.colour)}</span>
          </>
        )}
        <span className={`sm:ml-auto inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${poolStatusPill(v.status)}`}>{v.status}</span>
      </div>

      {/* Remarks (prominent) */}
      <div className="mb-4 p-3 rounded-lg bg-neutral-50 border border-neutral-100">
        <span className="label-section text-neutral-400">Remarks</span>
        <div className="mt-1">
          <EditArea value={s(v.remarks)} field="remarks" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('remarks')} />
        </div>
      </div>

      {/* Detail grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 sm:gap-x-6 gap-y-3">
        <FieldRow label="Category"><CategorySelect v={v} onSave={onSave} disabled={!canEdit('category')} /></FieldRow>
        <FieldRow label="Allocation"><span className="text-xs">{s(v.allocation) || '—'}</span></FieldRow>
        <FieldRow label="OBU Unit"><span className="text-xs">{s(v.obuUnit) || '—'}</span></FieldRow>
        <FieldRow label="Colour"><span className="text-xs">{s(v.colour) || '—'}</span></FieldRow>
        <FieldRow label="VEP Install"><span className="text-xs">{s(v.vepInstall) || '—'}</span></FieldRow>
        <FieldRow label="Date Out"><EditDate value={v.dateOut} field="dateOut" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('dateOut')} /></FieldRow>
        <FieldRow label="Days Out">
          {v.daysOut != null ? (
            <span className={`text-xs font-semibold ${agingClass(v.daysOut)}`}>{v.daysOut} days</span>
          ) : <span className="text-xs">-</span>}
        </FieldRow>
        <FieldRow label="Ready to Return"><span className="text-xs">{v.dateReadyToReturn ? formatDate(v.dateReadyToReturn) : '—'}</span></FieldRow>
        <FieldRow label="Car Park"><EditCell value={s(v.carParkLocation)} field="carParkLocation" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('carParkLocation')} /></FieldRow>
        <FieldRow label="Car Park (Driver)"><EditCell value={s(v.carParkDriver)} field="carParkDriver" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('carParkDriver')} /></FieldRow>
        <FieldRow label="In-Car Camera"><EditCell value={s(v.inCarCamera)} field="inCarCamera" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('inCarCamera')} /></FieldRow>
        <FieldRow label="Ownership"><EditCell value={s(v.ownership)} field="ownership" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('ownership')} /></FieldRow>
        <FieldRow label="Mileage"><EditCell value={s(v.mileage)} field="mileage" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('mileage')} /></FieldRow>
        <FieldRow label="Location"><EditCell value={s(v.location)} field="location" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('location')} /></FieldRow>
        <FieldRow label="Customer"><EditCell value={s(v.customer)} field="customer" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('customer')} /></FieldRow>
        <FieldRow label="LE"><EditCell value={s(v.le)} field="le" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('le')} /></FieldRow>
        <FieldRow label="New Remarks"><EditCell value={s(v.newRemarks)} field="newRemarks" id={v.id} onSave={onSave} variant="box" disabled={!canEdit('newRemarks')} /></FieldRow>
      </div>

      <ReplacementRentalSection v={v} onSave={onSave} onSwap={onSwap} canEdit={canEdit} canAssign={canAssign} chainSummary={chainSummary} load={load} onReleaseRoot={onReleaseRoot} />
    </div>
  );
}
