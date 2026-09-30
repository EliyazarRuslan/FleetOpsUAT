import { rentalStateOf, RENTAL_STATE_LABEL, type RentalState } from '@/lib/rentalState';

const TONE: Record<RentalState, string> = {
  OPEN_RENTAL: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
  CLOSE_RENTAL: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  SAFEKEEPING: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
};

const TITLE: Record<RentalState, (plate: string | null | undefined) => string> = {
  OPEN_RENTAL: () => 'Open Rental — assigning a replacement moves it to Close Rental',
  CLOSE_RENTAL: (plate) => (plate ? `Close Rental — replacement ${plate} is on this job` : 'Close Rental'),
  SAFEKEEPING: () => 'Safekeeping — vehicle held for the customer',
};

/**
 * Open Rental / Close Rental / Safekeeping pill — one chip for every
 * command-center surface (rail rows, job detail header) so the same job reads
 * identically on both. The lane decides the state (@/lib/rentalState).
 */
export default function RentalStatePill({
  timeSlot,
  replacementVehicle,
}: {
  timeSlot?: string | null;
  replacementVehicle?: string | null;
}) {
  const state = rentalStateOf({ timeSlot, replacementVehicle });
  if (!state) return null;
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-3xs font-bold uppercase tracking-label ${TONE[state]}`}
      title={TITLE[state](replacementVehicle)}
    >
      {RENTAL_STATE_LABEL[state]}
    </span>
  );
}
