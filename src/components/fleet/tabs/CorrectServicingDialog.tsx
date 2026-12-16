'use client';

import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
import FieldLabel from '@/components/ui/form/FieldLabel';
import { todaySg } from '@/lib/sgTime';
import {
  MAX_REASON, MIN_REASON, odometerLine, useCorrectServicing, type ServicingVehicle,
} from './useCorrectServicing';

// flat-allow: dialog input
const INPUT = 'h-9 w-full rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-3 text-sm';

function FigureInputs({ mileage, setMileage, date, setDate }: {
  mileage: string; setMileage: (v: string) => void; date: string; setDate: (v: string) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <label className="flex flex-col gap-1.5">
        <span className="label-th">Mileage (km)</span>
        <input aria-label="Last servicing mileage" value={mileage} inputMode="numeric" onChange={(e) => setMileage(e.target.value)} className={`${INPUT} tabular-nums`} />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="label-th">Date</span>
        <input type="date" aria-label="Last servicing date" value={date} max={todaySg()} onChange={(e) => setDate(e.target.value)} className={INPUT} />
      </label>
    </div>
  );
}

function ReasonField({ reason, trimmed, setReason }: { reason: string; trimmed: string; setReason: (v: string) => void }) {
  const short = trimmed.length < MIN_REASON;
  return (
    <div className="flex flex-col gap-1.5">
      <FieldLabel label="Reason for correction" required htmlFor="correct-servicing-reason" />
      <textarea
        id="correct-servicing-reason"
        aria-label="Reason for correction"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        rows={3}
        maxLength={MAX_REASON}
        placeholder="e.g. Workshop invoice shows 116,000 km on 20 Sep — sheet carried the wrong figure."
        // flat-allow: dialog input
        className="w-full resize-y rounded-md border border-[var(--color-warm-border)] bg-surface-raised p-3 text-sm"
      />
      <span className={`text-right text-xs tabular-nums ${short ? 'text-neutral-500' : 'text-neutral-500'}`}>
        {short ? `${MIN_REASON - trimmed.length} more to go · ` : ''}{reason.length}/{MAX_REASON}
      </span>
    </div>
  );
}

/** The server refused the mileage as above the latest odometer; the CCE can override. */
function ConflictNotice({ message }: { message: string }) {
  return (
    <div role="alert" className="border-l-2 border-[var(--color-warning)] bg-[var(--color-cream)] px-3 py-2 text-sm text-[var(--status-warning-fg)]">
      {message}
    </div>
  );
}

/**
 * CCE corrects the Fleet row's Last Servicing (mileage + date) with a
 * mandatory reason. The server refuses a mileage above the latest CCR
 * odometer reading until the CCE confirms it; the dialog turns that 409 into
 * a "Confirm anyway" step rather than a dead end.
 */
export default function CorrectServicingDialog({ vehicle, isOpen, onClose }: {
  vehicle: ServicingVehicle;
  isOpen: boolean;
  onClose: () => void;
}) {
  const f = useCorrectServicing(vehicle, isOpen, onClose);
  const footer = f.conflict
    ? <ModalFooter primaryLabel="Confirm anyway" primaryVariant="warning" loading={f.saving} onPrimary={() => f.submit(true)} />
    : <ModalFooter primaryLabel="Save correction" loading={f.saving} disabled={f.saveDisabled} onPrimary={() => f.submit(false)} />;

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="sm"
      title={modalTitle('Correct last servicing', vehicle.vehicleNumber)}
      dirty={f.trimmed.length > 0 && !f.saving}
      footer={footer}
    >
      <div className="space-y-4">
        <FigureInputs mileage={f.mileage} setMileage={f.setMileage} date={f.date} setDate={f.setDate} />
        <p className="text-xs text-neutral-500">{odometerLine(f.hint)}</p>
        {f.fieldError && <p role="alert" className="text-xs text-[var(--status-danger-fg)]">{f.fieldError}</p>}
        <ReasonField reason={f.reason} trimmed={f.trimmed} setReason={f.setReason} />
        {f.conflict && <ConflictNotice message={f.conflict} />}
        {f.error && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{f.error}</p>}
      </div>
    </Modal>
  );
}
