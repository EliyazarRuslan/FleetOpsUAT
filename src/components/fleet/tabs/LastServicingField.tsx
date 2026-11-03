'use client';

import { useState } from 'react';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import { MissingValue } from '@/components/ui/record/RecordField';
import { FLEET_MISSING_TOKENS, fmtDisplayDate, fmtDisplayDateTime, isMissing } from '@/lib/display';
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
  // A confirmed spreadsheet "#N/A" is missing, never part of the figure.
  const dateText = isMissing(date, FLEET_MISSING_TOKENS) ? '' : fmtDisplayDate(date, '');
  const kmText = isMissing(km, FLEET_MISSING_TOKENS) ? '' : `${km} km`;
  const value = dateText && kmText ? `${dateText} (${kmText})` : dateText || kmText;
  const manual = s(v.lastServicingSource) === 'MANUAL';
  const canCorrect = canDo('correct-servicing');

  return (
    // dt/dd pair: sits in a RecordFieldGrid beside the other servicing facts.
    <div className="min-w-0">
      <dt className="flex items-center justify-between gap-2">
        <span className="label-th">Last SVC</span>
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
      </dt>
      <dd className="min-w-0">
      <div className="mt-0.5 min-h-8 w-full rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-xs text-neutral-600 whitespace-pre-wrap break-words">{value || <MissingValue source={date || km || undefined} />}</div>
      {manual && (
        <p className="mt-1 text-xs leading-snug text-neutral-500" data-testid="last-servicing-provenance">
          Corrected by {s(v.lastServicingEditedBy) ? name(s(v.lastServicingEditedBy)) : 'unknown'}
          {v.lastServicingEditedAt ? ` · ${fmtDisplayDateTime(s(v.lastServicingEditedAt))}` : ''}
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
