import { FLIGHT_NO_RE, PICKUP_HHMM_RE } from '@/lib/limousineTrip';
import type { NewJobRoute, RouteLocationType, RouteServiceType, RouteStep, RouteStepType } from './newJob';

/** The Route panel's own data: the service type, the job schedule and the steps as created. */
export interface RouteDraft {
  serviceType: RouteServiceType;
  pickupDate: string;
  /** HHMM as typed. */
  pickupTime: string;
  /** HHMM as typed, or ''. */
  dropoffTime: string;
  steps: RouteStep[];
}

/** A blank route, or a saved job's (Edit Details): its own PU date/time and DO time. */
export function routeDraftOf(initial?: NewJobRoute): RouteDraft {
  const steps = initial?.steps ?? [];
  const start = steps.find((s) => s.type !== 'Wait');
  return {
    serviceType: initial?.serviceType ?? 'Transfer',
    pickupDate: start?.pickupDate ?? '',
    pickupTime: start?.pickupTime ?? '',
    dropoffTime: [...steps].reverse().find((s) => s.dropoffTime)?.dropoffTime ?? '',
    steps,
  };
}

/**
 * The steps the job is built from. Transfer: one PU date/time and DO time for the
 * whole job, Pickup / Drop-off steps only — a Stop counts as another Pickup and
 * Waits are left out (both come back if the job is switched to Disposal).
 */
export function routeStepsOf(draft: RouteDraft): RouteStep[] {
  if (draft.serviceType !== 'Transfer') return draft.steps;
  return draft.steps.filter((s) => s.type !== 'Wait').map((s, i, all) => ({
    ...s,
    type: s.type === 'Stop' ? 'Pickup' : s.type,
    pickupDate: draft.pickupDate,
    pickupTime: draft.pickupTime,
    dropoffTime: i === all.length - 1 ? draft.dropoffTime : '',
  }));
}

/** What the Route panel hands to Create job. */
export const routeOfDraft = (draft: RouteDraft): NewJobRoute => ({ serviceType: draft.serviceType, steps: routeStepsOf(draft) });

/** PU time must be HHMM 0000–2359; DO time is optional. */
export function scheduleValidity(draft: Pick<RouteDraft, 'pickupTime' | 'dropoffTime'>): { pickupTimeValid: boolean; dropoffTimeValid: boolean } {
  return {
    pickupTimeValid: PICKUP_HHMM_RE.test(draft.pickupTime),
    dropoffTimeValid: !draft.dropoffTime || PICKUP_HHMM_RE.test(draft.dropoffTime),
  };
}

/** The location being entered for the next step, as typed. */
export interface RouteLocationInput {
  locationType: RouteLocationType;
  description: string;
  postal: string;
  street: string;
  airportName: string;
  flight: string;
  notes: string;
}

/** Enough location to add a step: any address field, or the airport name and flight. */
export function hasRouteLocation(loc: RouteLocationInput): boolean {
  return loc.locationType === 'Address'
    ? Boolean(loc.description.trim() || loc.postal.trim() || loc.street.trim())
    : Boolean(loc.airportName.trim() && loc.flight.trim());
}

/** A Transfer step takes the job's schedule, so it needs only a location; a Disposal step carries its own PU / DO times. */
export function canCreateRouteStep(draft: RouteDraft, loc: RouteLocationInput): boolean {
  if (!hasRouteLocation(loc)) return false;
  if (draft.serviceType === 'Transfer') return true;
  const { pickupTimeValid, dropoffTimeValid } = scheduleValidity(draft);
  return Boolean(draft.pickupDate) && pickupTimeValid && dropoffTimeValid;
}

/** The step added by Create (fields trimmed; `eta` as shown beside Flight). */
export function newRouteStep(id: string, type: RouteStepType, draft: RouteDraft, loc: RouteLocationInput, eta: string): RouteStep {
  return {
    id,
    type,
    locationType: loc.locationType,
    pickupDate: draft.pickupDate,
    pickupTime: draft.pickupTime,
    dropoffTime: draft.dropoffTime,
    description: loc.description.trim(),
    postal: loc.postal.trim(),
    street: loc.street.trim(),
    airportName: loc.airportName.trim(),
    flight: loc.flight.trim(),
    eta,
    notes: loc.notes.trim(),
  };
}

/** The ETA box beside Flight. */
export function etaText(state: { flightNo: string; settled: boolean; fetching: boolean; arrival: { time: string; kind: string } | null }): string {
  if (!state.settled) return 'Waiting for flight number…';
  if (state.fetching) return 'Looking up…';
  if (state.arrival) return `${state.arrival.time} (${state.arrival.kind})`;
  return FLIGHT_NO_RE.test(state.flightNo) ? 'No ETA available' : '—';
}
