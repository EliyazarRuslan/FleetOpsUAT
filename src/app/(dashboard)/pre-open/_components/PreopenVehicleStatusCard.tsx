'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { toast } from '@/components/ui/Toast';
import { plainErrorMessage } from '@/components/ui/errorMessage';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { PREOPEN_STATUS_CHOICES, type PreopenStatusChoice } from '@/lib/preopen/vehicleStatus';
import { PREOPEN_MODULE } from '@/lib/preopen/types';
import { useVehicleStatusConfirm, type PreopenCheckDetail } from '../_lib/api';
import PreopenSection from './PreopenSection';

interface PreopenVehicleStatusCardProps {
  view: PreopenCheckDetail;
}

const AVAILABLE_NOTE = 'Setting Available clears any replacement cover on this vehicle.';

/**
 * The availability-register suggestion for the check's plate (Pending QC while
 * the check is live, Available once QC passed) → Confirm. The register is the
 * only thing written (patchVehicleAvailability on the server); gated like the
 * server: preopen:manage-actions and the vehicle-availability `status` field.
 * Hidden once the check is consumed or lapsed (no suggestion).
 */
export default function PreopenVehicleStatusCard({ view }: PreopenVehicleStatusCardProps) {
  const preopen = useModulePermissions(PREOPEN_MODULE);
  const availability = useModulePermissions('vehicle-availability');
  const confirm = useVehicleStatusConfirm(view);
  // The CCE's pick; until they choose, the server's suggestion.
  const [picked, setPicked] = useState<PreopenStatusChoice | null>(null);
  const suggested = view.suggestedStatus;
  if (suggested === null) return null;
  const choice = picked ?? suggested;
  const canConfirm = preopen.canDo('preopen:manage-actions') && availability.canEdit('status');

  return (
    <PreopenSection
      title="Vehicle status"
      aside={<StatusBadge tone={suggested === 'Available' ? 'success' : 'warning'} size="sm">{`Suggested: ${suggested}`}</StatusBadge>}
    >
      {view.confirmedStatus && (
        <p className="text-sm text-neutral-600">Confirmed: <span className="font-semibold text-ink">{view.confirmedStatus}</span></p>
      )}
      <fieldset className="flex flex-wrap items-center gap-3" disabled={!canConfirm || confirm.isPending}>
        <legend className="sr-only">{`Availability status for ${view.vehicleNumber}`}</legend>
        {PREOPEN_STATUS_CHOICES.map((s) => (
          <label key={s} className="flex items-center gap-2 text-sm text-ink">
            <input type="radio" name={`preopen-vehicle-status-${view.id}`} value={s} checked={choice === s} onChange={() => setPicked(s)} />
            {s}
          </label>
        ))}
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="ml-auto"
          loading={confirm.isPending}
          disabled={!canConfirm || confirm.isPending}
          title={canConfirm ? undefined : 'You cannot edit the vehicle availability status'}
          onClick={() => confirm.mutate(choice, {
            onSuccess: () => toast.success(`${view.vehicleNumber} set to ${choice}`),
            onError: (error) => toast.error(plainErrorMessage(error)),
          })}
        >
          Confirm status
        </Button>
      </fieldset>
      {choice === 'Available' && <p className="text-xs text-neutral-500">{AVAILABLE_NOTE}</p>}
    </PreopenSection>
  );
}
