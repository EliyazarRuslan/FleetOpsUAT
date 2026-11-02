'use client';

import { useId } from 'react';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import { REPAIR_TYPES, notPermitted, type CheckInDraft } from './workshopJobs';

interface CheckInFormProps {
  draft: CheckInDraft;
  onPatch: (patch: Partial<CheckInDraft>) => void;
  onSubmit: () => void;
  onCancel: () => void;
  isPending: boolean;
  /** Mutation error message, or null when there is none. */
  error: string | null;
  canCheckIn: boolean;
}

/** "Check-in Vehicle to Workshop" card. Draft state is owned by the page so
 *  values survive closing and reopening the card. */
export default function CheckInForm({ draft, onPatch, onSubmit, onCancel, isPending, error, canCheckIn }: CheckInFormProps) {
  const wsVehicleId = useId();
  const wsNameId = useId();
  const wsRepairTypeId = useId();
  const wsMileageId = useId();
  const wsNotesId = useId();

  return (
    <div className="card p-5">
      <h3 className="text-sm font-semibold text-ink">Check-in Vehicle to Workshop</h3>
      <form
        onSubmit={(e) => {
          // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission
          e.preventDefault();
          onSubmit();
        }}
        className="mt-4 grid gap-3 grid-cols-1 sm:grid-cols-2"
      >
        <Input id={wsVehicleId} label="Vehicle Plate" required type="text" value={draft.vehicleNumber} onChange={(e) => onPatch({ vehicleNumber: e.target.value.toUpperCase() })} placeholder="e.g. SNU8247B" />
        <Input id={wsNameId} label="Workshop Name" required type="text" value={draft.workshopName} onChange={(e) => onPatch({ workshopName: e.target.value })} placeholder="e.g. DPS Pandan" />
        <Select id={wsRepairTypeId} label="Repair Type" value={draft.repairType} onChange={(e) => onPatch({ repairType: e.target.value })} options={REPAIR_TYPES} />
        <Input id={wsMileageId} label="Mileage In" type="number" value={draft.mileageIn} onChange={(e) => onPatch({ mileageIn: e.target.value })} placeholder="e.g. 50000" />
        <div className="sm:col-span-2">
          <Textarea id={wsNotesId} label="Notes" rows={3} value={draft.wsNotes} onChange={(e) => onPatch({ wsNotes: e.target.value })} placeholder="Optional remarks..." />
        </div>
        <div className="sm:col-span-2 flex gap-2">
          <Button
            type="submit"
            disabled={isPending || !canCheckIn}
            title={notPermitted(canCheckIn)}
          >
            {isPending ? 'Creating...' : 'Check In'}
          </Button>
          <Button variant="outline" onClick={onCancel}>Cancel</Button>
        </div>
        {error !== null && <p className="col-span-4 text-xs text-[var(--status-danger-fg)]">{error}</p>}
      </form>
    </div>
  );
}
