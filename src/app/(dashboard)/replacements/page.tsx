'use client';

import { useState, useCallback, useMemo, Fragment, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { formatDate } from '@/lib/utils';
import PageHeader from '@/components/ui/PageHeader';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import Spinner from '@/components/ui/spinner';
import { toast } from '@/components/ui/Toast';
import SaveBar from '@/components/ui/SaveBar';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import ExportButton from '@/components/ui/ExportButton';
import ReplacementHistoryModal from '@/components/replacements/ReplacementHistoryModal';
import CustodySearchModal from '@/components/replacements/CustodySearchModal';
import PoolBoard from '@/components/replacements/PoolBoard';
import ChainChip from '@/components/replacements/ChainChip';
import { useChainSummaries } from '@/hooks/useChainSummaries';
import type { ChainSummary } from '@/lib/replacementChain';
import ViewToggle, { type ModuleView } from '@/components/replacements/ViewToggle';
import { POOL_STATUS_OPTIONS, poolRowTint, poolStatusPill } from '@/components/replacements/poolStatus';
import { agingClass } from '../_lib/agingClass';
import CreateVehicleModal, { type CreateFieldDef } from '@/components/fleet/CreateVehicleModal';
import AssignReplacementModal from '@/app/(dashboard)/command-center/_components/AssignReplacementModal';
import AvailabilityRegister from '@/components/vehicle-availability/AvailabilityRegister';
import { MoveMenu, StandbyVehButton } from '@/components/vehicle-availability/MoveAndStandby';
import StandbyVehicleTab from '@/components/vehicle-availability/StandbyVehicleTab';
import CollapseAllButton from '@/components/vehicle-availability/CollapseAllButton';
import { useCollapsedGroups } from '@/hooks/useCollapsedGroups';
import { usePoolCategories } from '@/hooks/usePoolCategories';
import { usePoolCategoryOrder } from '@/hooks/usePoolCategoryOrder';
import { AVAILABILITY_TABS } from '@/lib/availabilityStatus';
import { isTabKey } from '@/components/vehicle-availability/types';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useEditableFields } from '@/hooks/useEditableFields';
import { useModulePermissions } from '@/hooks/useModulePermissions';

/** Shared tooltip for a field the current role cannot edit. */
const NO_EDIT_TITLE = 'Your role has no edit permission for this field';
const NO_ACTION_TITLE = 'Not permitted for your role';

interface ReplacementVehicle {
  id: string;
  allocation: string | null;
  category: string | null;
  obuUnit: string | null;
  vehicle: string;
  makeModel: string | null;
  colour: string | null;
  ord: string | null;
  status: string;
  newRemarks: string | null;
  vepInstall: string | null;
  dateOut: string | null;
  daysOut: number | null;
  dateReadyToReturn: string | null;
  remarks: string | null;
  carParkLocation: string | null;
  carParkDriver: string | null;
  inCarCamera: string | null;
  ownership: string | null;
  mileage: number | null;
  location: string | null;
  replacementReason: string | null;
  le: string | null;
  customer: string | null;
  reservationDate: string | null;
  testDriveDate: string | null;
  rollOutDate: string | null;
  rentalPeriodSt: string | null;
  rentalPeriodLt: string | null;
  replacementFor: string | null;
}

interface Stats {
  total: number;
  available: number;
  replacementOut: number;
  workshop: number;
  reserved: number;
  shortTerm: number;
}

// Status vocabulary + tone classes live in a shared module so the Table view
// (below) and the Board view (PoolBoard) stay in sync. Pills and row washes are
// both derived from POOL_STATUS_TONE there — no second palette here.
const STATUS_OPTIONS = POOL_STATUS_OPTIONS;

// "New Vehicle" modal fields — POST /api/fleet/replacements contract.
const CREATE_FIELDS: CreateFieldDef[] = [
  { key: 'vehicle', label: 'Vehicle No', required: true },
  { key: 'makeModel', label: 'Make & Model' },
  { key: 'colour', label: 'Colour' },
  { key: 'status', label: 'Status', type: 'select', options: STATUS_OPTIONS.map((opt) => ({ value: opt, label: opt })) },
  { key: 'ownership', label: 'Ownership' },
  { key: 'location', label: 'Location' },
  { key: 'carParkLocation', label: 'Car Park Location' },
  { key: 'mileage', label: 'Mileage', type: 'number' },
  { key: 'customer', label: 'Customer' },
  { key: 'le', label: 'LE' },
  { key: 'remarks', label: 'Remarks' },
];

function s(v: unknown): string { return v != null ? String(v) : ''; }

// ── Column sorting ───────────────────────────────────────────────────────────

type SortKey =
  | 'allocation' | 'obuUnit' | 'vehicle' | 'makeModel' | 'colour' | 'ord' | 'status'
  | 'newRemarks' | 'vepInstall' | 'dateOut' | 'daysOut' | 'dateReadyToReturn'
  | 'remarks' | 'carParkLocation' | 'carParkDriver' | 'location'
  | 'replacementFor' | 'customer';

interface SortState { key: SortKey; dir: 1 | -1 }

/** Nulls/empties always sort last regardless of direction. */
function compareVehicles(a: ReplacementVehicle, b: ReplacementVehicle, { key, dir }: SortState): number {
  const av = a[key];
  const bv = b[key];
  const aEmpty = av == null || av === '';
  const bEmpty = bv == null || bv === '';
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;
  if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
  return String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' }) * dir;
}

function SortableTh({
  label, sortKey, sort, onSort, className = '',
}: {
  label: string;
  sortKey: SortKey;
  sort: SortState | null;
  onSort: (key: SortKey) => void;
  className?: string;
}) {
  const active = sort?.key === sortKey;
  return (
    <th
      className={`px-3 py-2.5 label-th ${className}`}
      aria-sort={active ? (sort!.dir === 1 ? 'ascending' : 'descending') : undefined}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`group inline-flex items-center gap-1 uppercase transition-colors hover:text-charcoal ${active ? 'text-charcoal' : ''}`}
        title={`Sort by ${label}`}
      >
        <span className="text-left">{label}</span>
        <span
          aria-hidden
          className={`text-[9px] leading-none transition-opacity ${active ? 'opacity-100' : 'opacity-0 group-hover:opacity-40'}`}
        >
          {active && sort!.dir === -1 ? '▼' : '▲'}
        </span>
      </button>
    </th>
  );
}

