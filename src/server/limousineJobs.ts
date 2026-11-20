/** Limousine job payload pieces shared by create (POST /api/bookings) and
 *  edit (PUT /api/bookings/[id]) — the stop / name schemas and the notes
 *  header the job's fields are stored in. */
import { z } from 'zod';
import { getPool, sql } from '@/lib/db';
import {
  FLIGHT_NO_RE, PEAK_EVENT_LINE, formatAdditionalItemLines, MAX_CHILD_SEATS, formatDropoffTimeLine, formatMalaysiaLine, type MalaysiaDestination, formatGuestLines, formatJobTypeLines, formatPickupTimeLine, formatServiceTypeLine, formatStopLines,
  MAX_MILEAGE, TERMINAL_MAX, TRIP_DETAIL_MAX, LOCATION_TYPES, MALAYSIA_DESTINATIONS, MALAYSIA_VEHICLE_TYPES, isMalaysiaVehicleType, isAutoCompleteDue, tripLinesOf, type JobType, type ServiceType, type TripStop,
} from '@/lib/limousineTrip';

const FLIGHT_NO_PATTERN = FLIGHT_NO_RE.source.replace(/^\^|\$$/g, '');
/** Airport stops: "SIN · T3 · SQ321" (Edit Details), or "Changi Airport · SQ321"
 *  (New Job route — a free-text airport name, no terminal). */
const AIRPORT_DETAIL_RE = new RegExp(
  `^(?:[A-Z]{3} · [A-Z0-9-]{1,${TERMINAL_MAX}}|[^·\r\n]{1,100}) · ${FLIGHT_NO_PATTERN}$`,
);

/** A driver / vehicle / source name — one line, it rides in the notes header. */
export const optionName = (max: number) =>
  z.string().trim().min(1).max(max).regex(/^[^\r\n]+$/, 'Names must be one line');

