'use client';

import Spinner from '@/components/ui/spinner';
import { poolStatusPill } from '@/components/replacements/poolStatus';
import { agingClass } from '../../_lib/agingClass';
import { NO_ACTION_TITLE, NO_EDIT_TITLE, STATUS_OPTIONS, type ReplacementVehicle } from './poolTypes';

interface PoolAssignCellProps {
  v: ReplacementVehicle;
  assignVehicle: string;
  isAssigning: boolean;
  onAssign: (poolVehicleId: string) => void;
  canEdit: (field: string) => boolean;
  canAssign: boolean;
}

/** Assign-mode leading cell (lg + md tables): checkbox to assign, or a tick when already covering. */
export function PoolAssignCell({ v, assignVehicle, isAssigning, onAssign, canEdit, canAssign }: PoolAssignCellProps) {
  return (
    <td className="px-3 py-2.5 text-center align-middle" onClick={(e) => e.stopPropagation()}>
      {!v.replacementFor ? (
        <button
          type="button"
          onClick={() => onAssign(v.id)}
          disabled={!canEdit('replacementFor') || !canAssign}
          className="size-5 rounded border-2 border-neutral-300 hover:border-ink hover:bg-charcoal/5 transition-colors flex items-center justify-center disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-neutral-300 disabled:hover:bg-transparent"
          title={!canAssign ? NO_ACTION_TITLE : canEdit('replacementFor') ? `Assign ${assignVehicle} to ${v.vehicle}` : NO_EDIT_TITLE}
        >
          {isAssigning ? (
            <Spinner size="sm" className="size-3" />
          ) : null}
        </button>
      ) : (
        <span className="text-xs text-neutral-400" title={`Already assigned to ${v.replacementFor}`}>
          <svg className="size-4 text-[var(--status-success-fg)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
        </span>
      )}
    </td>
  );
}

interface PoolStatusSelectProps {
  v: ReplacementVehicle;
  canEdit: (field: string) => boolean;
  onSave: (id: string, key: string, val: string) => void;
}

/** Inline status pill `<select>` (lg + md tables). */
export function PoolStatusSelect({ v, canEdit, onSave }: PoolStatusSelectProps) {
  return (
    <select
      aria-label={`Status for ${v.vehicle}`}
      value={v.status}
      disabled={!canEdit('status')}
      title={canEdit('status') ? undefined : NO_EDIT_TITLE}
      onChange={(e) => onSave(v.id, 'status', e.target.value)}
      className={`h-6 w-full max-w-full rounded-lg border-0 px-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/40 focus-visible:ring-offset-1 ${poolStatusPill(v.status)} ${canEdit('status') ? '' : 'cursor-not-allowed opacity-50'}`}
    >
      {STATUS_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
    </select>
  );
}

/** Row-expand chevron; rotates when the row detail is open. */
export function ExpandChevron({ isExpanded }: { isExpanded: boolean }) {
  return (
    <svg className={`size-3 text-neutral-400 shrink-0 transition-transform ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
  );
}

/** Aging-tinted "Nd" value, or an em dash when the vehicle isn't out. */
export function DaysOutValue({ daysOut }: { daysOut: number | null }) {
  return daysOut != null ? (
    <span className={`font-semibold ${agingClass(daysOut)}`}>
      {daysOut}d
    </span>
  ) : '—';
}