/** Coerce a stored date value to a `yyyy-mm-dd` string for `<input type="date">`. */
function toDateInputValue(v: string | null): string {
  if (!v) return '';
  const d = new Date(v);
  return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

function EditCell({ value, field, id, onSave, disabled = false, variant = 'inline' }: { value: string; field: string; id: string; onSave: (id: string, key: string, val: string) => void; disabled?: boolean; variant?: 'inline' | 'box' }) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (editing) return <input .../>` branches the JSX
  const [editing, setEditing] = useState(false);
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft; reset from prop on edit-mode entry and Escape
  const [draft, setDraft] = useState(value);

  if (disabled) {
    return (
      <span
        aria-label={`${field} (read-only)`}
        title={NO_EDIT_TITLE}
        className={variant === 'box'
          ? 'flex min-h-8 w-full cursor-not-allowed items-center rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-left text-xs text-neutral-500'
          : 'cursor-not-allowed rounded px-1 -mx-1 min-h-[20px] inline-block truncate max-w-full text-left text-neutral-500'}
      >
        {value || <span className="text-neutral-300">-</span>}
      </span>
    );
  }

  if (editing) {
    return (
      <input
        ref={(el) => { el?.focus(); }}
        aria-label={`Edit ${field}`}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== value) onSave(id, field, draft); setEditing(false); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { if (draft !== value) onSave(id, field, draft); setEditing(false); } if (e.key === 'Escape') { setDraft(value); setEditing(false); } }}
        className={variant === 'box'
          ? 'min-h-8 w-full rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs focus:border-charcoal focus:outline-none'
          : 'h-6 w-full rounded border border-neutral-300 bg-white px-1.5 text-xs focus:border-charcoal focus:outline-none'}
      />
    );
  }
  return (
    <button
      type="button"
      className={variant === 'box'
        ? 'interactive flex min-h-8 w-full cursor-pointer items-center rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-left text-xs hover:border-charcoal'
        : 'cursor-pointer hover:bg-neutral-100 rounded px-1 -mx-1 min-h-[20px] inline-block truncate max-w-full text-left bg-transparent border-0'}
      onClick={() => setEditing(true)}
      title="Click to edit"
    >
      {value || <span className="text-neutral-300">-</span>}
    </button>
  );
}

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

function EditDate({ value, field, id, onSave, disabled = false, variant = 'inline' }: { value: string | null; field: string; id: string; onSave: (id: string, key: string, val: string) => void; disabled?: boolean; variant?: 'inline' | 'box' }) {
  const toISO = toDateInputValue;
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (editing) return <input type="date" .../>` branches the JSX
  const [editing, setEditing] = useState(false);
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft; reset from prop on edit-mode entry and Escape
  const [draft, setDraft] = useState(() => toISO(value));

  if (disabled) {
    return (
      <span
        aria-label={`${field} (read-only)`}
        title={NO_EDIT_TITLE}
        className={variant === 'box'
          ? 'flex min-h-8 w-full cursor-not-allowed items-center rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-left text-xs text-neutral-500'
          : 'cursor-not-allowed rounded px-1 -mx-1 min-h-[20px] inline-block truncate max-w-full text-left text-neutral-500'}
      >
        {value ? formatDate(value) : <span className="text-neutral-300">-</span>}
      </span>
    );
  }

  if (editing) {
    return (
      <input
        type="date"
        ref={(el) => { el?.focus(); }}
        aria-label={`Edit ${field}`}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== toISO(value)) onSave(id, field, draft); setEditing(false); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { if (draft !== toISO(value)) onSave(id, field, draft); setEditing(false); } if (e.key === 'Escape') { setDraft(toISO(value)); setEditing(false); } }}
        className={variant === 'box'
          ? 'min-h-8 w-full rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs focus:border-charcoal focus:outline-none'
          : 'h-6 w-full rounded border border-neutral-300 bg-white px-1.5 text-xs focus:border-charcoal focus:outline-none'}
      />
    );
  }
  return (
    <button
      type="button"
      className={variant === 'box'
        ? 'interactive flex min-h-8 w-full cursor-pointer items-center rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-left text-xs hover:border-charcoal'
        : 'cursor-pointer hover:bg-neutral-100 rounded px-1 -mx-1 min-h-[20px] inline-block truncate max-w-full text-left bg-transparent border-0'}
      onClick={() => { setDraft(toISO(value)); setEditing(true); }}
      title="Click to edit date"
    >
      {value ? formatDate(value) : <span className="text-neutral-300">-</span>}
    </button>
  );
}

function EditArea({ value, field, id, onSave, disabled = false, variant = 'inline' }: { value: string; field: string; id: string; onSave: (id: string, key: string, val: string) => void; disabled?: boolean; variant?: 'inline' | 'box' }) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (editing) return <textarea .../>` branches the JSX
  const [editing, setEditing] = useState(false);
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft; reset from prop on edit-mode entry and Escape
  const [draft, setDraft] = useState(value);

  if (disabled) {
    return (
      <span
        aria-label={`${field} (read-only)`}
        title={NO_EDIT_TITLE}
        className={variant === 'box'
          ? 'block min-h-[3.25rem] w-full cursor-not-allowed whitespace-pre-wrap break-words rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1.5 text-left text-xs text-neutral-500'
          : 'block w-full cursor-not-allowed rounded px-1 -mx-1 text-xs text-neutral-500 whitespace-pre-wrap text-left'}
      >
        {value || <span className="text-neutral-300">-</span>}
      </span>
    );
  }

  if (editing) {
    return (
      <textarea
        ref={(el) => { el?.focus(); }}
        aria-label={`Edit ${field}`}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== value) onSave(id, field, draft); setEditing(false); }}
        onKeyDown={(e) => { if (e.key === 'Escape') { setDraft(value); setEditing(false); } }}
        className={variant === 'box'
          ? 'w-full min-h-[3.25rem] resize-y rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs focus:border-charcoal focus:outline-none'
          : 'w-full rounded border border-neutral-300 bg-white px-2 py-1.5 text-xs focus:border-charcoal focus:outline-none min-h-[60px] resize-y'}
      />
    );
  }
  return (
    <button
      type="button"
      className={variant === 'box'
        ? 'interactive block min-h-[3.25rem] w-full whitespace-pre-wrap break-words rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-left text-xs text-neutral-700 hover:border-charcoal'
        : 'cursor-pointer hover:bg-neutral-100 rounded px-1 -mx-1 text-xs text-neutral-700 whitespace-pre-wrap text-left bg-transparent border-0 w-full'}
      onClick={() => setEditing(true)}
      title="Click to edit"
    >
      {value || <span className="text-neutral-300">-</span>}
    </button>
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
      className={`h-7 w-full max-w-[14rem] rounded-lg border border-neutral-200 bg-white px-2 text-xs font-medium text-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
    >
      <option value="">Unallocated</option>
      {options.map((c) => <option key={c} value={c}>{c}</option>)}
    </select>
  );
}

