'use client';

import { useId } from 'react';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import Select from '@/components/ui/Select';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { useMissingFields } from '@/components/ui/form/missingFields';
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

/** "Check in vehicle" modal. Draft state is owned by the page so values
 *  survive closing and reopening — which is why it needs no discard guard. */
export default function CheckInForm({ draft, onPatch, onSubmit, onCancel, isPending, error, canCheckIn }: CheckInFormProps) {
  const wsVehicleId = useId();
  const wsNameId = useId();
  const wsRepairTypeId = useId();
  const wsMileageId = useId();
  const wsNotesId = useId();
  const formId = useId();
  const missing = useMissingFields([
    { label: 'Vehicle plate', value: draft.vehicleNumber },
    { label: 'Workshop', value: draft.workshopName },
  ]);

  return (
    <Modal
      open
      onClose={onCancel}
      title="Check in vehicle"
      description="Opens a workshop job for this vehicle."
      footer={
        <ModalFooter
          primaryLabel={isPending ? 'Creating…' : 'Check in'}
          form={formId}
          loading={isPending}
          disabled={!canCheckIn || missing.length > 0}
          primaryTitle={notPermitted(canCheckIn)}
          hint={<SubmitHint id={`${formId}-missing`} missing={missing} />}
          primaryDescribedBy={missing.length ? `${formId}-missing` : undefined}
        />
      }
    >
      <form
        id={formId}
        onSubmit={(e) => {
          // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission
          e.preventDefault();
          onSubmit();
        }}
        className="grid gap-3 grid-cols-1 sm:grid-cols-2"
      >
        {/* A plate outside the fleet list is accepted only via the explicit "Use 'x'" row. */}
        <LookupCombobox kind="plate" id={wsVehicleId} label="Vehicle plate" required value={draft.vehicleNumber} onChange={(v) => onPatch({ vehicleNumber: v.toUpperCase() })} placeholder="Search plate, e.g. SNU8247B" />
        <LookupCombobox kind="workshop" id={wsNameId} label="Workshop" required value={draft.workshopName} onChange={(v) => onPatch({ workshopName: v })} placeholder="Search workshop" />
        <Select id={wsRepairTypeId} label="Repair type" value={draft.repairType} onChange={(e) => onPatch({ repairType: e.target.value })} options={REPAIR_TYPES} />
        <Input id={wsMileageId} label="Mileage in" unit="km" type="number" min={0} inputMode="numeric" value={draft.mileageIn} onChange={(e) => onPatch({ mileageIn: e.target.value })} placeholder="e.g. 50000" />
        <div className="sm:col-span-2">
          <Textarea id={wsNotesId} label="Notes" rows={3} value={draft.wsNotes} onChange={(e) => onPatch({ wsNotes: e.target.value })} placeholder="Optional remarks..." />
        </div>
        {error !== null && <p role="alert" className="sm:col-span-2 text-xs text-[var(--status-danger-fg)]">{error}</p>}
      </form>
    </Modal>
  );
}
