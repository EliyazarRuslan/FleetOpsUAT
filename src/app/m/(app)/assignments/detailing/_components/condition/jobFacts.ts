// A detailing card reduced to what the job-marking rules read (JobFacts). Pure.
import type { JobFacts } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import { deriveVisitFlags } from '../../_lib/detailingFormFlags';

/** The rules' fields off the card; `visit` is the caller's current visit as the form defines it. */
export function jobFactsOf(card: DetailingCard): JobFacts {
  const pair = deriveVisitFlags(card.workshopPairs ?? [], []).currentVisitPair;
  return {
    isOpenRental: card.isOpenRental === true,
    vehicleType: card.vehicleType ?? null,
    replacementVehicle: card.replacementVehicle ?? null,
    replacementDecision: card.replacementDecision ?? null,
    status: card.status ?? null,
    visit: pair ? { collected: pair.collected, delivered: pair.delivered, returned: pair.returned } : null,
  };
}
