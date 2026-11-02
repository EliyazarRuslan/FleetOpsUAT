'use client';

import { useState } from 'react';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { fmtDisplayDateTime } from '@/lib/display';
import { MissingValue } from '@/components/ui/record/RecordField';
import CorrectServicingDialog from './CorrectServicingDialog';
import { dateWithKm, s } from './fleetListing.helpers';
import type { FleetVehicle } from './fleetListingTypes';

/**
 * "Last SVC" on the Fleet row: the read-only figure, an Edit affordance for
 * roles holding fleet-listing::correct-servicing, and the provenance line
 * once a CCE has corrected it by hand (so the next reader knows the sheet
 * was overridden, by whom and why).
 *
 * Renders a dt/dd pair, so it sits inside a `RecordFieldGrid`. Display only:
 * the dialog still receives the raw stored date and mileage.
 */
export default function LastServicingField({ v }: { v: FleetVehicle }) {
  const { canDo } = useModulePermissions('fleet-listing');
  const [open, setOpen] = useState(false);
  const date = s(v.lastServicingDate);
  const km = s(v.lastServicingMileage);
  const value = dateWithKm(date, km);
  const manual = s(v.lastServicingSource) === 'MANUAL';
  const canCorrect = canDo('correct-servicing');

  return (
    <div className="min-w-0">
      <dt className="label-th">Last SVC</dt>
      <dd className="min-w-0">
        <div className="mt-0.5 flex min-w-0 items-start gap-2">
          <span className="block min-h-8 w-full min-w-0 flex-1 break-words rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-xs text-neutral-600 [overflow-wrap:anywhere]">
            {value || <MissingValue source={missingSource(date, km)} />}
          </span>
          {canCorrect && (
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-label="Edit last servicing"
              className="interactive mt-1.5 shrink-0 text-2xs font-semibold uppercase tracking-[var(--tracking-label)] text-[var(--color-primary-accessible)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              Edit
            </button>
          )}
        </div>
        {manual && (
          <p className="mt-1 text-2xs leading-snug text-neutral-400" data-testid="last-servicing-provenance">
            Corrected by {s(v.lastServicingEditedBy) || 'unknown'}
            {v.lastServicingEditedAt ? ` · ${fmtDisplayDateTime(v.lastServicingEditedAt)}` : ''}
            {s(v.lastServicingEditReason) ? ` · “${s(v.lastServicingEditReason)}”` : ''}
          </p>
        )}
      </dd>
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

/** The stored placeholder (e.g. "#N/A") behind a missing figure, quoted as written for the tooltip. */
function missingSource(date: string, km: string): string | undefined {
  return [date, km].map((part) => part.trim()).find((part) => part !== '') || undefined;
}
