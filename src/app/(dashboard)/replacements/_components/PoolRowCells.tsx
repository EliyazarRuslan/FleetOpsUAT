'use client';

import Spinner from '@/components/ui/spinner';
import StatusPicker from '@/components/vehicle-availability/StatusPicker';
import { poolDaysOutClass } from '@/components/replacements/daysOut';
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
          aria-label={`Assign ${assignVehicle} to ${v.vehicle}`}
          // flat-allow: button — assign checkbox
          className="dashboard-touch group/assign size-5 rounded border-2 enabled:border-neutral-300 enabled:hover:border-ink enabled:hover:bg-ink/5 transition-colors flex items-center justify-center disabled:cursor-not-allowed disabled:border-warm-border disabled:bg-disabled-bg"
          title={!canAssign ? NO_ACTION_TITLE : canEdit('replacementFor') ? `Assign ${assignVehicle} to ${v.vehicle}` : NO_EDIT_TITLE}
        >
          {isAssigning ? (
            <Spinner size="sm" className="size-3 group-disabled/assign:border-disabled-fg group-disabled/assign:border-t-transparent" />
          ) : null}
        </button>
      ) : (
        <span className="text-xs text-decor" title={`Already assigned to ${v.replacementFor}`}>
          <svg className="size-4 text-[var(--status-success-fg)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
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

/** Inline status pill (lg + md tables) — the full label always shows. */
export function PoolStatusSelect({ v, canEdit, onSave }: PoolStatusSelectProps) {
  return (
    <StatusPicker
      value={v.status}
      options={STATUS_OPTIONS}
      onChange={(next) => onSave(v.id, 'status', next)}
      disabled={!canEdit('status')}
      ariaLabel={`Status for ${v.vehicle}`}
    />
  );
}

/** "Nd" value — red only past POOL_DAYS_OUT_ALERT_DAYS — or an em dash when the vehicle isn't out. */
export function DaysOutValue({ daysOut }: { daysOut: number | null }) {
  return daysOut != null ? (
    <span className={poolDaysOutClass(daysOut)}>
      {daysOut}d
    </span>
  ) : '—';
}
