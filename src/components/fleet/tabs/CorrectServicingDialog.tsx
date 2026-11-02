'use client';

import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import { todaySg } from '@/lib/sgTime';
import {
  MAX_REASON, MIN_REASON, odometerLine, useCorrectServicing, type ServicingVehicle,
} from './useCorrectServicing';

const INPUT = 'h-9 w-full rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-3 text-sm';

function FigureInputs({ mileage, setMileage, date, setDate }: {
  mileage: string; setMileage: (v: string) => void; date: string; setDate: (v: string) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <label className="flex flex-col gap-1.5">
        <span className="label-th">Mileage (km)</span>
        <input aria-label="Last servicing mileage" value={mileage} inputMode="numeric" onChange={(e) => setMileage(e.target.value)} className={`${INPUT} font-mono tabular-nums`} />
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
    <label className="flex flex-col gap-1.5">
      <span className="label-th">Reason for correction <span className="text-[var(--status-danger-fg)]">*</span></span>
      <textarea
        aria-label="Reason for correction"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        rows={3}
        maxLength={MAX_REASON}
        placeholder="e.g. Workshop invoice shows 116,000 km on 20 Sep — sheet carried the wrong figure."
        className="w-full resize-y rounded-md border border-[var(--color-warm-border)] bg-surface-raised p-3 text-sm"
      />
      <span className={`text-right text-2xs tabular-nums ${short ? 'text-neutral-400' : 'text-neutral-500'}`}>
        {short ? `${MIN_REASON - trimmed.length} more to go · ` : ''}{reason.length}/{MAX_REASON}
      </span>
    </label>
  );
}

/** The server refused the mileage as above the latest odometer; the CCE can override. */
function ConflictNotice({ message }: { message: string }) {
  return (
    <div role="alert" className="rounded-md border border-[var(--color-warning)]/40 bg-[var(--color-cream)] px-3 py-2 text-sm text-[var(--status-warning-fg)]">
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

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      variant="modal"
      size="sm"
      blockBackdropClose={f.trimmed.length > 0}
      header={
        <div className="min-w-0">
          <p className="text-[length:var(--text-3xs)] font-semibold uppercase tracking-[var(--tracking-eyebrow)] text-neutral-400">Correct last servicing</p>
          <h2 className="truncate text-base font-semibold text-ink">{vehicle.vehicleNumber}</h2>
        </div>
      }
    >
      <div className="space-y-4 px-6 py-5">
        <FigureInputs mileage={f.mileage} setMileage={f.setMileage} date={f.date} setDate={f.setDate} />
        <p className="text-xs text-neutral-500">{odometerLine(f.hint)}</p>
        {f.fieldError && <p role="alert" className="text-xs text-[var(--status-danger-fg)]">{f.fieldError}</p>}
        <ReasonField reason={f.reason} trimmed={f.trimmed} setReason={f.setReason} />
        {f.conflict && <ConflictNotice message={f.conflict} />}
        {f.error && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{f.error}</p>}
        <div className="flex justify-end gap-2 border-t border-neutral-100 pt-4">
          <Button variant="outline" onClick={onClose} disabled={f.saving}>Cancel</Button>
          {f.conflict
            ? <Button variant="warning" loading={f.saving} onClick={() => f.submit(true)} aria-label="Confirm anyway">Confirm anyway</Button>
            : <Button loading={f.saving} disabled={f.saveDisabled} onClick={() => f.submit(false)} aria-label="Save correction">Save</Button>}
        </div>
      </div>
    </Dialog>
  );
}
