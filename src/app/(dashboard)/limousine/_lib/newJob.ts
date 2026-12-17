/** New Job (Account · Assignment · Route panels) → the POST /api/bookings body
 *  and the facts the fare / subcon cost are priced from. Pure, so it is tested
 *  on its own and the form, estimate and create all read the same mapping. */
import { fmtNumber } from '@/lib/format/number';
import {
  GUEST_PHONE_RE, hhmmToTime, isJobTypeComplete, MAX_MILEAGE, MAX_STOPS_PER_LEG, minutesBetween, normalizeFlightNo, TRIP_DETAIL_MAX,
  transferDropoffDate, VEHICLE_NAME_MAX, type AdditionalItems, type JobType, type MalaysiaDestination, type ParsedLimousineJob,
  type ServiceType, type TripStop,
} from '@/lib/limousineTrip';
import type { FareInput } from '@/lib/limousineRates';

/** In-House fleet: each car's Vehicle Type, filled in when the car is picked. */
export const IN_HOUSE_CAR_VEHICLE_TYPES: Readonly<Record<string, string>> = {
  PD2026C: '13-Seater',
  PD2757B: '13-Seater',
  PD2971Z: '13-Seater',
  SNZ1071K: 'AVF/D9',
  SNZ1119H: 'AVF/D9',
  SPD1767D: 'NVE',
};

/** The Vehicle Type linked to a car plate (any case / spacing), or null. */
export function vehicleTypeOfCar(car: string): string | null {
  return IN_HOUSE_CAR_VEHICLE_TYPES[car.replace(/\s+/g, '').toUpperCase()] ?? null;
}

export const ROUTE_STEP_TYPES = ['Pickup', 'Drop-off', 'Stop', 'Wait'] as const;
export type RouteStepType = (typeof ROUTE_STEP_TYPES)[number];
export const ROUTE_LOCATION_TYPES = ['Address', 'Airport'] as const;
export type RouteLocationType = (typeof ROUTE_LOCATION_TYPES)[number];
export const ROUTE_SERVICE_TYPES = ['Disposal', 'Transfer'] as const;
export type RouteServiceType = (typeof ROUTE_SERVICE_TYPES)[number];

export interface RouteStep {
  id: string;
  type: RouteStepType;
  locationType: RouteLocationType;
  pickupDate: string;
  /** HHMM */
  pickupTime: string;
  /** HHMM or '' */
  dropoffTime: string;
  description: string;
  postal: string;
  street: string;
  airportName: string;
  flight: string;
  eta: string;
  notes: string;
}

export interface NewJobRoute {
  serviceType: RouteServiceType;
  steps: RouteStep[];
}

export interface NewJobContact { name: string; phone: string; email: string }

export interface NewJobAccount {
  account: { id: string; name: string } | null;
  bookedBy: NewJobContact;
  passenger: NewJobContact;
  poClientRef: string;
  assignmentType: 'IN_HOUSE' | 'FARM_OUT';
  driver: string;
  car: string;
  /** In-House odometer readings, as typed (digits; '' = not recorded). */
  startMileage: string;
  endMileage: string;
  subcon: { id: string; name: string } | null;
  vehicleType: string;
}

export const emptyNewJobRoute = (): NewJobRoute => ({ serviceType: 'Transfer', steps: [] });
export const emptyNewJobAccount = (): NewJobAccount => ({
  account: null,
  bookedBy: { name: '', phone: '', email: '' },
  passenger: { name: '', phone: '', email: '' },
  poClientRef: '',
  assignmentType: 'IN_HOUSE',
  driver: '',
  car: '',
  startMileage: '',
  endMileage: '',
  subcon: null,
  vehicleType: '',
});

export type NewJobFare = FareInput & { vehicleType: string; accountId?: string };
export type AssignmentStatus = 'Unassigned' | 'Assigned' | 'Farm-Out Assigned';

export type NewJobResult =
  | { ok: true; body: Record<string, unknown>; fare: NewJobFare }
  | { ok: false; errors: string[] };

