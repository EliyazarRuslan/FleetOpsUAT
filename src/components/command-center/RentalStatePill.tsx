import { rentalStateOf, RENTAL_STATE_LABEL } from '@/lib/rentalState';

/**
 * Open Rental / Close Rental pill — one chip for every command-center surface
 * (BacklogRail, JobDetailExpanded) so the same job reads identically on both.
 * State is derived from the job's replacement vehicle — see @/lib/rentalState
 * for why there is no column.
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
  const closed = state === 'CLOSE_RENTAL';
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-3xs font-bold uppercase tracking-label ${
        closed
          ? 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
          : 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]'
      }`}
      title={
        closed
          ? `Close Rental — replacement ${replacementVehicle} is on this job`
          : 'Open Rental — assigning a replacement closes the rental'
      }
    >
      {RENTAL_STATE_LABEL[state]}
    </span>
  );
}
