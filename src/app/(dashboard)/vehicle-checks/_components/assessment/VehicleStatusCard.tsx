'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { toast } from '@/components/ui/Toast';
import { plainErrorMessage } from '@/components/ui/errorMessage';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { SETTLED_STATUSES, VEHICLE_STATUS_CHOICES, type VehicleStatusChoice } from '@/lib/damageBilling/settlement';
import { useSettleActions } from '../../_lib/assessment/settle';
import type { AssessmentView } from '../../_lib/assessment/types';
import AssessmentPanel from './AssessmentPanel';
import WorkshopStart from './WorkshopStart';

interface VehicleStatusCardProps {
  view: AssessmentView;
  /** damage:assess or damage:send. */
  canAct: boolean;
}

/**
 * After sending (or a no-charge close): the suggested availability status
 * (Available when nothing needs bodywork, else Pending Repair) → Confirm, and
 * "Start workshop job". Gated by the vehicle-availability status field and
 * workshop check-in permissions, as the server enforces.
 */
export default function VehicleStatusCard({ view, canAct }: VehicleStatusCardProps) {
  const availability = useModulePermissions('vehicle-availability');
  const workshopPerms = useModulePermissions('workshop');
  const { vehicleStatus } = useSettleActions(view);
  // The CCE's pick; until they choose, the server's suggestion.
  const [picked, setPicked] = useState<VehicleStatusChoice | null>(null);
  const choice = picked ?? view.suggestedStatus;
  if (!SETTLED_STATUSES.has(view.status) && view.status !== 'NO_CHARGE') return null;
  const canConfirm = canAct && availability.canEdit('status');

  return (
    <AssessmentPanel
      title="Vehicle status"
      aside={<StatusBadge tone={view.suggestedStatus === 'Available' ? 'success' : 'warning'} size="sm">Suggested: {view.suggestedStatus}</StatusBadge>}
    >
      {view.confirmedStatus && <p className="text-sm text-neutral-600">Confirmed: <span className="font-semibold text-charcoal">{view.confirmedStatus}</span></p>}
      <fieldset className="flex flex-wrap items-center gap-3" disabled={!canConfirm || vehicleStatus.isPending}>
        <legend className="sr-only">Availability status for {view.vehicleNumber}</legend>
        {VEHICLE_STATUS_CHOICES.map((s) => (
          <label key={s} className="flex items-center gap-2 text-sm text-charcoal">
            <input type="radio" name={`vehicle-status-${view.id}`} value={s} checked={choice === s} onChange={() => setPicked(s)} />
            {s}
          </label>
        ))}
        <Button
          variant="primary"
          size="sm"
          className="ml-auto"
          loading={vehicleStatus.isPending}
          disabled={!canConfirm || vehicleStatus.isPending}
          title={canConfirm ? undefined : 'You cannot edit the vehicle availability status'}
          onClick={() => vehicleStatus.mutate(choice, {
            onSuccess: () => toast.success(`${view.vehicleNumber} set to ${choice}`),
            onError: (error) => toast.error(plainErrorMessage(error)),
          })}
        >
          Confirm status
        </Button>
      </fieldset>
      {canAct && (
        <WorkshopStart view={view} canStart={workshopPerms.canDo('check-in')} canPickVendor={workshopPerms.canDo('status-change')} />
      )}
    </AssessmentPanel>
  );
}