const SERVICE_TYPE: Record<RouteServiceType, ServiceType> = { Disposal: 'DISPOSAL', Transfer: 'TRANSFER' };
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim();

/** The job type the Assignment panel describes (only filled fields count). */
export function jobTypeOf(a: NewJobAccount): { jobType: JobType; driverName: string; vehicleName: string; sourceName: string; vehicleType: string } {
  return a.assignmentType === 'IN_HOUSE'
    ? { jobType: 'IN_HOUSE', driverName: a.driver.trim(), vehicleName: a.car.trim(), sourceName: '', vehicleType: a.vehicleType.trim() }
    : { jobType: 'OUTSOURCE', driverName: '', vehicleName: '', sourceName: a.subcon?.name ?? '', vehicleType: a.vehicleType.trim() };
}

/** In-House start / end mileage as whole numbers (blank = not recorded), or why they're invalid. */
export function mileageOf(a: Pick<NewJobAccount, 'startMileage' | 'endMileage'>): { startMileage?: number; endMileage?: number } | { error: string } {
  const out: { startMileage?: number; endMileage?: number } = {};
  for (const [key, label] of [['startMileage', 'Starting mileage'], ['endMileage', 'End mileage']] as const) {
    const raw = a[key].trim();
    if (!raw) continue;
    if (!/^\d+$/.test(raw)) return { error: `${label} must be a whole number.` };
    const n = Number(raw);
    if (n > MAX_MILEAGE) return { error: `${label} is at most ${fmtNumber(MAX_MILEAGE)}.` };
    out[key] = n;
  }
  if (out.startMileage != null && out.endMileage != null && out.endMileage < out.startMileage) {
    return { error: 'End mileage cannot be less than the starting mileage.' };
  }
  return out;
}

/** Status follows the Assignment panel: Assigned once every field of the chosen type is set. */
export function assignmentStatusOf(a: NewJobAccount): AssignmentStatus {
  if (!isJobTypeComplete(jobTypeOf(a))) return 'Unassigned';
  return a.assignmentType === 'FARM_OUT' ? 'Farm-Out Assigned' : 'Assigned';
}

/** A route step as a stored trip stop ("Changi Airport · SQ321", or the address). */
export function stopOf(step: RouteStep): TripStop {
  if (step.locationType === 'Airport') {
    return { locationType: 'AIRPORT', detail: `${oneLine(step.airportName).replace(/·/g, '-')} · ${normalizeFlightNo(step.flight)}` };
  }
  const address = [oneLine(step.street), step.postal.trim() ? `Singapore ${step.postal.trim()}` : ''].filter(Boolean).join(' ');
  const detail = [oneLine(step.description), address].filter(Boolean).join(' — ');
  return { locationType: 'NON_AIRPORT', detail };
}

/** The job notes: who booked, passenger email, PO ref, waits and step notes. */
function notesOf(a: NewJobAccount, steps: RouteStep[]): string {
  const contact = (c: NewJobContact) => [c.name, c.phone, c.email].map(oneLine).filter(Boolean).join(' · ');
  return [
    contact(a.bookedBy) && `Booked by: ${contact(a.bookedBy)}`,
    oneLine(a.passenger.email) && `Passenger email: ${oneLine(a.passenger.email)}`,
    oneLine(a.poClientRef) && `PO/Client Ref: ${oneLine(a.poClientRef)}`,
    ...steps.map((step, index) => {
      const time = `${step.pickupDate} ${step.pickupTime}${step.dropoffTime ? `–${step.dropoffTime}` : ''}`;
      if (step.type === 'Wait') return `Step ${index + 1} Wait: ${time}${step.notes ? ` — ${oneLine(step.notes)}` : ''}`;
      const eta = step.eta ? `ETA ${step.eta}` : '';
      const extra = [oneLine(step.notes), eta].filter(Boolean).join(' · ');
      return extra && `Step ${index + 1} ${step.type}: ${extra}`;
    }),
  ].filter(Boolean).join('\n');
}