function ExpandedDetail({ v, onSave, onSwap, canEdit, canAssign = true, chainSummary }: { v: ReplacementVehicle; onSave: (id: string, key: string, val: string) => void; onSwap?: (rootVehicle: string) => void; canEdit: (field: string) => boolean; canAssign?: boolean; chainSummary?: ChainSummary }) {
  return (
    <div className="border-t border-neutral-200 bg-white px-4 py-4 sm:px-6 sm:py-5">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-4 pb-3 border-b border-neutral-100">
        <span className="text-sm font-bold text-charcoal">{v.vehicle}</span>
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
        <FieldRow label="Return Date"><span className="text-xs">{v.dateReadyToReturn ? formatDate(v.dateReadyToReturn) : '—'}</span></FieldRow>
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

      {/* Replacement / Rental details */}
      <div className="mt-4 pt-3 border-t border-neutral-100">
        <div className="flex items-center justify-between gap-2">
          <span className="flex flex-wrap items-center gap-2">
            <span className="label-section text-neutral-400">Replacement &amp; Rental</span>
            <ChainChip root={s(v.replacementFor)} summary={chainSummary} />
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
              className="interactive rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-amber-50"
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
      </div>
    </div>
  );
}

/** Client-side pagination controls — mirrors the GenericFleetTab footer. */
function PaginationBar({
  page, totalPages, pageSize, totalCount, onPrev, onNext,
}: {
  page: number;
  totalPages: number;
  pageSize: number;
  totalCount: number;
  onPrev: () => void;
  onNext: () => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-between border-t border-neutral-100 px-4 py-2">
      <p className="text-xs text-neutral-500">
        {((page - 1) * pageSize) + 1}–{Math.min(page * pageSize, totalCount)} of {totalCount.toLocaleString()}
      </p>
      <div className="flex items-center gap-2">
        <button type="button" onClick={onPrev} disabled={page === 1} className="interactive rounded-lg border border-neutral-200 px-3 py-1 text-xs font-medium disabled:opacity-40 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal">Prev</button>
        <span className="text-xs text-neutral-500">{page}/{totalPages}</span>
        <button type="button" onClick={onNext} disabled={page >= totalPages} className="interactive rounded-lg border border-neutral-200 px-3 py-1 text-xs font-medium disabled:opacity-40 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal">Next</button>
      </div>
    </div>
  );
}

