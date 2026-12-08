// A detailing card reduced to what the job-marking rules read (JobFacts). Pure.
import type { JobFacts, JobVisit } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import type { VehicleOutcomeCode } from '@/lib/recoveries/vehicleOutcome';
import { isCloseRentalScopePair, isOpenCloseRentalScopePair, isOpenRentalScopePair } from '@/lib/openRental';
import { isReturnVehicleScope } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { isReturnOnlyJob } from '@/lib/jobMarking/returnOnly';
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

/** A visit (or, with none, the job's own scope) that takes a rental vehicle back: Close Rental or an Open-Close trip. */
function hasCloseRentalVisit(card: DetailingCard): boolean {
  const pairs = card.workshopPairs ?? [];
  const closes = (text: ScopeText) => isOpenCloseRentalScopePair(text) || isCloseRentalScopePair(text);
  return pairs.length > 0 ? pairs.some(closes) : closes({ scope: card.jobScope });
}

/**
 * The job was marked RTR: it is Ready to Return now, or RTR added its
 * collect-back visit ("Returning of Vehicle") and the job has moved on since,
 * or the caller's visit already handed the vehicle back.
 */
function wasMarkedRtr(card: DetailingCard, visitReturned: boolean): boolean {
  if (card.status === 'READY_RETURN' || visitReturned) return true;
  return (card.workshopPairs ?? []).some((p) => isReturnVehicleScope(p.scope));
}

/**
 * The rules' fields off the card; `visit` is the caller's current visit as the
 * form defines it. `vehicleOutcome` is the SRT's live pick on the job form
 * (a recovery fixed on site / outsourced takes the Service Breakdown Form).
 */
export function jobFactsOf(card: DetailingCard, vehicleOutcome: VehicleOutcomeCode | null = null): JobFacts {
  const flags = deriveVisitFlags(card.workshopPairs ?? [], []);
  const pair = flags.currentVisitPair;
  const rental = isRentalJob(card, flags);
  return {
    isOpenRental: rental,
    returnStagesOpen: rental ? hasCloseRentalVisit(card) : wasMarkedRtr(card, pair?.returned === true),
    vehicleType: card.vehicleType ?? null,
    replacementVehicle: card.replacementVehicle ?? null,
    replacementDecision: card.replacementDecision ?? null,
    status: card.status ?? null,
    visit: pair ? { collected: pair.collected, delivered: pair.delivered, returned: pair.returned, rentalLeg: rentalLegOf(flags), openClose: flags.openCloseVisit } : null,
    isRecovery: isRecoveryJob(card),
    vehicleOutcome,
    // A rental job keeps its own two legs.
    returnOnly: !rental && isReturnOnlyJob({ jobScope: card.jobScope, visits: card.workshopPairs ?? [] }),
  };
}
