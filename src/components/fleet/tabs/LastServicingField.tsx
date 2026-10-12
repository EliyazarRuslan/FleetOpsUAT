'use client';

import { useState } from 'react';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import { fmtDate } from '@/lib/format/date';
import CorrectServicingDialog from './CorrectServicingDialog';
import { s } from './fleetListing.helpers';
import type { FleetVehicle } from './fleetListingTypes';

/**
 * "Last SVC" on the Fleet row: the read-only figure, an Edit affordance for
 * roles holding fleet-listing::correct-servicing, and the provenance line
 * once a CCE has corrected it by hand (so the next reader knows the sheet
 * was overridden, by whom and why).
 */
export default function LastServicingField({ v }: { v: FleetVehicle }) {
  const { canDo } = useModulePermissions('fleet-listing');
  const { name } = usePeopleDirectory();
  const [open, setOpen] = useState(false);
  const date = s(v.lastServicingDate);
  const km = s(v.lastServicingMileage);
  const value = date ? `${date} (${km} km)` : km ? `${km} km` : '';
  const manual = s(v.lastServicingSource) === 'MANUAL';
  const canCorrect = canDo('correct-servicing');

  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="label-th text-neutral-400">Last SVC</span>
        {canCorrect && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Edit last servicing"
            className="interactive text-xs font-semibold text-[var(--color-primary-accessible)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            Edit
          </button>
        )}
      </div>
      <div className="mt-0.5 min-h-8 w-full rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-xs text-neutral-600 whitespace-pre-wrap break-words">{value || '—'}</div>
      {manual && (
        <p className="mt-1 text-xs leading-snug text-neutral-500" data-testid="last-servicing-provenance">
          Corrected by {s(v.lastServicingEditedBy) ? name(s(v.lastServicingEditedBy)) : 'unknown'}
          {v.lastServicingEditedAt ? ` · ${fmtDate(s(v.lastServicingEditedAt))}` : ''}
          {s(v.lastServicingEditReason) ? ` · “${s(v.lastServicingEditReason)}”` : ''}
        </p>
      )}
      {open && (
        <CorrectServicingDialog
          key={v.id}
          isOpen={open}
          onClose={() => setOpen(false)}
          vehicle={{ id: v.id, vehicleNumber: s(v.vehicleNumber), lastServicingMileage: km, lastServicingDate: date }}
        />
      )}
    </div>
  );
}