/** What a saved job carries that the New Job panels don't show — kept as is on
 *  Edit Details so a save never drops it. */
export interface NewJobExtras {
  peakEvent?: boolean;
  malaysiaDestination?: MalaysiaDestination | null;
  /** Free-text notes that are not Booked by / PO ref / step lines. */
  otherNotes?: string;
}

/** Everything Create job (or Save changes) needs, or what is still missing. */
export function buildNewJob(a: NewJobAccount, route: NewJobRoute, items: AdditionalItems, extras: NewJobExtras = {}): NewJobResult {
  const errors: string[] = [];
  if (!a.account) errors.push('Pick an account.');
  const located = route.steps.filter((s) => s.type !== 'Wait');
  const first = located[0];
  if (!first) errors.push('Add at least one route step (Create under Route Information).');
  const serviceType = SERVICE_TYPE[route.serviceType];
  const disposal = serviceType === 'DISPOSAL';
  const pickups = (disposal ? located : located.filter((s) => s.type !== 'Drop-off')).map(stopOf);
  const dropoffs = disposal ? [] : located.filter((s) => s.type === 'Drop-off').map(stopOf);
  if (first && !pickups.length) errors.push('A Transfer needs a Pickup step.');
  if (!disposal && first && !dropoffs.length) errors.push('A Transfer needs a Drop-off step.');
  if (pickups.length > MAX_STOPS_PER_LEG) errors.push(`At most ${MAX_STOPS_PER_LEG} ${disposal ? 'locations on a Disposal' : 'pickups and stops'}.`);
  if (dropoffs.length > MAX_STOPS_PER_LEG) errors.push(`At most ${MAX_STOPS_PER_LEG} drop-offs.`);
  if ([...pickups, ...dropoffs].some((s) => !s.detail || s.detail.length > TRIP_DETAIL_MAX)) errors.push(`Each location needs a detail (up to ${TRIP_DETAIL_MAX} characters).`);

  const pickupDate = first?.pickupDate ?? '';
  const pickupTime = first ? hhmmToTime(first.pickupTime) : null;
  // The end: the last step with a DO time, rolled to the next day when at/before its PU time.
  const endStep = [...route.steps].reverse().find((s) => s.dropoffTime);
  const dropoffTime = endStep ? hhmmToTime(endStep.dropoffTime) : null;
  const endPickupTime = endStep ? hhmmToTime(endStep.pickupTime) : null;
  const dropoffDate = endStep && dropoffTime && endPickupTime ? transferDropoffDate(endStep.pickupDate, endPickupTime, dropoffTime) : null;
  if (first && (!pickupDate || !pickupTime)) errors.push(disposal ? 'Each step needs a PU Date and PU Time.' : 'Set the PU Date and PU Time.');
  if (disposal && first) {
    if (!dropoffTime || !dropoffDate) errors.push('A Disposal needs a DO Time on its last step.');
    else if (pickupTime && minutesBetween(pickupDate, pickupTime, dropoffDate, dropoffTime) <= 0) errors.push('The Disposal must end after it starts.');
  }

  const guestPhone = a.passenger.phone.replace(/[\s-]/g, '');
  if (guestPhone && !GUEST_PHONE_RE.test(guestPhone)) errors.push('Passenger phone must contain 7 to 20 digits.');
  if (a.assignmentType === 'IN_HOUSE' && a.car.trim().length > VEHICLE_NAME_MAX) errors.push(`Car must be at most ${VEHICLE_NAME_MAX} characters.`);
  const mileage = a.assignmentType === 'IN_HOUSE' ? mileageOf(a) : {};
  if ('error' in mileage) errors.push(mileage.error);
  const notes = [notesOf(a, route.steps), extras.otherNotes?.trim() ?? ''].filter(Boolean).join('\n');
  if (notes.length > 2000) errors.push('Notes are too long — shorten the step notes.');
  if (errors.length || !a.account || !first || !pickupTime) return { ok: false, errors: errors.length ? errors : ['Check the route step times.'] };

  const jobType = jobTypeOf(a);
  const filled = Object.fromEntries(Object.entries({
    driverName: jobType.driverName, vehicleName: jobType.vehicleName, sourceName: jobType.sourceName, vehicleType: jobType.vehicleType,
  }).filter(([, v]) => v));
  const body: Record<string, unknown> = {
    customerName: a.account.name,
    customerCode: a.account.id,
    serviceType,
    pickupDate,
    pickupTime,
    ...(disposal ? { dropoffDate, dropoffTime } : dropoffTime ? { dropoffTime } : {}),
    ...items,
    ...(extras.peakEvent ? { peakEvent: true } : {}),
    ...(disposal && extras.malaysiaDestination ? { malaysiaDestination: extras.malaysiaDestination } : {}),
    guestName: oneLine(a.passenger.name) || undefined,
    guestPhone: guestPhone || undefined,
    notes: notes || undefined,
    pickups,
    dropoffs,
    jobType: jobType.jobType,
    ...filled,
    ...('error' in mileage ? {} : mileage),
  };
  const fare: NewJobFare = {
    serviceType,
    accountId: a.account.id,
    pickupDate,
    pickupTime,
    dropoffDate: disposal ? dropoffDate : null,
    dropoffTime: disposal ? dropoffTime : null,
    malaysiaDestination: disposal ? extras.malaysiaDestination ?? null : null,
    items,
    peakEvent: Boolean(extras.peakEvent),
    pickups,
    dropoffs,
    vehicleType: jobType.vehicleType,
  };
  return { ok: true, body, fare };
}

