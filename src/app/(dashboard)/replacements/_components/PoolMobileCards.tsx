'use client';

import { fmtDate } from '@/lib/format/date';
import Button from '@/components/ui/Button';
import { VehicleStatusBadge } from '@/components/vehicle-availability/StatusPicker';
import { poolDaysOutClass } from '@/components/replacements/daysOut';
import { NO_EDIT_TITLE, s, type PoolRowContext, type ReplacementVehicle } from './poolTypes';

interface PoolMobileAssignActionProps {
  v: ReplacementVehicle;
  assignVehicle: string;
  canAssign: boolean;
  alreadyAssigned: boolean;
  isAssigning: boolean;
  canEdit: (field: string) => boolean;
  onAssign: (poolVehicleId: string) => void;
}

/** Primary action (assign-mode only). */
function PoolMobileAssignAction({ v, assignVehicle, canAssign, alreadyAssigned, isAssigning, canEdit, onAssign }: PoolMobileAssignActionProps) {
  return (
    <div className="px-4 pb-3">
      {canAssign ? (
        <Button
          variant="primary"
          size="md"
          loading={isAssigning}
          disabled={!canEdit('replacementFor')}
          title={canEdit('replacementFor') ? undefined : NO_EDIT_TITLE}
          onClick={() => onAssign(v.id)}
          className="w-full justify-center"
        >
          Assign {assignVehicle} → {v.vehicle}
        </Button>
      ) : alreadyAssigned ? (
        <div className="chip-success flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold">
          <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
          Already assigned to {v.replacementFor}
        </div>
      ) : null}
    </div>
  );
}

function PoolMobileCard({ v, row }: { v: ReplacementVehicle; row: PoolRowContext }) {
  const { assignVehicle, assigningId, onAssign, canEdit, onToggleExpanded } = row;
  const isAssigning = assigningId === v.id;
  // Assign-mode row gates: `canAssign` here is the per-row "can this vehicle
  // take the assignment" flag (not the module permission).
  const canAssign = Boolean(assignVehicle) && !v.replacementFor;
  const alreadyAssigned = Boolean(assignVehicle) && Boolean(v.replacementFor);

  return (
    <div>
      <button
        type="button"
        onClick={() => onToggleExpanded(v.id)}
        className="w-full text-left px-4 py-3 flex flex-col gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 focus-visible:ring-offset-[-2px]"
        aria-haspopup="dialog"
      >
        {/* Top row: vehicle + status */}
        <div className="flex items-start justify-between gap-3 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="whitespace-nowrap font-semibold text-sm tabular-nums text-charcoal">{v.vehicle}</span>
          </div>
          <VehicleStatusBadge status={v.status} size="md" />
        </div>

        {/* Model line */}
        {v.makeModel && (
          <p className="text-xs text-neutral-600 truncate">{s(v.makeModel)}</p>
        )}

        {/* Secondary: assigned-to + date */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500 min-w-0">
          {v.dateReadyToReturn && <span className="w-full font-medium text-charcoal">Ready to return: {fmtDate(v.dateReadyToReturn)}</span>}
          {v.replacementFor && (
            <span className="min-w-0 truncate">
              <span className="text-neutral-400">For:</span>{' '}
              <span className="text-neutral-700 font-medium">{s(v.replacementFor)}</span>
            </span>
          )}
          {v.dateOut && (
            <span className="whitespace-nowrap">
              <span className="text-neutral-400">Out:</span>{' '}
              {fmtDate(v.dateOut)}
            </span>
          )}
          {v.daysOut != null && (
            <span className={`whitespace-nowrap ${poolDaysOutClass(v.daysOut)}`}>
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
        <PoolMobileAssignAction
          v={v}
          assignVehicle={assignVehicle}
          canAssign={canAssign}
          alreadyAssigned={alreadyAssigned}
          isAssigning={isAssigning}
          canEdit={canEdit}
          onAssign={onAssign}
        />
      )}
    </div>
  );
}

/** Mobile cards — below md. */
export default function PoolMobileCards({ pageVehicles, row }: { pageVehicles: ReplacementVehicle[]; row: PoolRowContext }) {
  return (
    <div className="md:hidden divide-y divide-neutral-100">
      {pageVehicles.map((v) => (
        <PoolMobileCard key={v.id} v={v} row={row} />
      ))}
    </div>
  );
}
