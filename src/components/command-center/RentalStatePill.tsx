import StatusBadge from '@/components/ui/StatusBadge';
import { rentalStateOf, RENTAL_STATE_LABEL, type RentalState } from '@/lib/rentalState';

const TITLE: Record<RentalState, (plate: string | null | undefined) => string> = {
  OPEN_RENTAL: () => 'Open Rental — assigning a replacement moves it to Close Rental',
  CLOSE_RENTAL: (plate) => (plate ? `Close Rental — replacement ${plate} is on this job` : 'Close Rental'),
  SAFEKEEPING: () => 'Safekeeping — vehicle held for the customer',
};

/**
 * Open Rental / Close Rental / Safekeeping badge — one chip for every
 * command-center surface (rail rows, job detail header) so the same job reads
 * identically on both. The lane decides the state (@/lib/rentalState); the
 * tone comes from the shared status map.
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
    <span className="inline-flex" title={TITLE[state](replacementVehicle)}>
      <StatusBadge status={RENTAL_STATE_LABEL[state]} size="sm" />
    </span>
  );
}
