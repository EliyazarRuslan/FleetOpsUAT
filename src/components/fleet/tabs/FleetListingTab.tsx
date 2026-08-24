'use client';

import { useQuery } from '@tanstack/react-query';
import { useState, useCallback, Fragment } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import Spinner from '@/components/ui/spinner';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import SaveBar from '@/components/ui/SaveBar';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import SearchInput from '@/components/ui/SearchInput';
import TablePager from '@/components/ui/TablePager';
import DispatchCell from '@/components/fleet/DispatchCell';
import CreateVehicleModal, { type CreateFieldDef } from '@/components/fleet/CreateVehicleModal';
import { displaySalesperson, normalizeSalesperson } from '@/lib/salesperson';
import { toISODate } from '@/lib/dateField';
import { fmtIsoDate } from '@/lib/sgTime';
import { useDebounced } from '@/hooks/useDebounced';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useEditableFields } from '@/hooks/useEditableFields';
import { useModulePermissions } from '@/hooks/useModulePermissions';

interface FleetVehicle {
  id: string;
  [key: string]: unknown;
}

interface FleetResponse {
  success: boolean;
  data: FleetVehicle[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

// Inline edit - single line
function EditCell({ value, rowId, field, onSave, disabled = false }: { value: string; rowId: string; field: string; onSave: (id: string, key: string, val: string) => void; disabled?: boolean }) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (!editing) return <button .../>` branches the JSX
  const [editing, setEditing] = useState(false);
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft; reset from prop when entering edit mode
  const [draft, setDraft] = useState(value);
  const commit = useCallback(() => {
    if (draft.trim() !== value.trim()) onSave(rowId, field, draft.trim());
    setEditing(false);
  }, [draft, value, rowId, field, onSave]);

  // Detail-panel surface — always-visible box: white/bordered when editable,
  // grey when the role has no grant.
  if (disabled) return (
    <span aria-label={`${field} (read-only)`} title="Your role has no edit permission for this field" className="flex min-h-8 w-full cursor-not-allowed items-center rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-xs text-neutral-500">
      {value || <span className="text-neutral-300">-</span>}
    </span>
  );

  if (!editing) return (
    <button type="button" className="interactive flex min-h-8 w-full cursor-pointer items-center rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-left text-xs hover:border-charcoal" onClick={() => { setDraft(value); setEditing(true); }} aria-label={`Edit ${field}`} title="Click to edit">
      {value || <span className="text-neutral-300">-</span>}
    </button>
  );
  return <input ref={(el) => { el?.focus(); }} aria-label={`Edit ${field}`} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setDraft(value); setEditing(false); } }} className="min-h-8 w-full rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs outline-none focus:ring-1 focus:ring-amber-400" />;
}

// Inline edit - date picker
function EditDate({ label, value, rowId, field, onSave, disabled = false }: { label: string; value: string; rowId: string; field: string; onSave: (id: string, key: string, val: string) => void; disabled?: boolean }) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (!editing) return <button .../>` branches the JSX
  const [editing, setEditing] = useState(false);

  // Parse "25 Mar 2026" / "2 Sept 2026" → "2026-03-25" for input[type=date]
  const toISO = toISODate;

  if (disabled) return (
    <div>
      <span className="text-xs text-neutral-500">{label}</span>
      <span aria-label={`${field} (read-only)`} title="Your role has no edit permission for this field" className="mt-0.5 flex min-h-8 w-full cursor-not-allowed items-center rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-left text-xs text-neutral-500">
        {value || <span className="text-neutral-300">-</span>}
      </span>
    </div>
  );

  if (!editing) return (
    <div>
      <span className="text-xs text-neutral-500">{label}</span>
      <button type="button" className="interactive mt-0.5 flex min-h-8 w-full cursor-pointer items-center rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-left text-xs text-neutral-700 hover:border-charcoal" onClick={() => setEditing(true)} aria-label={`Edit ${field}`} title="Click to edit date">
        {value || <span className="text-neutral-300">-</span>}
      </button>
    </div>
  );

  return (
    <div>
      <span className="text-xs text-neutral-500">{label}</span>
      <input
        ref={(el) => {
          if (!el) return;
          el.focus();
          try { el.showPicker?.(); } catch { /* showPicker needs a user gesture; focus suffices */ }
        }}
        type="date"
        aria-label={`Edit ${label}`}
        defaultValue={toISO(value)}
        onChange={(e) => {
          const formatted = toDisplayDate(e.target.value);
          if (formatted && formatted !== value) onSave(rowId, field, formatted);
          setEditing(false);
        }}
        onBlur={() => setEditing(false)}
        className="mt-0.5 w-full rounded border border-amber-300 bg-amber-50 px-1 py-0.5 text-xs outline-none focus:ring-1 focus:ring-amber-400"
      />
    </div>
  );
}

// Inline edit - multi-line
function EditArea({ value, rowId, field, onSave, disabled = false }: { value: string; rowId: string; field: string; onSave: (id: string, key: string, val: string) => void; disabled?: boolean }) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (!editing) return <button .../>` branches the JSX
  const [editing, setEditing] = useState(false);
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft; reset from prop when entering edit mode
  const [draft, setDraft] = useState(value);
  const commit = useCallback(() => {
    if (draft.trim() !== value.trim()) onSave(rowId, field, draft.trim());
    setEditing(false);
  }, [draft, value, rowId, field, onSave]);

  if (disabled) return (
    <span aria-label={`${field} (read-only)`} title="Your role has no edit permission for this field" className="block min-h-[3.25rem] w-full cursor-not-allowed whitespace-pre-wrap break-words rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1.5 text-left text-xs text-neutral-500">
      {value || <span className="text-neutral-300 italic">-</span>}
    </span>
  );

  if (!editing) return (
    <button type="button" className="interactive block min-h-[3.25rem] w-full cursor-pointer whitespace-pre-wrap break-words rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-left text-xs text-neutral-700 hover:border-charcoal" onClick={() => { setDraft(value); setEditing(true); }} aria-label={`Edit ${field}`} title="Click to edit">
      {value || <span className="text-neutral-300 italic">-</span>}
    </button>
  );
  return <textarea ref={(el) => { el?.focus(); }} aria-label={`Edit ${field}`} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Escape') { setDraft(value); setEditing(false); } }} rows={2} className="w-full rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-amber-400 resize-y" />;
}

// Read-only info cell
function InfoCell({ label, value }: { label: string; value: unknown }) {
  const v = String(value ?? '');
  if (!v) return null;
  // Read-only value (edited in its own tab or computed) — grey filled box so
  // the panel reads uniformly against the white editable fields, while staying
  // visibly non-interactive.
  return (
    <div>
      <span className="label-th text-neutral-400">{label}</span>
      <div className="mt-0.5 min-h-8 w-full rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-xs text-neutral-600 whitespace-pre-wrap break-words">{v}</div>
    </div>
  );
}

function servicingBadge(level: string | null): { text: string; tone: StatusTone } | null {
  if (!level) return null;
  if (level.includes('4.Overdue')) return { text: 'OVERDUE', tone: 'danger' };
  if (level.includes('3.Servicing Due')) return { text: 'SVC DUE', tone: 'warning' };
  if (level.includes('2.Due Soon')) return { text: 'DUE SOON', tone: 'warning' };
  if (level.includes('1.Not Due')) return { text: 'OK', tone: 'success' };
  return null;
}

// Vehicle-type tone mapping → semantic tone backed by status tokens.
function vehicleTypeTone(type: string): StatusTone {
  if (type === 'PV') return 'info';
  if (type === 'CV') return 'info';
  return 'neutral';
}

function s(v: unknown): string { return String(v ?? ''); }

// Format "2026-03-25" → "25 Mar 2026" for display.
function toDisplayDate(iso: string): string {
  if (!iso) return '';
  return fmtIsoDate(iso);
}

// Coerce any stored date value to `yyyy-mm-dd` for `<input type="date">`.
function toDateInput(iso: unknown): string {
  return toISODate(iso);
}

const FLEET_LISTING_PAGE_SIZE = 200;

// "New Vehicle" modal fields — POST /api/fleet contract.
const FLEET_CREATE_FIELDS: CreateFieldDef[] = [
  { key: 'vehicleNo', label: 'Vehicle No', required: true },
  { key: 'customerName', label: 'Customer Name' },
  { key: 'model', label: 'Model' },
  { key: 'vehicleType', label: 'Vehicle Type' },
  { key: 'typeOfVehicle', label: 'Type of Vehicle' },
  { key: 'workshop', label: 'Workshop' },
  { key: 'salesman', label: 'Salesman' },
  { key: 'cceCustomer', label: 'CCE Customer' },
  { key: 'backupCce', label: 'Backup CCE' },
  { key: 'regDate', label: 'Reg Date', type: 'date' },
  { key: 'contractStartDate', label: 'Contract Start', type: 'date' },
  { key: 'contractEndDate', label: 'Contract End', type: 'date' },
  { key: 'userRemarks', label: 'User Remarks' },
];

// Sortable column header — click to toggle asc/desc.
function SortableTh({ label, columnKey, sortKey, sortDir, onSort, className }: {
  label: string; columnKey: string; sortKey: string; sortDir: 'asc' | 'desc';
  onSort: (key: string) => void; className?: string;
}) {
  const active = sortKey === columnKey;
  return (
    <th className={`p-0 text-left label-th ${className ?? ''}`}>
      <button
        type="button"
        onClick={() => onSort(columnKey)}
        className="interactive flex w-full items-center gap-1 p-3 text-left hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        aria-label={`Sort by ${label}`}
      >
        {label}
        <span className={`text-3xs leading-none ${active ? 'text-amber-600' : 'text-neutral-300'}`}>
          {active ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}
        </span>
      </button>
    </th>
  );
}

interface KeysCardProps {
  v: FleetVehicle;
  onSave: (id: string, key: string, val: string) => void;
  canEdit: (field: string) => boolean;
}

function KeysCard({ v, onSave, canEdit }: KeysCardProps) {
  const keysTotal = v.keysTotal == null ? null : Number(v.keysTotal);
  const keysHanded = v.keysHanded == null ? null : Number(v.keysHanded);
  const onHand = Math.max(0, (keysTotal ?? 0) - (keysHanded ?? 0));

  return (
    <div className="rounded-lg border border-neutral-200 overflow-hidden">
      <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200 flex items-center justify-between">
        <h4 className="text-xs font-semibold text-charcoal">Keys</h4>
        <label className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-label text-neutral-600">
          <input
            type="checkbox"
            checked={Boolean(v.keysMissing)}
            onChange={(e) => onSave(String(v.id), 'keysMissing', e.target.checked ? '1' : '0')}
            disabled={!canEdit('keysMissing')}
            title={canEdit('keysMissing') ? undefined : 'Not permitted for your role'}
            className="size-3.5 accent-red-600 disabled:cursor-not-allowed disabled:opacity-50"
          />
          Missing
        </label>
      </div>
      <div className="px-4 py-3 grid grid-cols-2 gap-3">
        <div>
          <span className="label-th text-neutral-400">Total Keys</span>
          <input
            type="number"
            aria-label="Total keys"
            min={0}
            max={10}
            defaultValue={keysTotal ?? ''}
            onBlur={(e) => {
              const n = e.target.value.trim();
              if (n !== String(keysTotal ?? '')) onSave(String(v.id), 'keysTotal', n);
            }}
            disabled={!canEdit('keysTotal')}
            title={canEdit('keysTotal') ? undefined : 'Not permitted for your role'}
            className="mt-0.5 block w-full rounded border border-neutral-200 px-1.5 py-0.5 text-xs text-neutral-700 focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-300 disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-400"
          />
        </div>
        <div>
          <span className="label-th text-neutral-400">Handed To Customer</span>
          <input
            type="number"
            aria-label="Keys handed to customer"
            min={0}
            max={10}
            defaultValue={keysHanded ?? ''}
            onBlur={(e) => {
              const n = e.target.value.trim();
              if (n !== String(keysHanded ?? '')) onSave(String(v.id), 'keysHanded', n);
            }}
            disabled={!canEdit('keysHanded')}
            title={canEdit('keysHanded') ? undefined : 'Not permitted for your role'}
            className="mt-0.5 block w-full rounded border border-neutral-200 px-1.5 py-0.5 text-xs text-neutral-700 focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-300 disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-400"
          />
        </div>
        <div>
          <span className="label-th text-neutral-400">On Hand</span>
          {/* Computed (total − handed) — read-only grey box, matches InfoCell. */}
          <div className="mt-0.5 flex min-h-8 w-full items-center rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1 font-mono text-sm font-bold text-neutral-800">{onHand}</div>
        </div>
        <div />
        <div>
          <span className="label-th text-neutral-400">Date Pass Key</span>
          <input
            type="date"
            aria-label="Date pass key"
            defaultValue={toDateInput(v.datePassKey)}
            onBlur={(e) => {
              const val = e.target.value;
              if (val !== toDateInput(v.datePassKey)) onSave(String(v.id), 'datePassKey', val);
            }}
            disabled={!canEdit('datePassKey')}
            title={canEdit('datePassKey') ? undefined : 'Not permitted for your role'}
            className="mt-0.5 block w-full rounded border border-neutral-200 px-1.5 py-0.5 text-xs text-neutral-700 focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-300 disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-400"
          />
        </div>
        <div>
          <span className="label-th text-neutral-400">Date Return Key</span>
          <input
            type="date"
            aria-label="Date return key"
            defaultValue={toDateInput(v.dateReturnKey)}
            onBlur={(e) => {
              const val = e.target.value;
              if (val !== toDateInput(v.dateReturnKey)) onSave(String(v.id), 'dateReturnKey', val);
            }}
            disabled={!canEdit('dateReturnKey')}
            title={canEdit('dateReturnKey') ? undefined : 'Not permitted for your role'}
            className="mt-0.5 block w-full rounded border border-neutral-200 px-1.5 py-0.5 text-xs text-neutral-700 focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-300 disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-400"
          />
        </div>
        <div className="col-span-2">
          <span className="label-th text-neutral-400">Remarks</span>
          <textarea
            rows={2}
            aria-label="Key remarks"
            defaultValue={String(v.keyRemarks ?? '')}
            onBlur={(e) => {
              const val = e.target.value;
              if (val !== String(v.keyRemarks ?? '')) onSave(String(v.id), 'keyRemarks', val);
            }}
            disabled={!canEdit('keyRemarks')}
            title={canEdit('keyRemarks') ? undefined : 'Not permitted for your role'}
            className="mt-0.5 block w-full resize-y rounded border border-neutral-200 px-1.5 py-1 text-xs text-neutral-700 focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-300 disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-400"
          />
        </div>
      </div>
    </div>
  );
}

interface FleetListingTabProps {
  /** Force a customer_name filter (e.g., "IDLE" for IDLE Vehicle tab). When set, hides customer search hint and forwards as `customer=` API param. */
  customerFilter?: string;
  /** Exclude rows with this exact customer_name (e.g., "IDLE" hides unassigned vehicles from the assigned-fleet listing). */
  excludeCustomer?: string;
  /** Dispatch button set: 'fleet' (Recovery + Non-Recovery) or 'idle' (Rental only). */
  dispatchMode?: 'fleet' | 'idle';
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- fleet listing with search/filters/columns/inline-edit; cohesive table view, sub-components inline
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- filter/pagination/edit slices are independent (search triggers refetch, edit is local row state)
interface FleetDetailBodyProps {
  v: FleetVehicle;
  svcBadge: ReturnType<typeof servicingBadge>;
  handleSave: (id: string, field: string, value: string) => void;
  canEdit: (field: string) => boolean;
}

/**
 * Expanded fleet-vehicle detail body. Extracted from the table row so the
 * dense multi-card grid stays within the JSX depth budget; behaviour unchanged.
 */
function FleetDetailBody({ v, svcBadge, handleSave, canEdit }: FleetDetailBodyProps) {
  return (
      <div className="border-t border-b-2 border-neutral-200 bg-white px-6 py-5">
        {/* Header strip with key metrics */}
        <div className="flex items-center gap-3 mb-5 pb-4 border-b border-neutral-100">
          <span className="text-sm font-bold text-charcoal">{s(v.vehicleNumber)}</span>
          <span className="text-xs text-neutral-500">{s(v.model)}</span>
          <span className="text-xs text-neutral-400">|</span>
          <span className="text-xs text-neutral-500">{s(v.customerName)}</span>
          <div className="ml-auto flex items-center gap-3">
            {svcBadge && <StatusBadge tone={svcBadge.tone} size="sm">{svcBadge.text}</StatusBadge>}
            {s(v.servicingDaysToDue) && <span className={`text-xs font-mono font-bold ${parseInt(s(v.servicingDaysToDue)) < 0 ? 'text-red-600' : 'text-neutral-600'}`}>SVC {s(v.servicingDaysToDue)}d</span>}
            {s(v.ltaDaysToDue) && <span className="text-xs font-mono text-neutral-500">LTA {s(v.ltaDaysToDue)}d</span>}
            {s(v.avpDaysToDue) && <span className="text-xs font-mono text-neutral-500">AVP {s(v.avpDaysToDue)}d</span>}
          </div>
        </div>

        {/* Two-column card layout */}
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Left column */}
          <div className="space-y-4">
            {/* Operations Card */}
            <div className="rounded-lg border border-neutral-200 overflow-hidden">
              <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                <h4 className="text-xs font-semibold text-charcoal">Operations</h4>
              </div>
              <div className="px-4 py-3 grid grid-cols-2 gap-3">
                <div><span className="text-xs text-neutral-500">Workshop</span><div className="mt-0.5"><EditCell value={s(v.workshop)} rowId={v.id} field="workshop" onSave={handleSave} disabled={!canEdit('workshop')} /></div></div>
                <div><span className="text-xs text-neutral-500">Accident To</span><div className="mt-0.5"><EditCell value={s(v.accidentTo)} rowId={v.id} field="accidentTo" onSave={handleSave} /></div></div>
                <div><span className="text-xs text-neutral-500">Towing Vendor</span><div className="mt-0.5"><EditCell value={s(v.towingVendor)} rowId={v.id} field="towingVendor" onSave={handleSave} /></div></div>
                <div><span className="text-xs text-neutral-500">Tow Phone</span><div className="mt-0.5"><EditCell value={s(v.towPhone)} rowId={v.id} field="towPhone" onSave={handleSave} /></div></div>
              </div>
            </div>

            {/* Servicing Card */}
            <div className="rounded-lg border border-neutral-200 overflow-hidden">
              <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                <h4 className="text-xs font-semibold text-charcoal">Servicing</h4>
              </div>
              <div className="px-4 py-3">
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <InfoCell label="Interval" value={s(v.servicingIntervalMonths) ? `${s(v.servicingIntervalMonths)} mo / ${s(v.servicingIntervalKm)} km` : ''} />
                  <InfoCell label="Last SVC" value={s(v.lastServicingDate) ? `${s(v.lastServicingDate)} (${s(v.lastServicingMileage)} km)` : ''} />
                  <InfoCell label="Next SVC" value={s(v.nextServicingDate) ? `${s(v.nextServicingDate)} (${s(v.nextServicingMileage)} km)` : ''} />
                </div>
                <div className="grid grid-cols-3 gap-3 mt-3">
                  <div><span className="text-xs text-neutral-500">App Booked</span><div className="mt-0.5"><EditCell value={s(v.servicingAppBooked)} rowId={v.id} field="servicingAppBooked" onSave={handleSave} disabled={!canEdit('servicingAppBooked')} /></div></div>
                  <div><span className="text-xs text-neutral-500">Cannot Miss</span><div className="mt-0.5"><EditCell value={s(v.servicingCannotMiss)} rowId={v.id} field="servicingCannotMiss" onSave={handleSave} /></div></div>
                  <div><span className="text-xs text-neutral-500">FMP</span><div className="mt-0.5"><EditCell value={s(v.dpsFmp)} rowId={v.id} field="dpsFmp" onSave={handleSave} disabled={!canEdit('dpsFmp')} /></div></div>
                </div>
                <div className="grid grid-cols-3 gap-3 mt-3 text-xs">
                  <InfoCell label="Due Month" value={s(v.servicingDueMonth) ? `${s(v.servicingDueMonth)} ${s(v.servicingDueYear)}`.trim() : ''} />
                  <InfoCell label="Work Week" value={v.workWeek} />
                </div>
              </div>
            </div>

            {/* Inspections Card */}
            <div className="rounded-lg border border-neutral-200 overflow-hidden">
              <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                <h4 className="text-xs font-semibold text-charcoal">Inspections & Compliance</h4>
              </div>
              <div className="px-4 py-3 grid grid-cols-3 gap-3">
                <EditDate label="LTA Open" value={s(v.ltaOpenDate)} rowId={v.id} field="ltaOpenDate" onSave={handleSave} />
                <EditDate label="LTA Due" value={s(v.ltaDueDate)} rowId={v.id} field="ltaDueDate" onSave={handleSave} />
                <div><span className="text-xs text-neutral-500">LTA Arranged</span><div className="mt-0.5"><EditCell value={s(v.ltaArranged)} rowId={v.id} field="ltaArranged" onSave={handleSave} disabled={!canEdit('ltaArranged')} /></div></div>
                <EditDate label="AVP Due" value={s(v.avpDueDate)} rowId={v.id} field="avpDueDate" onSave={handleSave} />
                <div><span className="text-xs text-neutral-500">VEP Install</span><div className="mt-0.5"><EditCell value={s(v.vepInstall)} rowId={v.id} field="vepInstall" onSave={handleSave} disabled={!canEdit('vepInstall')} /></div></div>
                <InfoCell label="Accident Repair" value={v.accidentRepair} />
                <InfoCell label="Vehicle Recall" value={v.vehicleRecall} />
                <InfoCell label="Car Track" value={v.withCarTrack} />
                <InfoCell label="OBU By" value={v.obuInstallBy} />
                <InfoCell label="OBU Number" value={v.obuNumber} />
              </div>
            </div>
          </div>

          {/* Right column */}
          <div className="space-y-4">
            {/* Registration Card */}
            <div className="rounded-lg border border-neutral-200 overflow-hidden">
              <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                <h4 className="text-xs font-semibold text-charcoal">Registration & Contract</h4>
              </div>
              <div className="px-4 py-3 grid grid-cols-3 gap-3">
                <InfoCell label="Reg Date" value={v.regDate} />
                <InfoCell label="Type" value={v.typeOfVehicle} />
                <InfoCell label="Fuel Type" value={v.fuelType} />
                <InfoCell label="Age" value={v.ageOfVehicle ? `${Number(Number(v.ageOfVehicle).toFixed(1))} yrs` : ''} />
                <InfoCell label="Contract Start" value={v.contractStartDate} />
                <InfoCell label="Contract End" value={v.contractEndDate} />
                <InfoCell label="COE End" value={v.coeEnd} />
                <InfoCell label="No Repl Clause" value={v.noReplClause} />
                <div><span className="text-xs text-neutral-500">Transport Charges</span><div className="mt-0.5"><EditCell value={s(v.transportCharges)} rowId={v.id} field="transportCharges" onSave={handleSave} disabled={!canEdit('transportCharges')} /></div></div>
                <div><span className="text-xs text-neutral-500">PIC Contract</span><div className="mt-0.5"><EditCell value={s(v.picContract)} rowId={v.id} field="picContract" onSave={handleSave} disabled={!canEdit('picContract')} /></div></div>
              </div>
            </div>

            {/* Keys Card (revamped) */}
            <KeysCard v={v} onSave={handleSave} canEdit={canEdit} />

            {/* Remarks Card */}
            <div className="rounded-lg border border-neutral-200 overflow-hidden">
              <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                <h4 className="text-xs font-semibold text-charcoal">Remarks</h4>
              </div>
              <div className="px-4 py-3 space-y-3">
                <div><span className="text-xs text-neutral-500 block mb-1">Warranty</span><EditArea value={s(v.warrantyRemarks)} rowId={v.id} field="warrantyRemarks" onSave={handleSave} disabled={!canEdit('warrantyRemarks')} /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><span className="text-xs text-neutral-500 block mb-1">Internal Remarks</span><EditArea value={s(v.remarks1)} rowId={v.id} field="remarks1" onSave={handleSave} disabled={!canEdit('remarks1')} /></div>
                  <div><span className="text-xs text-neutral-500 block mb-1">Remarks 2</span><EditArea value={s(v.remarks2)} rowId={v.id} field="remarks2" onSave={handleSave} /></div>
                </div>
                <div><span className="text-xs text-neutral-500 block mb-1">User Remarks</span><EditArea value={s(v.userRemarks)} rowId={v.id} field="userRemarks" onSave={handleSave} disabled={!canEdit('userRemarks')} /></div>
              </div>
            </div>
          </div>
        </div>
      </div>
  );
}

export default function FleetListingTab({ customerFilter, excludeCustomer, dispatchMode = 'fleet' }: FleetListingTabProps = {}) {
  // TODO: refactor to useReducer (6 useState — related filter/pagination state)
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [cceFilter, setCceFilter] = useState('');
  const [overdueFilter, setOverdueFilter] = useState('');
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const limit = FLEET_LISTING_PAGE_SIZE;

  const editableFields = useEditableFields('fleet-listing');
  const canEdit = (f: string) => editableFields === null || editableFields.has(f);
  const { canCreate } = useModulePermissions('fleet-listing');

  // Server-side text filters — debounced so typing doesn't refetch per keystroke.
  const debouncedSearch = useDebounced(search, 350);
  const debouncedCce = useDebounced(cceFilter, 350);

  const queryString = new URLSearchParams({
    ...(debouncedSearch && { q: debouncedSearch }),
    ...(typeFilter && { type: typeFilter }),
    ...(debouncedCce && { cce: debouncedCce }),
    ...(customerFilter && { customer: customerFilter }),
    ...(excludeCustomer && { excludeCustomer }),
    ...(overdueFilter && { overdue: overdueFilter }),
    ...(sortKey && { sort: sortKey, dir: sortDir }),
    page: String(page),
    limit: String(limit),
  }).toString();

  const listKey = ['fleet-listing', debouncedSearch, typeFilter, debouncedCce, customerFilter ?? '', excludeCustomer ?? '', overdueFilter, sortKey, sortDir, page];

  const { data, isLoading, isError, refetch } = useQuery<FleetResponse>({
    queryKey: listKey,
    queryFn: async () => {
      const res = await fetch(`/api/fleet?${queryString}`);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
  });

  const { stage: handleSave, save, discard, isDirty, count, saving } = useStagedEdits({
    queryKey: ['fleet-listing'],
    patchRow: async (id, fields) => {
      const res = await fetch('/api/fleet', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...fields }) });
      if (!res.ok) throw new Error('Save failed');
    },
    applyOptimistic: (old, id, field, value) => {
      const data = old as FleetResponse | undefined;
      if (!data) return old;
      return { ...data, data: data.data.map((v) => v.id === id ? { ...v, [field]: value } : v) };
    },
  });

  useUnsavedGuard(isDirty);

  const handleSort = useCallback((key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  }, [sortKey]);

  const vehicles = data?.data ?? [];
  const meta = data?.meta ?? { total: 0, page: 1, limit: 100, totalPages: 0 };

  return (
    <>
      <SaveBar count={count} saving={saving} onSave={save} onDiscard={discard} />
      <FleetListingToolbar
        search={search}
        typeFilter={typeFilter}
        overdueFilter={overdueFilter}
        cceFilter={cceFilter}
        onSearch={(v) => { setSearch(v); setPage(1); }}
        onType={(v) => { setTypeFilter(v); setPage(1); }}
        onOverdue={(v) => { setOverdueFilter(v); setPage(1); }}
        onCce={(v) => { setCceFilter(v); setPage(1); }}
        onClear={() => { setSearch(''); setTypeFilter(''); setCceFilter(''); setOverdueFilter(''); setPage(1); }}
        canCreate={canCreate}
        onCreate={() => setShowCreate(true)}
        total={meta.total}
        saving={saving}
      />

      <CreateVehicleModal
        title="New Vehicle"
        endpoint="/api/fleet"
        fields={FLEET_CREATE_FIELDS}
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={() => { void refetch(); }}
      />

      {isLoading ? (
        <div className="flex items-center justify-center py-16"><Spinner size="sm" /></div>
      ) : isError ? (
        <div className="px-4 py-8"><EmptyState tone="error" title="Failed to load fleet" /></div>
      ) : vehicles.length === 0 ? (
        <div className="px-4 py-8"><EmptyState title="No vehicles match" description="Adjust filters." /></div>
      ) : (
        <>
          {/* Desktop / Tablet table — gold list-page header band */}
          <div className="crm-list-table hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr>
                  <SortableTh label="Vehicle" columnKey="vehicleNumber" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} className="w-28" />
                  <SortableTh label="Customer" columnKey="customerName" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                  <SortableTh label="Model" columnKey="model" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                  <SortableTh label="CCE" columnKey="cceOwner" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                  <SortableTh label="Backup" columnKey="backupCce" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                  <SortableTh label="Salesperson" columnKey="salesman" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                  <SortableTh label="Servicing" columnKey="servicingOverdue" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} className="w-28" />
                  <th className="p-3 text-left label-th w-56">Dispatch</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {vehicles.map((v) => {
                  const isExpanded = expandedId === v.id;
                  const svcBadge = servicingBadge(s(v.servicingOverdue));

                  return (
                    <Fragment key={v.id}>
                      <tr
                        className={`cursor-pointer transition-colors ${isExpanded ? 'bg-amber-50/40' : 'hover:bg-amber-50/30'}`}
                        tabIndex={0}
                        onClick={() => setExpandedId(isExpanded ? null : v.id)}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setExpandedId(isExpanded ? null : v.id);
                          }
                        }}
                      >
                        <td className="px-3 py-2.5">
                          <span className="flex items-center gap-1.5">
                            <svg className={`size-3 text-neutral-400 transition-transform shrink-0 ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                            <span className="font-bold text-charcoal">{s(v.vehicleNumber)}</span>
                            {s(v.vehicleType) && <StatusBadge tone={vehicleTypeTone(s(v.vehicleType))} size="sm">{s(v.vehicleType)}</StatusBadge>}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-neutral-600 max-w-[200px] truncate" title={s(v.customerName)}>{s(v.customerName) || '—'}</td>
                        <td className="px-3 py-2.5 text-neutral-600 max-w-[200px] truncate" title={s(v.model)}>{s(v.model) || '—'}</td>
                        <td className="px-3 py-2.5 text-neutral-700 font-medium">{s(v.cceOwner) || '—'}</td>
                        <td className="px-3 py-2.5 text-neutral-500">{s(v.backupCce) || '—'}</td>
                        <td className="px-3 py-2.5 text-neutral-500">{displaySalesperson(s(v.salesman))}</td>
                        <td className="px-3 py-2.5">
                          {svcBadge ? <StatusBadge tone={svcBadge.tone} size="sm">{svcBadge.text}</StatusBadge> : <span className="text-neutral-300">—</span>}
                        </td>
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          <DispatchCell
                            vehicleNumber={s(v.vehicleNumber)}
                            vehicleModel={s(v.model)}
                            customerName={s(v.customerName)}
                            cceOwner={s(v.cceOwner)}
                            mode={dispatchMode}
                          />
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr>
                          <td colSpan={8} className="p-0" onClick={(e) => e.stopPropagation()}>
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

