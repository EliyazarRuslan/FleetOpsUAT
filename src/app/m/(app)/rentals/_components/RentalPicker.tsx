'use client';

import Dialog from '@/components/ui/Dialog';
import type { OpenRentalVehicle } from '@/lib/mobile/types';
import { RENTAL_MODE, type RentalMode } from '../_lib/rentalModes';

const ARROW: Record<RentalMode, string> = {
  'check-out': 'M4.5 19.5l15-15m0 0H8.25m11.25 0v11.25', // up-right: leaves
  'check-in': 'M19.5 4.5l-15 15m0 0h11.25m-11.25 0V8.25', // down-left: comes back
};

/** A big hand-out / receive-back choice — direction in words AND an arrow. */
export function ModeChoice({ mode, onClick, primary }: { mode: RentalMode; onClick: () => void; primary?: boolean }) {
  const copy = RENTAL_MODE[mode];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`interactive flex min-h-16 w-full items-center gap-4 rounded-lg border p-4 text-left ${
        primary ? 'border-charcoal bg-[var(--color-primary-50)]' : 'border-[var(--color-warm-border)] bg-white'
      }`}
    >
      <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-lg border border-[var(--color-warm-border)] bg-white text-charcoal">
        <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d={ARROW[mode]} />
        </svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-mobile-body font-semibold text-charcoal">{copy.action}</span>
        <span className="block text-mobile-support text-neutral-600">{copy.direction}</span>
      </span>
    </button>
  );
}

/** Assigned vehicles first — plate-led rows that open the hand-out / receive-back choice. */
export function VehicleList({ vehicles, onSelect }: { vehicles: OpenRentalVehicle[]; onSelect: (v: OpenRentalVehicle) => void }) {
  return (
    <section aria-labelledby="rental-assigned" className="flex flex-col gap-2">
      <h2 id="rental-assigned" className="m-0 text-mobile-label font-semibold uppercase tracking-label text-neutral-600">
        Assigned to you · {vehicles.length}
      </h2>
      <ul className="m-0 flex list-none flex-col gap-3 md:grid md:grid-cols-2 md:items-start p-0">
        {vehicles.map((vehicle) => (
          <li key={`${vehicle.jobId}-${vehicle.role}-${vehicle.vehicleNumber}`}>
            <button
              type="button"
              onClick={() => onSelect(vehicle)}
              className="interactive card flex w-full items-center gap-4 px-4 py-3 text-left hover:border-[var(--color-primary)]"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-lg font-bold tracking-label text-charcoal">{vehicle.vehicleNumber}</span>
                {vehicle.vehicleModel && (
                  <span className="block break-words text-mobile-support text-neutral-600">{vehicle.vehicleModel}</span>
                )}
                <span className="mt-1 block text-mobile-support text-neutral-600">
                  {vehicle.role === 'replacement' ? 'Replacement vehicle' : 'Primary vehicle'}
                  {vehicle.detailNo ? <> · Detail <span className="tabular-nums font-semibold">{vehicle.detailNo}</span></> : null}
                </span>
              </span>
              <span className="shrink-0 text-mobile-support font-semibold text-[var(--color-primary-accessible)]">Choose</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Bottom sheet: hand out vs receive back for the tapped vehicle. */
export function VehicleActionSheet({
  selected,
  onClose,
  onPick,
}: {
  selected: OpenRentalVehicle | null;
  onClose: () => void;
  onPick: (mode: RentalMode, vehicle: OpenRentalVehicle) => void;
}) {
  return (
    <Dialog
      isOpen={selected !== null}
      onClose={onClose}
      variant="sheet-bottom"
      ariaLabel="Hand out or receive back"
      header={
        selected ? (
          <div>
            <p className="text-mobile-label font-semibold uppercase tracking-label text-neutral-600">What are you doing?</p>
            <h2 className="text-xl font-bold tracking-label text-charcoal">{selected.vehicleNumber}</h2>
            {selected.detailNo && (
              <p className="text-mobile-support text-neutral-600">
                Detail No. <span className="tabular-nums font-semibold">{selected.detailNo}</span>
              </p>
            )}
          </div>
        ) : null
      }
    >
      {selected && (
        <div className="flex flex-col gap-3 px-1 pb-2">
          <ModeChoice mode="check-out" primary onClick={() => onPick('check-out', selected)} />
          <ModeChoice mode="check-in" onClick={() => onPick('check-in', selected)} />
        </div>
      )}
    </Dialog>
  );
}

/** What gets recorded — collapsed for repeat users, one tap to read. */
export function RecordExplainer() {
  return (
    <details className="group rounded-lg border border-[var(--color-warm-border)] bg-white/60">
      <summary className="interactive flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-mobile-support font-semibold text-charcoal">
        What you&apos;ll record
        <svg aria-hidden className="size-4 shrink-0 text-neutral-500 transition-transform group-open:rotate-180 motion-reduce:transition-none" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
        </svg>
      </summary>
      <ul className="m-0 flex list-disc flex-col gap-1 px-4 pb-4 pl-9 text-mobile-support text-neutral-700">
        <li>Vehicle number, mileage and fuel level</li>
        <li>Condition checklist and any damage notes</li>
        <li>Photos and the customer&apos;s confirmation</li>
      </ul>
    </details>
  );
}