/** The Account panel's fields as saved on a job (the account itself is re-linked by id). */
export type SavedJobAccountFields = Omit<NewJobAccount, 'account' | 'subcon'> & { subconName: string };

const toHhmm = (time: string | null) => (time ?? '').replace(':', '');
const PHONE_PART_RE = /^\+?[\d\s-]{7,}$/;

/** "Changi Airport · SQ321" / "SIN · T3 · SQ321" / "Lobby — 10 Bayfront Ave Singapore 018956" → step fields. */
function stepLocationOf(stop: TripStop): Pick<RouteStep, 'locationType' | 'description' | 'street' | 'postal' | 'airportName' | 'flight'> {
  const blank = { description: '', street: '', postal: '', airportName: '', flight: '' };
  if (stop.locationType === 'AIRPORT') {
    const parts = stop.detail.split(' · ');
    return { ...blank, locationType: 'Airport', airportName: parts.slice(0, -1).join(' '), flight: parts.at(-1) ?? '' };
  }
  const dash = stop.detail.indexOf(' — ');
  const [description, address] = dash >= 0 ? [stop.detail.slice(0, dash), stop.detail.slice(dash + 3)] : ['', stop.detail];
  const m = /^(.*?)\s*Singapore (\d{6})$/.exec(address);
  if (m) return { ...blank, locationType: 'Address', description, street: m[1], postal: m[2] };
  // No postal code: with " — " the right side is the street; an old one-line detail is the description.
  return dash >= 0
    ? { ...blank, locationType: 'Address', description, street: address }
    : { ...blank, locationType: 'Address', description: address };
}

/** A saved limousine job back into the New Job panels (Edit Details) — the
 *  inverse of buildNewJob. Lines the panels don't model stay in otherNotes. */