          {/* Mobile cards */}
          <div className="md:hidden divide-y divide-neutral-100">
            {vehicles.map((v) => {
              const svcBadge = servicingBadge(s(v.servicingOverdue));
              return (
                <div
                  key={v.id}
                  className="px-4 py-3 space-y-1 cursor-pointer hover:bg-neutral-50/50 min-h-[44px]"
                  onClick={() => setExpandedId(expandedId === v.id ? null : v.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setExpandedId(expandedId === v.id ? null : v.id);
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
                        <span className="font-bold text-charcoal text-sm">{s(v.vehicleNumber)}</span>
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
                            <InfoCell label="Last SVC" value={s(v.lastServicingDate)} />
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

          <TablePager
            page={page}
            pageCount={meta.totalPages}
            pageSize={limit}
            total={meta.total}
            onPage={setPage}
          />
        </>
      )}
    </>
  );
}


/** Filters — shared toolbar anatomy (matches GenericFleetTab). */
function FleetListingToolbar({
  search,
  typeFilter,
  overdueFilter,
  cceFilter,
  onSearch,
  onType,
  onOverdue,
  onCce,
  onClear,
  canCreate,
  onCreate,
  total,
  saving,
}: {
  search: string;
  typeFilter: string;
  overdueFilter: string;
  cceFilter: string;
  onSearch: (v: string) => void;
  onType: (v: string) => void;
  onOverdue: (v: string) => void;
  onCce: (v: string) => void;
  onClear: () => void;
  canCreate: boolean;
  onCreate: () => void;
  total: number;
  saving: boolean;
}) {
  return (
    <div className="border-b border-neutral-100 px-4 py-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <SearchInput
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          aria-label="Search vehicles"
          placeholder="Search plate, model, customer, CCE..."
          className="sm:max-w-xs sm:flex-1"
        />
        <Select
          aria-label="Filter by vehicle type"
          selectSize="sm"
          value={typeFilter}
          onChange={(e) => onType(e.target.value)}
          options={[
            { label: 'All types', value: '' },
            { label: 'PV', value: 'PV' },
            { label: 'CV', value: 'CV' },
            { label: 'BV', value: 'BV' },
          ]}
          className="sm:w-32"
        />
        <Select
          aria-label="Filter by servicing status"
          selectSize="sm"
          value={overdueFilter}
          onChange={(e) => onOverdue(e.target.value)}
          options={[
            { label: 'All servicing', value: '' },
            { label: 'Overdue / Due', value: 'servicing' },
          ]}
          className="sm:w-36"
        />
        <Input
          inputSize="sm"
          value={cceFilter}
          onChange={(e) => onCce(e.target.value)}
          aria-label="Filter by CCE"
          placeholder="Filter CCE..."
          className="sm:w-28"
        />
        {(search || typeFilter || cceFilter || overdueFilter) && (
          <Button variant="ghost" size="sm" onClick={onClear}>Clear filters</Button>
        )}
        {canCreate && <Button variant="primary" size="sm" onClick={onCreate}>+ New Vehicle</Button>}
        <span className="text-xs text-neutral-500 sm:ml-auto">{total.toLocaleString()} vehicles{saving && ' • Saving...'}</span>
      </div>
    </div>
  );
}