/** Additional items (create + edit): whole numbers of child seats, a Yes/No flag. */
export const additionalItemsShape = {
  boosterSeats: z.number().int().min(0).max(MAX_CHILD_SEATS, `At most ${MAX_CHILD_SEATS} booster seats`).optional(),
  babySeats: z.number().int().min(0).max(MAX_CHILD_SEATS, `At most ${MAX_CHILD_SEATS} baby seats`).optional(),
  outsideCity: z.boolean().optional(),
  // Customer discount %, 0–100 with up to 2 decimals (not applied to the subcon cost).
  discountPercent: z.number().min(0).max(100, 'Discount is at most 100%')
    .refine((v) => Number.isInteger(Math.round(v * 100)) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Discount takes up to 2 decimals')
    .optional(),
  // Peak Event Period (any service type).
  peakEvent: z.boolean().optional(),
};

/** In-House start / end mileage (create + edit): whole numbers; the end isn't
 *  below the start. Ignored unless the job type is In house. */
export const mileageShape = {
  startMileage: z.number().int('Mileage must be a whole number').min(0).max(MAX_MILEAGE, `Mileage is at most ${MAX_MILEAGE}`).optional(),
  endMileage: z.number().int('Mileage must be a whole number').min(0).max(MAX_MILEAGE, `Mileage is at most ${MAX_MILEAGE}`).optional(),
};
export function mileageRuleError(b: { startMileage?: number; endMileage?: number }): string | null {
  return b.startMileage != null && b.endMileage != null && b.endMileage < b.startMileage
    ? 'End mileage cannot be less than the starting mileage'
    : null;
}

/** Malaysia Disposal rules (create + edit): Disposal only, and a V-Class /
 *  13-Seater vehicle type when one is set. */
export const malaysiaDestinationSchema = z.enum(MALAYSIA_DESTINATIONS);
export function malaysiaRuleError(b: { serviceType?: string; malaysiaDestination?: string; vehicleType?: string }): string | null {
  if (!b.malaysiaDestination) return null;
  if (b.serviceType !== 'DISPOSAL') return 'Malaysia Disposal applies to Disposal jobs only';
  if (b.vehicleType && !isMalaysiaVehicleType(b.vehicleType)) return `Malaysia Disposal uses ${MALAYSIA_VEHICLE_TYPES.join(' or ')} only`;
  return null;
}

export const tripStopSchema = z.object({
  locationType: z.enum(LOCATION_TYPES),
  // One line — stops ride in the notes header.
  detail: z.string().trim().min(1, 'Each pickup/dropoff needs a detail').max(TRIP_DETAIL_MAX).regex(/^[^\r\n]+$/, 'Pickup/dropoff detail must be one line'),
}).refine(
  // Airport stops are structured: "SIN · T3 · SQ321".
  (s) => s.locationType !== 'AIRPORT' || AIRPORT_DETAIL_RE.test(s.detail),
  { message: 'Airport stops need an airport and a flight number (e.g. SIN · T3 · SQ321, or Changi Airport · SQ321)' },
);

export interface LimousineHeaderFields {
  serviceType?: ServiceType;
  pickupTime?: string;
  /** Required for Disposal; optional for Transfer. */
  dropoffTime?: string;
  pickups?: TripStop[];
  dropoffs?: TripStop[];
  guestName?: string;
  guestPhone?: string;
  jobType?: JobType;
  driverName?: string;
  vehicleName?: string;
  sourceName?: string;
  vehicleType?: string;
  /** In-House odometer readings. */
  startMileage?: number;
  endMileage?: number;
  /** Written for Disposal jobs that have a job type. */
  chauffeurOnly?: boolean;
  /** Disposal only — a Malaysia Disposal's destination. */
  malaysiaDestination?: MalaysiaDestination;
  /** Additional items — child seats and an outside-city-area pickup/dropoff. */
  boosterSeats?: number;
  babySeats?: number;
  outsideCity?: boolean;
  /** Customer discount %, written as "Discount: 10%". */
  discountPercent?: number;
  /** Peak Event Period — priced from the Peak Event rates. */
  peakEvent?: boolean;
}

/** bookings has no time/trip columns — these header lines lead the notes. */
export function limousineHeaderLines(d: LimousineHeaderFields): string[] {
  return [
    ...(d.serviceType ? [formatServiceTypeLine(d.serviceType)] : []),
    ...(d.pickupTime ? [formatPickupTimeLine(d.pickupTime)] : []),
    ...(d.dropoffTime ? [formatDropoffTimeLine(d.dropoffTime)] : []),
    ...(d.serviceType === 'DISPOSAL' && d.malaysiaDestination ? [formatMalaysiaLine(d.malaysiaDestination)] : []),
    ...(d.peakEvent ? [PEAK_EVENT_LINE] : []),
    // A Disposal has pickups only — no dropoff location (an old one is dropped on its next save).
    ...(d.pickups && d.dropoffs
      ? [...formatStopLines('PICKUP', d.pickups), ...formatStopLines('DROPOFF', d.serviceType === 'DISPOSAL' ? [] : d.dropoffs)]
      : []),
    ...formatGuestLines(d.guestName, d.guestPhone),
    ...formatAdditionalItemLines(d),
    ...(d.jobType ? formatJobTypeLines(d.jobType, d) : []),
    // Chauffeur-Only Service is withdrawn for now — no longer written (old
    // jobs' "Chauffeur-only:" lines still parse, and are dropped on their next save).
  ];
}

/** Edit / unassign / delete apply to limousine jobs (they carry trip lines)
 *  still PENDING — later statuses have vehicle-status side effects a change
 *  would orphan. Returns the write pool + current row, or an HTTP error. */
export async function loadEditableLimousineJob(id: string, { allowCompleted = false }: {
  /** Edit Details may change a Completed job (it stays Completed); Unassign / Delete may not. */
  allowCompleted?: boolean;
} = {}) {
  if (!z.string().uuid().safeParse(id).success) return { error: 'Job not found', status: 404 } as const;
  const pool = await getPool();
  const current = await pool.request()
    .input('id', sql.UniqueIdentifier, id)
    // start_date as 'YYYY-MM-DD' text — a JS Date of it is local midnight and
    // toISOString() would give the previous day.
    .query<{ id: string; assetnum: string; status: string; notes: string | null; start_date: string; end_date: string }>(
      'SELECT id, assetnum, status, notes, CONVERT(varchar(10), start_date, 23) AS start_date, CONVERT(varchar(10), end_date, 23) AS end_date FROM bookings WHERE id = @id',
    );
  const job = current.recordset[0];
  if (!job) return { error: 'Job not found', status: 404 } as const;
  if (!tripLinesOf(job.notes).length) return { error: 'Only limousine jobs can be changed here', status: 400 } as const;
  // Completed = stored so, or past its auto-complete time but not yet swept.
  const completed = job.status === 'COMPLETED'
    || (job.status === 'PENDING' && isAutoCompleteDue(job.notes, job.start_date, new Date(), job.end_date));
  if (completed && !allowCompleted) return { error: 'This job has completed and can no longer be changed here', status: 409 } as const;
  if (!completed && job.status !== 'PENDING') return { error: `A ${job.status.toLowerCase()} job can no longer be changed`, status: 409 } as const;
  return { pool, job, completed } as const;
}
