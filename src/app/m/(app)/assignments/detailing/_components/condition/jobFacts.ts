// A detailing card reduced to what the job-marking rules read (JobFacts). Pure.
import type { JobFacts, JobVisit } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import { isCloseRentalScopePair, isOpenCloseRentalScopePair, isOpenRentalScopePair } from '@/lib/openRental';
import { deriveVisitFlags, type VisitFlags } from '../../_lib/detailingFormFlags';

/** The visit's leg as the job form itself tells them apart (an Open-Close trip counts as an open-rental visit there). */
function rentalLegOf(flags: VisitFlags): JobVisit['rentalLeg'] {
  if (flags.closeRentalVisit) return 'close';
  return flags.openRentalVisit ? 'open' : null;
}

type ScopeText = { scope?: string | null; workshop?: string | null };

/** Scope text of an Open Rental, a Close Rental or an Open-Close trip. */
const isRentalScope = (text: ScopeText): boolean =>
  isOpenCloseRentalScopePair(text) || isOpenRentalScopePair(text) || isCloseRentalScopePair(text);

/** Same test as the job form's recovery lane (detailingFormFlags). */
const isRecoveryJob = (card: DetailingCard): boolean =>
  (card.timeSlot ?? '').trim() === 'BREAKDOWN' || (card.detailNo ?? '').toUpperCase().startsWith('CRSR');

/**
 * Whether the job is marked on a rental form. The card's own flag (job type
 * "Open Rental", or a rental lane) misses most rental jobs: the office plans
 * them in an ordinary time slot with the leg written in the scope. So the
 * scope text decides too — the caller's current visit when there is one (a
 * job can mix a service visit and a rental one), else any visit that was not
 * a failed trip, else the job's own scope (a legacy job with no visits).
 */
function isRentalJob(card: DetailingCard, flags: VisitFlags): boolean {
  // A recovery job (BREAKDOWN lane, CRSR ref) is always marked on the exchange form.
  if (isRecoveryJob(card)) return false;
  if (card.isOpenRental === true) return true;
  if (flags.currentVisitPair) return rentalLegOf(flags) !== null;
  const visits = (card.workshopPairs ?? []).filter((p) => !p.unsuccessful);
  return visits.length > 0 ? visits.some(isRentalScope) : isRentalScope({ scope: card.jobScope });
}

/** The rules' fields off the card; `visit` is the caller's current visit as the form defines it. */
export function jobFactsOf(card: DetailingCard): JobFacts {
  const flags = deriveVisitFlags(card.workshopPairs ?? [], []);
  const pair = flags.currentVisitPair;
  return {
    isOpenRental: isRentalJob(card, flags),
    vehicleType: card.vehicleType ?? null,
    replacementVehicle: card.replacementVehicle ?? null,
    replacementDecision: card.replacementDecision ?? null,
    status: card.status ?? null,
    visit: pair ? { collected: pair.collected, delivered: pair.delivered, returned: pair.returned, rentalLeg: rentalLegOf(flags) } : null,
  };
}
