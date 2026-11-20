// A detailing card reduced to what the job-marking rules read (JobFacts). Pure.
import type { JobFacts, JobVisit } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import { deriveVisitFlags, type VisitFlags } from '../../_lib/detailingFormFlags';

/** The visit's leg as the job form itself tells them apart (an Open-Close trip counts as an open-rental visit there). */
function rentalLegOf(flags: VisitFlags): JobVisit['rentalLeg'] {
  if (flags.closeRentalVisit) return 'close';
  return flags.openRentalVisit ? 'open' : null;
}

/** The rules' fields off the card; `visit` is the caller's current visit as the form defines it. */
export function jobFactsOf(card: DetailingCard): JobFacts {
  const flags = deriveVisitFlags(card.workshopPairs ?? [], []);
  const pair = flags.currentVisitPair;
  return {
    isOpenRental: card.isOpenRental === true,
    vehicleType: card.vehicleType ?? null,
    replacementVehicle: card.replacementVehicle ?? null,
    replacementDecision: card.replacementDecision ?? null,
    status: card.status ?? null,
    visit: pair ? { collected: pair.collected, delivered: pair.delivered, returned: pair.returned, rentalLeg: rentalLegOf(flags) } : null,
  };
}