export function newJobFromSaved(p: ParsedLimousineJob, pickupDate: string, dropoffDate: string | null): {
  account: SavedJobAccountFields;
  route: NewJobRoute;
  extras: NewJobExtras;
} {
  const bookedBy: NewJobContact = { name: '', phone: '', email: '' };
  const passenger: NewJobContact = { name: p.guestName, phone: p.guestPhone, email: '' };
  let poClientRef = '';
  const waits: { at: number; step: RouteStep }[] = [];
  const stepNotes = new Map<number, { notes: string; eta: string }>();
  const other: string[] = [];
  for (const line of p.notes.split('\n')) {
    let m: RegExpExecArray | null;
    if ((m = /^Booked by: (.*)$/.exec(line))) {
      for (const part of m[1].split(' · ')) {
        if (part.includes('@')) bookedBy.email = part;
        else if (PHONE_PART_RE.test(part)) bookedBy.phone = part;
        else bookedBy.name = part;
      }
    } else if ((m = /^Passenger email: (.*)$/.exec(line))) passenger.email = m[1];
    else if ((m = /^PO\/Client Ref: (.*)$/.exec(line))) poClientRef = m[1];
    else if ((m = /^Step (\d+) Wait: (\d{4}-\d{2}-\d{2}) (\d{4})(?:–(\d{4}))?(?: — (.*))?$/.exec(line))) {
      waits.push({
        at: Number(m[1]) - 1,
        step: {
          id: `saved-wait-${m[1]}`, type: 'Wait', locationType: 'Address', pickupDate: m[2], pickupTime: m[3], dropoffTime: m[4] ?? '',
          description: '', postal: '', street: '', airportName: '', flight: '', eta: '', notes: m[5] ?? '',
        },
      });
    } else if ((m = /^Step (\d+) (?:Pickup|Drop-off|Stop): (.*)$/.exec(line))) {
      const parts = m[2].split(' · ');
      const eta = parts.at(-1)?.startsWith('ETA ') ? parts.pop()!.slice(4) : '';
      stepNotes.set(Number(m[1]) - 1, { notes: parts.join(' · '), eta });
    } else if (line.trim()) other.push(line);
  }

  const time = toHhmm(p.pickupTime);
  const located: { type: RouteStepType; stop: TripStop }[] = [
    ...p.pickups.map((stop, i) => ({ type: (i === 0 ? 'Pickup' : 'Stop') as RouteStepType, stop })),
    ...(p.serviceType === 'DISPOSAL' ? [] : p.dropoffs.map((stop) => ({ type: 'Drop-off' as RouteStepType, stop }))),
  ];
  const steps: RouteStep[] = located.map(({ type, stop }, i) => ({
    id: `saved-${i}`, type, pickupDate, pickupTime: time, dropoffTime: '', eta: '', notes: '', ...stepLocationOf(stop),
  }));
  for (const { at, step } of waits.sort((x, y) => x.at - y.at)) steps.splice(Math.min(at, steps.length), 0, step);
  steps.forEach((step, i) => {
    const n = stepNotes.get(i);
    if (n && step.type !== 'Wait') Object.assign(step, n);
  });
  // The end time rides on the last located step — unless the job ends more than a
  // day after it starts, which one step can't say: then a closing Wait step on the end date carries it.
  const last = [...steps].reverse().find((s) => s.type !== 'Wait');
  if (last && p.dropoffTime) {
    const end = p.pickupTime ? transferDropoffDate(pickupDate, p.pickupTime, p.dropoffTime) : null;
    if (dropoffDate && end !== dropoffDate) {
      steps.push({
        id: 'saved-end', type: 'Wait', locationType: 'Address', pickupDate: dropoffDate, pickupTime: '0000', dropoffTime: toHhmm(p.dropoffTime),
        description: '', postal: '', street: '', airportName: '', flight: '', eta: '', notes: 'End of hire',
      });
    } else {
      last.dropoffTime = toHhmm(p.dropoffTime);
    }
  }

  return {
    account: {
      bookedBy, passenger, poClientRef,
      assignmentType: p.jobType === 'OUTSOURCE' ? 'FARM_OUT' : 'IN_HOUSE',
      driver: p.driverName, car: p.vehicleName, subconName: p.sourceName, vehicleType: p.vehicleType,
      startMileage: p.startMileage?.toString() ?? '', endMileage: p.endMileage?.toString() ?? '',
    },
    route: { serviceType: p.serviceType === 'DISPOSAL' ? 'Disposal' : 'Transfer', steps },
    extras: { peakEvent: p.peakEvent, malaysiaDestination: p.malaysiaDestination, otherNotes: other.join('\n') },
  };
}