/** Skeleton for the vehicles list — used across mobile/table viewports. */
function LoadingSkeleton() {
  return (
    <output className="block" aria-busy="true" aria-label="Loading replacements">
      {/* Desktop skeleton */}
      <div className="hidden md:block p-4 space-y-3">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4">
            <Skeleton className="h-4 w-20 rounded" />
            <Skeleton className="h-4 w-24 rounded" />
            <Skeleton className="h-4 flex-1 rounded" />
            <Skeleton className="h-4 w-24 rounded" />
            <Skeleton className="h-4 w-12 rounded" />
            <Skeleton className="h-4 w-24 rounded" />
          </div>
        ))}
      </div>
      {/* Mobile skeleton */}
      <div className="md:hidden divide-y divide-neutral-100">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="p-4 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <Skeleton className="h-4 w-24 rounded" />
              <Skeleton className="h-4 w-20 rounded" />
            </div>
            <Skeleton className="h-3 w-40 rounded" />
            <Skeleton className="h-3 w-28 rounded" />
            <Skeleton className="h-9 w-full rounded-xl mt-2" />
          </div>
        ))}
      </div>
    </output>
  );
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- replacement pool page; helper subcomponents (cards, EmptyState) already extracted, parent owns shared pool data + URL state
function ReplacementPoolPageInner({ view }: { view: ModuleView }) {
  // Web API method bindings (URLSearchParams.get / router.replace) require `this`;
  // destructuring would throw "Illegal invocation" at runtime.
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.replace needs `this` bound
  const router = useRouter();
  const assignVehicle = searchParams.get('assign');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [custodyOpen, setCustodyOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  // Swap flow: assign a new cover for the contract vehicle this row covers.
  const [swapFor, setSwapFor] = useState<string | null>(null);
  const queryClient = useQueryClient();

  // Field-level edit grants for this module. null = loading/unknown → treat as
  // editable (the server enforces regardless); a Set greys fields the role lacks.
  const editableFields = useEditableFields('vehicle-availability');
  const canEdit = useCallback(
    (field: string) => editableFields === null || editableFields.has(field),
    [editableFields],
  );
  const { canCreate, canDo } = useModulePermissions('vehicle-availability');
  const canAssign = canDo('assign-replacement');

  const { data, isLoading, isError, refetch } = useQuery<{ success: boolean; data: ReplacementVehicle[]; stats: Stats }>({
    queryKey: ['replacements', statusFilter, search],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (search) params.set('q', search);
      const res = await fetch(`/api/fleet/replacements?${params}`);
      if (!res.ok) throw new Error(`Failed to load replacements (HTTP ${res.status})`);
      return res.json();
    },
  });

  // Inline row edits — staged buffer; persists only on Save (one PATCH per row,
  // all changed fields together). `stage` is aliased to `handleSave` so every
  // existing `onSave={handleSave}` call site stays unchanged.
  const { stage: handleSave, save, discard, isDirty, count, saving } = useStagedEdits({
    queryKey: ['replacements'],
    patchRow: async (id, fields) => {
      const res = await fetch('/api/fleet/replacements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...fields }),
      });
      if (!res.ok) throw new Error('Save failed');
    },
    applyOptimistic: (old, id, field, value) => {
      const d = old as { data: ReplacementVehicle[] } | undefined;
      if (!d) return old;
      return { ...d, data: d.data.map((v) => (v.id === id ? { ...v, [field]: value } : v)) };
    },
  });

  useUnsavedGuard(isDirty);

  // Assign flow is a distinct, immediate write (not part of the staged buffer):
  // it derives `replacementFor` then redirects, so it keeps its own mutation.
  const assignMutation = useMutation({
    mutationFn: async ({ id, key, value }: { id: string; key: string; value: string }) => {
      const res = await fetch('/api/fleet/replacements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, [key]: value }),
      });
      if (!res.ok) throw new Error('Save failed');
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['replacements'] }),
  });

  const handleAssign = useCallback((poolVehicleId: string) => {
    if (!assignVehicle) return;
    assignMutation.mutate({ id: poolVehicleId, key: 'replacementFor', value: assignVehicle }, {
      onSuccess: () => {
        router.replace('/replacements');
      },
    });
  }, [assignVehicle, assignMutation, router]);

  // Default: Make & Model A→Z within each allocation group. Header clicks
  // cycle asc → desc → off (off = API order) on any column.
  const [sort, setSort] = useState<SortState | null>({ key: 'makeModel', dir: 1 });
  // Client-side pagination — keeps the DOM to one page (~50 rows) of heavy
  // 14-cell rows instead of mounting the entire pool at once. Page is reset to
  // 1 from the same handlers that change the result set (search/status/sort), so
  // a narrowed list never strands the user on an out-of-range page — done in the
  // handlers rather than an effect to avoid cascading-render setState-in-effect.
  // 200/page: the pool is ~70 vehicles, so the allocation-grouped table stays a
  // single page (the bar hides itself) while a pathological pool still paginates.
  const PAGE_SIZE = 200;
  const [page, setPage] = useState(1);
  const handleSort = useCallback((key: SortKey) => {
    setSort((prev) =>
      prev?.key === key
        ? prev.dir === 1 ? { key, dir: -1 } : null // asc → desc → off
        : { key, dir: 1 },
    );
    setPage(1);
  }, []);
  const handleSearchChange = useCallback((value: string) => {
    setSearch(value);
    setPage(1);
  }, []);
  const handleStatusFilterChange = useCallback((value: string) => {
    setStatusFilter(value);
    setPage(1);
  }, []);

  const rawVehicles = data?.data;
  const vehicles = useMemo(() => {
    const list = rawVehicles ?? [];
    if (!sort) return list;
    return list.slice().sort((a, b) => compareVehicles(a, b, sort));
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); compareVehicles is module-scope, memo recomputes on rawVehicles/sort change
  }, [rawVehicles, sort]);
  const stats = data?.stats ?? { total: 0, available: 0, replacementOut: 0, workshop: 0, reserved: 0, shortTerm: 0 };
  const statsLoading = isLoading && !data;

  const totalPages = Math.max(1, Math.ceil(vehicles.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageVehicles = useMemo(
    () => vehicles.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [vehicles, safePage],
  );
  const goPrev = useCallback(() => setPage((p) => Math.max(1, p - 1)), []);
  const goNext = useCallback(() => setPage((p) => p + 1), []);

  // Cover history for the contract vehicles this page covers — one batched
  // read, so every "Replacement For" cell can flag a repeat swap.
  const chainRoots = useMemo(() => pageVehicles.map((v) => v.replacementFor), [pageVehicles]);
  const chains = useChainSummaries(chainRoots);
  const chainFor = useCallback(
    (root: string | null) => (root ? chains.get(root.trim().toUpperCase()) : undefined),
    [chains],
  );

  // Allocation groups (lg table) — mirrors GroupedAvailabilityTable's category
  // bands. Sorting still applies within each group; groups sort by name with
  // Unallocated last.
  const UNALLOCATED = 'Unallocated';
  // Per-user persisted collapse state + category order (each login keeps its own layout).
  const { collapsed: collapsedGroups, toggle: toggleGroup, collapseAll, expandAll } = useCollapsedGroups('pool');
  const { data: poolCategories } = usePoolCategories();
  const { applyOrder: applyCategoryOrder, move: moveCategory } = usePoolCategoryOrder();
  const queryClientPool = useQueryClient();

  const groups = useMemo(() => {
    const map = new Map<string, ReplacementVehicle[]>();
    // Seed managed categories so empty ones still render (drop targets).
    for (const c of poolCategories ?? []) map.set(c.name, []);
    for (const v of pageVehicles) {
      const key = v.category?.trim() || UNALLOCATED;
      const list = map.get(key);
      if (list) list.push(v);
      else map.set(key, [v]);
    }
    // Order by the user's saved category order; Unallocated always last.
    const names = [...map.keys()].filter((n) => n !== UNALLOCATED);
    const ordered = applyCategoryOrder(names);
    if (map.has(UNALLOCATED)) ordered.push(UNALLOCATED);
    return ordered.map((name) => [name, map.get(name) ?? []] as [string, ReplacementVehicle[]]);
  }, [pageVehicles, poolCategories, applyCategoryOrder]);

  const orderedCategoryNames = useMemo(
    () => groups.flatMap(([n]) => (n !== UNALLOCATED ? [n] : [])),
    [groups],
  );

  const managedNames = useMemo(
    () => new Set((poolCategories ?? []).flatMap((c) => (c.managed ? [c.name] : []))),
    [poolCategories],
  );

  const createCategory = useCallback(async () => {
    const name = window.prompt('New Replacement Pool category name:')?.trim();
    if (!name) return;
    const res = await fetch('/api/pool-categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      toast.error((j as { error?: string }).error || 'Create failed');
      return;
    }
    const json = await res.json().catch(() => ({}));
    if (!json.success) { toast.error(json.error || 'Create failed'); return; }
    toast.success(`Category "${name}" created`);
    queryClientPool.invalidateQueries({ queryKey: ['pool-categories'] });
  }, [queryClientPool]);

  // Category pending delete confirmation — ConfirmDialog replaces window.confirm.
  const [pendingCategoryDelete, setPendingCategoryDelete] = useState<{ name: string; count: number } | null>(null);

  const deleteCategory = useCallback(async (name: string) => {
    const res = await fetch(`/api/pool-categories?name=${encodeURIComponent(name)}`, { method: 'DELETE' });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      toast.error((j as { error?: string }).error || 'Delete failed');
      return;
    }
    const json = await res.json().catch(() => ({}));
    if (!json.success) { toast.error(json.error || 'Delete failed'); return; }
    toast.success(`Category "${name}" deleted`);
    queryClientPool.invalidateQueries({ queryKey: ['pool-categories'] });
    queryClientPool.invalidateQueries({ queryKey: ['replacements'] });
  }, [queryClientPool]);

  return (
    <div className="space-y-4 animate-fade-in">
      <SaveBar count={count} saving={saving} onSave={save} onDiscard={discard} />
      <ConfirmDialog
        open={pendingCategoryDelete !== null}
        onClose={() => setPendingCategoryDelete(null)}
        onConfirm={() => {
          if (!pendingCategoryDelete) return;
          void deleteCategory(pendingCategoryDelete.name);
          setPendingCategoryDelete(null);
        }}
        title={`Delete category "${pendingCategoryDelete?.name ?? ''}"?`}
        description={
          (pendingCategoryDelete?.count ?? 0) > 0
            ? `Its ${pendingCategoryDelete?.count} vehicle${pendingCategoryDelete?.count === 1 ? '' : 's'} will move to Unallocated.`
            : 'The category is empty.'
        }
        confirmLabel="Delete"
        variant="danger"
      />
      {/* Assign banner */}
      {assignVehicle && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3">
          <div className="flex items-start sm:items-center gap-2 min-w-0">
            <svg className="size-5 text-amber-600 shrink-0 mt-0.5 sm:mt-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
            <span className="text-sm font-semibold text-amber-800 min-w-0 break-words">
              Assigning replacement for <span className="font-bold">{assignVehicle}</span>
              <span className="hidden sm:inline">; tap a vehicle row to assign</span>
            </span>
          </div>
          <Link href="/replacements" className="text-xs text-amber-600 hover:text-amber-800 font-semibold shrink-0">Cancel</Link>
        </div>
      )}

      {/* Pool toolbar — the shared PageHeader lives on the combined page wrapper. */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="mr-auto text-xs text-neutral-500">
          {statsLoading ? '— vehicles' : isError ? 'Unable to load pool' : `${vehicles.length} vehicles in the pool`}
        </span>
        <Button variant="secondary" size="md" onClick={() => setHistoryOpen(true)}>
          <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          Replacement History
        </Button>
        <Button variant="secondary" size="md" onClick={() => setCustodyOpen(true)}>
          <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
          </svg>
          Driver Custody
        </Button>
        <ExportButton
          items={[{ type: 'replacements', label: 'Replacement Pool' }]}
          disabled={!canDo('export')}
          title={canDo('export') ? undefined : 'Not permitted for your role'}
        />
      </div>

      <ReplacementHistoryModal isOpen={historyOpen} onClose={() => setHistoryOpen(false)} />
      <CustodySearchModal isOpen={custodyOpen} onClose={() => setCustodyOpen(false)} />
      {swapFor && (
        <AssignReplacementModal
          sourceVehicleNumber={swapFor}
          onClose={() => {
            setSwapFor(null);
            queryClient.invalidateQueries({ queryKey: ['replacements'] });
          }}
        />
      )}

      {/* Stats — clickable: sets the status filter (Total clears it; clicking
          the active card clears it again). Statuses mirror the API stats CASE
          mapping in /api/fleet/replacements. */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {[
          { label: 'Total', value: stats.total, color: 'text-charcoal', status: '' },
          { label: 'Available', value: stats.available, color: 'text-emerald-600', status: 'Available' },
          { label: 'Replacement Out', value: stats.replacementOut, color: 'text-amber-600', status: 'Replacement' },
          { label: 'Workshop', value: stats.workshop, color: 'text-violet-600', status: 'Workshop' },
          { label: 'Reserved', value: stats.reserved, color: 'text-blue-600', status: 'Reserved For Replacement' },
          { label: 'Short Term', value: stats.shortTerm, color: 'text-orange-600', status: 'Short Term' },
        ].map((st) => {
          const active = st.status !== '' && statusFilter === st.status;
          return (
            <button
              key={st.label}
              type="button"
              onClick={() => handleStatusFilterChange(active ? '' : st.status)}
              aria-pressed={active}
              title={st.status ? `Filter by ${st.status}` : 'Show all statuses'}
              className={`card interactive p-3 text-center min-w-0 cursor-pointer transition-shadow hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] ${active ? 'ring-2 ring-[var(--color-primary)]' : ''}`}
            >
              <p className="label-section text-neutral-400 truncate">{st.label}</p>
              <p className={`text-2xl font-bold ${statsLoading ? 'text-neutral-300' : st.color}`}>{statsLoading ? '—' : st.value}</p>
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3">
        <div className="flex-1 min-w-0 sm:min-w-[200px]">
          <Input
            type="text"
            placeholder="Search vehicle, replacement for, model, customer, remarks..."
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
          />
        </div>
        <Select
          value={statusFilter}
          onChange={(e) => handleStatusFilterChange(e.target.value)}
          options={[
            { label: 'All statuses', value: '' },
            ...STATUS_OPTIONS.map((opt) => ({ label: opt, value: opt })),
          ]}
        />
        {canCreate && <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>+ New Vehicle</Button>}
      </div>

      <CreateVehicleModal
        title="New Vehicle"
        endpoint="/api/fleet/replacements"
        fields={CREATE_FIELDS}
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => { void refetch(); }}
      />

      {/* List */}
      {isError ? (
        <EmptyState
          tone="error"
          title="Couldn't load replacement pool"
          description="The replacements service returned an error. Check your connection and try again."
          action={<Button variant="secondary" onClick={() => refetch()}>Retry</Button>}
        />
      ) : isLoading ? (
        <div className="card overflow-hidden">
          <LoadingSkeleton />
        </div>
      ) : vehicles.length === 0 ? (
        <EmptyState
          title="No vehicles match your filters"
          description="Try clearing the search or selecting a different status."
        />
      ) : view === 'board' && !assignVehicle ? (
        <PoolBoard vehicles={vehicles} />
      ) : (
        <div className="card overflow-hidden">
          <div className="flex items-center justify-end gap-2 border-b border-neutral-100 px-3 py-2">
            <button
              type="button"
              onClick={createCategory}
              title="Add a new Replacement Pool category"
              className="interactive inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-charcoal hover:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
            >
              <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
              </svg>
              Create Category
            </button>
            <CollapseAllButton
              allCollapsed={groups.length > 0 && groups.every(([name]) => collapsedGroups.has(name))}
              onCollapseAll={() => collapseAll(groups.map(([name]) => name))}
              onExpandAll={expandAll}
            />
          </div>
          {/* Full table — lg+ · gold list-page header band · allocation group bands.
              Sheet-order columns trimmed to fit without horizontal scroll: OBU,
              Colour (merged into Make & Model), New Remarks, VEP Install, Based on
              Driver and Location live in the expanded row detail below instead.
              Allocation lives in the group band. ("Parking" has no DB column yet.) */}
          <div className="crm-list-table rt-scroll hidden lg:block">
            <table className="w-full min-w-[1180px] text-xs table-fixed">
              <thead>
                <tr className="border-b border-neutral-200">
                  {assignVehicle && <th className="px-3 py-2.5 w-10"><span className="sr-only">Assign</span></th>}
                  <SortableTh label="Allocation" sortKey="allocation" sort={sort} onSort={handleSort} className="text-left w-24" />
                  <SortableTh label="Vehicle" sortKey="vehicle" sort={sort} onSort={handleSort} className="text-left w-24" />
                  <SortableTh label="Make & Model" sortKey="makeModel" sort={sort} onSort={handleSort} className="text-left w-44" />
                  <SortableTh label="ORD" sortKey="ord" sort={sort} onSort={handleSort} className="text-left w-20" />
                  <SortableTh label="Status" sortKey="status" sort={sort} onSort={handleSort} className="text-left w-28" />
                  <SortableTh label="Date Out" sortKey="dateOut" sort={sort} onSort={handleSort} className="text-left w-20" />
                  <SortableTh label="Days Out" sortKey="daysOut" sort={sort} onSort={handleSort} className="text-center w-14" />
                  <SortableTh label="Ready to Return" sortKey="dateReadyToReturn" sort={sort} onSort={handleSort} className="text-left w-24" />
                  <SortableTh label="Remarks" sortKey="remarks" sort={sort} onSort={handleSort} className="text-left w-72 min-w-[240px]" />
                  <SortableTh label="Car Park" sortKey="carParkLocation" sort={sort} onSort={handleSort} className="text-left w-24" />
                  <SortableTh label="Replacement For" sortKey="replacementFor" sort={sort} onSort={handleSort} className="text-left w-28" />
                  <th className="px-3 py-2.5 label-th text-left w-28">Standby</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {groups.map(([groupName, groupRows]) => (
                  <Fragment key={groupName}>
                    <tr>
                      <td colSpan={assignVehicle ? 13 : 12} className="p-0">
                        <div className="flex w-full items-center gap-3 bg-[var(--color-charcoal)] px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() => toggleGroup(groupName)}
                            aria-expanded={!collapsedGroups.has(groupName)}
                            className="interactive flex flex-1 items-center gap-3 text-left"
                          >
                            <span className="text-[13px] font-bold uppercase tracking-section text-[var(--color-primary)]">{groupName}</span>
                            <span className="font-mono text-xs font-semibold tabular-nums text-neutral-200">{groupRows.length}</span>
                            <svg
                              className={`size-3 text-neutral-500 transition-transform ${collapsedGroups.has(groupName) ? '' : 'rotate-90'}`}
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
                                onClick={() => moveCategory(orderedCategoryNames, groupName, -1)}
                                className="interactive rounded p-1 text-neutral-400 hover:bg-white/10 hover:text-neutral-200"
                              >
                                <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" /></svg>
                              </button>
                              <button
                                type="button"
                                aria-label={`Move ${groupName} down`}
                                title="Move category down (your view only)"
                                onClick={() => moveCategory(orderedCategoryNames, groupName, 1)}
                                className="interactive rounded p-1 text-neutral-400 hover:bg-white/10 hover:text-neutral-200"
                              >
                                <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
                              </button>
                              {managedNames.has(groupName) && (
                                <button
                                  type="button"
                                  aria-label={`Delete category ${groupName}`}
                                  title="Delete this category"
                                  onClick={() => setPendingCategoryDelete({ name: groupName, count: groupRows.length })}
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
                    {!collapsedGroups.has(groupName) && groupRows.map((v) => {
                      const isExpanded = expandedId === v.id;
                      return (
                        <Fragment key={v.id}>
                          <tr
                            className={`cursor-pointer transition-colors ${poolRowTint(v.status)} ${isExpanded ? 'bg-[var(--color-primary-50)]' : 'hover:bg-[var(--color-muted-bg)]'}`}
                            onClick={() => setExpandedId(isExpanded ? null : v.id)}
                          >
                            {assignVehicle && (
                              <td className="px-3 py-2.5 text-center align-middle" onClick={(e) => e.stopPropagation()}>
                                {!v.replacementFor ? (
                                  <button
                                    type="button"
                                    onClick={() => handleAssign(v.id)}
                                    disabled={!canEdit('replacementFor') || !canAssign}
                                    className="size-5 rounded border-2 border-neutral-300 hover:border-charcoal hover:bg-charcoal/5 transition-colors flex items-center justify-center disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-neutral-300 disabled:hover:bg-transparent"
                                    title={!canAssign ? NO_ACTION_TITLE : canEdit('replacementFor') ? `Assign ${assignVehicle} to ${v.vehicle}` : NO_EDIT_TITLE}
                                  >
                                    {assignMutation.isPending && assignMutation.variables?.id === v.id ? (
                                      <Spinner size="sm" className="size-3" />
                                    ) : null}
                                  </button>
                                ) : (
                                  <span className="text-xs text-neutral-400" title={`Already assigned to ${v.replacementFor}`}>
                                    <svg className="size-4 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                                  </span>
                                )}
                              </td>
                            )}
                            <td className="px-3 py-2.5 text-neutral-600 truncate">{s(v.allocation) || '—'}</td>
                            <td className="px-3 py-2.5">
                              <span className="flex items-center gap-1.5 min-w-0">
                                <svg className={`size-3 text-neutral-400 shrink-0 transition-transform ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                                <span className="font-bold text-charcoal truncate">{v.vehicle}</span>
                              </span>
                            </td>
                            <td className="px-3 py-2.5 min-w-0" title={`${s(v.makeModel)}${v.colour ? ` · ${s(v.colour)}` : ''}`}>
                              <span className="block truncate text-neutral-600">{s(v.makeModel) || '—'}</span>
                              {v.colour && <span className="block truncate text-[11px] text-neutral-400">{s(v.colour)}</span>}
                            </td>
                            <td className="px-3 py-2.5 text-neutral-500 whitespace-nowrap">{v.ord ? formatDate(v.ord) : '—'}</td>
                            <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                              <select
                                aria-label={`Status for ${v.vehicle}`}
                                value={v.status}
                                disabled={!canEdit('status')}
                                title={canEdit('status') ? undefined : NO_EDIT_TITLE}
                                onChange={(e) => handleSave(v.id, 'status', e.target.value)}
                                className={`h-6 w-full max-w-full rounded-lg border-0 px-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 focus-visible:ring-offset-1 ${poolStatusPill(v.status)} ${canEdit('status') ? '' : 'cursor-not-allowed opacity-50'}`}
                              >
                                {STATUS_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                              </select>
                            </td>
                            <td className="px-3 py-2.5 text-neutral-500 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <EditDate value={v.dateOut} field="dateOut" id={v.id} onSave={handleSave} disabled={!canEdit('dateOut')} />
                            </td>
                            <td className="px-3 py-2.5 text-center whitespace-nowrap">
                              {v.daysOut != null ? (
                                <span className={`font-semibold ${agingClass(v.daysOut)}`}>
                                  {v.daysOut}d
                                </span>
                              ) : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-neutral-500 whitespace-nowrap">{v.dateReadyToReturn ? formatDate(v.dateReadyToReturn) : '—'}</td>
                            <td className="px-3 py-2.5 min-w-[240px]" onClick={(e) => e.stopPropagation()}>
                              <EditCell value={s(v.remarks)} field="remarks" id={v.id} onSave={handleSave} disabled={!canEdit('remarks')} />
                            </td>
                            <td className="px-3 py-2.5 text-neutral-500 truncate">{s(v.carParkLocation) || '—'}</td>
                            <td className="px-3 py-2.5 min-w-0" onClick={(e) => e.stopPropagation()}>
                              <span className="flex flex-wrap items-center gap-1">
                                <EditCell value={s(v.replacementFor)} field="replacementFor" id={v.id} onSave={handleSave} disabled={!canEdit('replacementFor')} />
                                <ChainChip root={s(v.replacementFor)} summary={chainFor(v.replacementFor)} />
                              </span>
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <StandbyVehButton vehicleNo={v.vehicle} source="pool" />
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr>
                              <td colSpan={assignVehicle ? 13 : 12} className="p-0" onClick={(e) => e.stopPropagation()}>
                                <ExpandedDetail v={v} onSave={handleSave} onSwap={setSwapFor} canEdit={canEdit} canAssign={canAssign} chainSummary={chainFor(v.replacementFor)} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          {/* Compact table — md to lg · gold list-page header band */}
          <div className="crm-list-table hidden md:block lg:hidden">
            <table className="w-full text-xs table-fixed">
              <thead>
                <tr className="border-b border-neutral-200">
                  {assignVehicle && <th className="px-3 py-2.5 w-10"><span className="sr-only">Assign</span></th>}
                  <SortableTh label="Vehicle" sortKey="vehicle" sort={sort} onSort={handleSort} className="text-left w-28" />
                  <SortableTh label="Status" sortKey="status" sort={sort} onSort={handleSort} className="text-left w-44" />
                  <SortableTh label="Days" sortKey="daysOut" sort={sort} onSort={handleSort} className="text-right w-16" />
                  <SortableTh label="Replacement For" sortKey="replacementFor" sort={sort} onSort={handleSort} className="text-left" />
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {pageVehicles.map((v) => {
                  const isExpanded = expandedId === v.id;
                  return (
                    <Fragment key={v.id}>
                      <tr
                        className={`cursor-pointer transition-colors ${poolRowTint(v.status)} ${isExpanded ? 'bg-[var(--color-primary-50)]' : 'hover:bg-[var(--color-muted-bg)]'}`}
                        onClick={() => setExpandedId(isExpanded ? null : v.id)}
                      >
                        {assignVehicle && (
                          <td className="px-3 py-2.5 text-center align-middle" onClick={(e) => e.stopPropagation()}>
                            {!v.replacementFor ? (
                              <button
                                type="button"
                                onClick={() => handleAssign(v.id)}
                                disabled={!canEdit('replacementFor') || !canAssign}
                                className="size-5 rounded border-2 border-neutral-300 hover:border-charcoal hover:bg-charcoal/5 transition-colors flex items-center justify-center disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-neutral-300 disabled:hover:bg-transparent"
                                title={!canAssign ? NO_ACTION_TITLE : canEdit('replacementFor') ? `Assign ${assignVehicle} to ${v.vehicle}` : NO_EDIT_TITLE}
                              >
                                {assignMutation.isPending && assignMutation.variables?.id === v.id ? (
                                  <Spinner size="sm" className="size-3" />
                                ) : null}
                              </button>
                            ) : (
                              <span className="text-xs text-neutral-400" title={`Already assigned to ${v.replacementFor}`}>
                                <svg className="size-4 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                              </span>
                            )}
                          </td>
                        )}
                        <td className="px-3 py-2.5">
                          <span className="flex items-center gap-1.5 min-w-0">
                            <svg className={`size-3 text-neutral-400 shrink-0 transition-transform ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                            <span className="font-bold text-charcoal truncate">{v.vehicle}</span>
                          </span>
                        </td>
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          <select
                            aria-label={`Status for ${v.vehicle}`}
                            value={v.status}
                            disabled={!canEdit('status')}
                            title={canEdit('status') ? undefined : NO_EDIT_TITLE}
                            onChange={(e) => handleSave(v.id, 'status', e.target.value)}
                            className={`h-6 w-full max-w-full rounded-lg border-0 px-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 focus-visible:ring-offset-1 ${poolStatusPill(v.status)} ${canEdit('status') ? '' : 'cursor-not-allowed opacity-50'}`}
                          >
                            {STATUS_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                          </select>
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          {v.daysOut != null ? (
                            <span className={`font-semibold ${agingClass(v.daysOut)}`}>
                              {v.daysOut}d
                            </span>
                          ) : '—'}
                        </td>
                        <td className="px-3 py-2.5 min-w-0" onClick={(e) => e.stopPropagation()}>
                          <span className="flex flex-wrap items-center gap-1">
                            <EditCell value={s(v.replacementFor)} field="replacementFor" id={v.id} onSave={handleSave} disabled={!canEdit('replacementFor')} />
                            <ChainChip root={s(v.replacementFor)} summary={chainFor(v.replacementFor)} />
                          </span>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr>
                          <td colSpan={assignVehicle ? 5 : 4} className="p-0" onClick={(e) => e.stopPropagation()}>
                            <ExpandedDetail v={v} onSave={handleSave} onSwap={setSwapFor} canEdit={canEdit} canAssign={canAssign} chainSummary={chainFor(v.replacementFor)} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile cards — below md */}
          <div className="md:hidden divide-y divide-neutral-100">
            {pageVehicles.map((v) => {
              const isExpanded = expandedId === v.id;
              const isAssigning = assignMutation.isPending && assignMutation.variables?.id === v.id;
              const canAssign = Boolean(assignVehicle) && !v.replacementFor;
              const alreadyAssigned = Boolean(assignVehicle) && Boolean(v.replacementFor);

              return (
                <div key={v.id} className={poolRowTint(v.status)}>
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : v.id)}
                    className="w-full text-left px-4 py-3 flex flex-col gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 focus-visible:ring-offset-[-2px]"
                    aria-expanded={isExpanded}
                  >
                    {/* Top row: vehicle + status */}
                    <div className="flex items-start justify-between gap-3 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <svg className={`size-3 text-neutral-400 shrink-0 transition-transform ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                        <span className="font-bold text-sm text-charcoal truncate">{v.vehicle}</span>
                      </div>
                      <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold shrink-0 ${poolStatusPill(v.status)}`}>
                        {v.status}
                      </span>
                    </div>

                    {/* Model line */}
                    {v.makeModel && (
                      <p className="text-xs text-neutral-600 truncate">{s(v.makeModel)}</p>
                    )}

                    {/* Secondary: assigned-to + date */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500 min-w-0">
                      {v.replacementFor && (
                        <span className="min-w-0 truncate">
                          <span className="text-neutral-400">For:</span>{' '}
                          <span className="text-neutral-700 font-medium">{s(v.replacementFor)}</span>
                        </span>
                      )}
                      {v.dateOut && (
                        <span className="whitespace-nowrap">
                          <span className="text-neutral-400">Out:</span>{' '}
                          {formatDate(v.dateOut)}
                        </span>
                      )}
                      {v.daysOut != null && (
                        <span className={`font-semibold whitespace-nowrap ${agingClass(v.daysOut)}`}>
                          {v.daysOut}d
                        </span>
                      )}
                      {v.customer && (
                        <span className="min-w-0 truncate">
                          <span className="text-neutral-400">Cust:</span>{' '}
                          <span className="text-neutral-700">{s(v.customer)}</span>
                        </span>
                      )}
                    </div>
                  </button>

                  {/* Primary action (assign-mode only) */}
                  {assignVehicle && (
                    <div className="px-4 pb-3">
                      {canAssign ? (
                        <Button
                          variant="primary"
                          size="md"
                          loading={isAssigning}
                          disabled={!canEdit('replacementFor')}
                          title={canEdit('replacementFor') ? undefined : NO_EDIT_TITLE}
                          onClick={() => handleAssign(v.id)}
                          className="w-full justify-center"
                        >
                          Assign {assignVehicle} → {v.vehicle}
                        </Button>
                      ) : alreadyAssigned ? (
                        <div className="chip-success flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold">
                          <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                          Already assigned to {v.replacementFor}
                        </div>
                      ) : null}
                    </div>
                  )}

                  {isExpanded && <ExpandedDetail v={v} onSave={handleSave} onSwap={setSwapFor} canEdit={canEdit} canAssign={canAssign} chainSummary={chainFor(v.replacementFor)} />}
                </div>
              );
            })}
          </div>

          <PaginationBar
            page={safePage}
            totalPages={totalPages}
            pageSize={PAGE_SIZE}
            totalCount={vehicles.length}
            onPrev={goPrev}
            onNext={goNext}
          />
        </div>
      )}
    </div>
  );
}

/** Combined module tabs: pool + availability registers + the shared standby view. */
const COMBINED_TABS: { key: string; label: string }[] = [
  { key: 'pool', label: 'Replacement Pool' },
  ...AVAILABILITY_TABS,
  { key: 'standby', label: 'Standby Vehicle' },
];

function CombinedPageInner() {
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.replace needs `this` bound
  const router = useRouter();
  const rawTab = searchParams.get('tab') ?? 'pool';
  const tab = rawTab === 'pool' || rawTab === 'standby' || isTabKey(rawTab) ? rawTab : 'pool';

  const handleTabChange = (next: string) => {
    if (next === tab) return;
    router.replace(next === 'pool' ? '/replacements' : `/replacements?tab=${next}`);
  };

  const tabLabel = COMBINED_TABS.find((t) => t.key === tab)?.label ?? tab;

  // Table | Board view, persisted per user. SSR-safe init (mirrors cc-view).
  const [view, setView] = useState<ModuleView>(() => {
    if (typeof window === 'undefined') return 'table';
    return (localStorage.getItem('replacements-view') as ModuleView) || 'table';
  });
  const setViewPersist = (v: ModuleView) => {
    setView(v);
    try { localStorage.setItem('replacements-view', v); } catch (e) { console.error('[replacements] persist view failed:', e); }
  };
  // Board view applies to the pool + availability registers; Standby is table-only.
  // Assign mode forces the table (row-click assign flow), so hide the toggle
  // rather than show a "Board" selection that isn't rendering.
  const assigning = tab === 'pool' && Boolean(searchParams.get('assign'));
  const showToggle = (tab === 'pool' || isTabKey(tab)) && !assigning;

  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader
        eyebrow="Operations"
        title="Vehicle Availability & Replacement"
        description={tabLabel}
      />

      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-nowrap gap-1.5 overflow-x-auto scrollbar-none rounded-xl bg-neutral-100 p-1">
          {COMBINED_TABS.map((t) => {
            const isActive = t.key === tab;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => handleTabChange(t.key)}
                aria-pressed={isActive}
                className={`interactive shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition-all sm:text-sm ${
                  isActive ? 'bg-white text-charcoal shadow-sm' : 'text-neutral-500 hover:bg-white/50 hover:text-charcoal'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        {showToggle && (
          <div className="hidden shrink-0 sm:block">
            <ViewToggle view={view} onChange={setViewPersist} />
          </div>
        )}
      </div>

      {tab === 'pool' ? (
        <ReplacementPoolPageInner view={view} />
      ) : tab === 'standby' ? (
        <StandbyVehicleTab />
      ) : (
        // key remounts the register per tab so filters reset naturally.
        isTabKey(tab) && <AvailabilityRegister key={tab} tab={tab} view={view} />
      )}
    </div>
  );
}

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function ReplacementPoolPage() {
  return (
    <Suspense fallback={null}>
      <CombinedPageInner />
    </Suspense>
  );
}
