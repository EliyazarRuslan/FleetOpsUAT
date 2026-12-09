/** Limousine New Job trip — a Pickup leg AND a Dropoff leg, each at an Airport
 *  or a Non-airport location. Stored as the leading lines of `bookings.notes`
 *  so they read as "Pickup: Airport — T3 · SQ321" without a schema change. */

export const TRIP_LEGS = ['PICKUP', 'DROPOFF'] as const;
export const LOCATION_TYPES = ['AIRPORT', 'NON_AIRPORT'] as const;

export type TripLeg = (typeof TRIP_LEGS)[number];
export type LocationType = (typeof LOCATION_TYPES)[number];

export const TRIP_LEG_LABEL: Record<TripLeg, string> = { PICKUP: 'Pickup', DROPOFF: 'Dropoff' };
export const LOCATION_TYPE_LABEL: Record<LocationType, string> = { AIRPORT: 'Airport', NON_AIRPORT: 'Non-airport' };

export const TRIP_DETAIL_MAX = 300;
/** Max stops per leg type (pickups, dropoffs) on one job. */
export const MAX_STOPS_PER_LEG = 5;

export interface TripStop {
  locationType: LocationType;
  detail: string;
}

/** "Pickup: Airport — T3 · SQ321"; with an index, "Pickup 2: …". */
export function formatTripLine(leg: TripLeg, locationType: LocationType, detail: string, index?: number): string {
  return `${TRIP_LEG_LABEL[leg]}${index ? ` ${index}` : ''}: ${LOCATION_TYPE_LABEL[locationType]} — ${detail.trim()}`;
}

/** Airport stop detail — IATA airport code, terminal, flight number. */
export interface AirportDetail {
  airportCode: string;
  terminal: string;
  flightNo: string;
}

export const AIRPORT_CODE_RE = /^[A-Z]{3}$/;
export const TERMINAL_MAX = 10;
/** IATA flight designator: 2-char airline code + 1–4 digits + optional suffix (SQ321, 3K512, TR12A). */
export const FLIGHT_NO_RE = /^[A-Z0-9]{2}[0-9]{1,4}[A-Z]?$/;

/** Upper-cased, spaces dropped — "sq 321" → "SQ321". */
export function normalizeFlightNo(v: string): string {
  return v.toUpperCase().replace(/\s+/g, '');
}

/** Each part valid (terminal: short, one token like T3 / 1 / JT). */
export function isAirportDetailReady(d: AirportDetail): boolean {
  const t = d.terminal.trim();
  return AIRPORT_CODE_RE.test(d.airportCode.trim().toUpperCase())
    && t.length > 0 && t.length <= TERMINAL_MAX && /^[A-Za-z0-9-]+$/.test(t)
    && FLIGHT_NO_RE.test(normalizeFlightNo(d.flightNo));
}

/** "SIN · T3 · SQ321" — the detail text of an airport stop. */
export function formatAirportDetail(d: AirportDetail): string {
  return [d.airportCode.trim().toUpperCase(), d.terminal.trim().toUpperCase(), normalizeFlightNo(d.flightNo)].join(' · ');
}

/** All stops of one leg type — numbered only when there is more than one. */
export function formatStopLines(leg: TripLeg, stops: readonly TripStop[]): string[] {
  return stops.map((s, i) => formatTripLine(leg, s.locationType, s.detail, stops.length > 1 ? i + 1 : undefined));
}

/** Trip lines lead the notes; free-text notes follow on the next line. */
export function composeBookingNotes(tripLines: readonly string[], notes: string | undefined): string {
  const rest = notes?.trim();
  return [...tripLines, ...(rest ? [rest] : [])].join('\n');
}

/** bookings has no time column — the pickup time rides in the notes header. */
export const PICKUP_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "Pickup time: 14:05" */
export function formatPickupTimeLine(time: string): string {
  return `Pickup time: ${time}`;
}

/** "Dropoff time: 18:00" — Disposal jobs only (the car is held until then).
 *  Its date is the booking's end_date (the Disposal dropoff date). */
export function formatDropoffTimeLine(time: string): string {
  return `Dropoff time: ${time}`;
}

const minuteOfDay = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const dayNumber = (ymd: string) => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))) / 86_400_000;

/** Minutes from pickup to dropoff (dates YYYY-MM-DD, times HH:MM); ≤ 0 when the
 *  dropoff is not after the pickup. */
export function minutesBetween(pickupDate: string, pickupTime: string, dropoffDate: string, dropoffTime: string): number {
  return (dayNumber(dropoffDate) - dayNumber(pickupDate)) * 1440 + minuteOfDay(dropoffTime) - minuteOfDay(pickupTime);
}

/** A Transfer with no dropoff (DO) time entered is taken to last this long. */
export const TRANSFER_DEFAULT_MINUTES = 60;

/** The dropoff time a job counts by: the DO time entered, or — for a Transfer
 *  without one — pickup + TRANSFER_DEFAULT_MINUTES (wrapping past midnight). */
export function effectiveDropoffTime(serviceType: string | null | undefined, pickupTime: string | null | undefined, dropoffTime: string | null | undefined): string | null {
  if (dropoffTime) return dropoffTime;
  if (serviceType !== 'TRANSFER' || !pickupTime || !PICKUP_TIME_RE.test(pickupTime)) return null;
  const end = (minuteOfDay(pickupTime) + TRANSFER_DEFAULT_MINUTES) % 1440;
  return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
}

/** Disposal span in minutes. Jobs saved before the dropoff date existed carry
 *  end_date = pickup date with an overnight dropoff (2200 → 0200): when the
 *  span is not positive it is read as next day, as those jobs meant. */
export function disposalMinutes(pickupDate: string, pickupTime: string, dropoffDate: string | null | undefined, dropoffTime: string): number {
  const span = minutesBetween(pickupDate, pickupTime, dropoffDate || pickupDate, dropoffTime);
  return span > 0 ? span : span + 1440;
}

/** Transfer dropoff date: a time at or before pickup is the following day. */
export function transferDropoffDate(pickupDate: string, pickupTime: string, dropoffTime: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(pickupDate) || !PICKUP_TIME_RE.test(pickupTime) || !PICKUP_TIME_RE.test(dropoffTime)) return null;
  if (dropoffTime > pickupTime) return pickupDate;
  const next = new Date(`${pickupDate}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/** "1234hrs – 1800hrs"; across days "1234hrs – 27-09-2026 0200hrs" (with
 *  `withStartDate`, where no date is shown beside it: "26-09-2026 1234hrs – 27-09-2026 0200hrs");
 *  a legacy overnight dropoff (no later date) reads "(+1 day)". */
export function formatTimeRange(pickupTime: string, dropoffTime: string | null | undefined, dates?: { pickupDate: string; dropoffDate?: string | null; withStartDate?: boolean }): string {
  if (!dropoffTime) return formatHrs(pickupTime);
  if (dates?.dropoffDate && dates.dropoffDate > dates.pickupDate) {
    const start = dates.withStartDate ? `${formatJobDate(dates.pickupDate)} ${formatHrs(pickupTime)}` : formatHrs(pickupTime);
    return `${start} – ${formatJobDate(dates.dropoffDate)} ${formatHrs(dropoffTime)}`;
  }
  return `${formatHrs(pickupTime)} – ${formatHrs(dropoffTime)}${dropoffTime <= pickupTime ? ' (+1 day)' : ''}`;
}

/** The New Job pickup time field is typed in 24-hour "0000hrs" form — HHMM digits. */
export const PICKUP_HHMM_RE = /^([01]\d|2[0-3])[0-5]\d$/;

/** "1405" → "14:05" (the stored/API form), or null when not a valid HHMM. */
export function hhmmToTime(hhmm: string): string | null {
  return PICKUP_HHMM_RE.test(hhmm) ? `${hhmm.slice(0, 2)}:${hhmm.slice(2)}` : null;
}

/** "14:05" → "1405hrs" — how pickup times read on screen and on the job card. */
export function formatHrs(time: string): string {
  return `${time.replace(':', '')}hrs`;
}

export const GUEST_NAME_MAX = 200;
/** Same shape as the account phones — digits with an optional leading +. */
export const GUEST_PHONE_RE = /^\+?[0-9]{7,20}$/;

/** "Guest name: Jane Tan" / "Guest phone: +6591234567" */
export function formatGuestLines(name: string | undefined, phone: string | undefined): string[] {
  return [
    ...(name?.trim() ? [`Guest name: ${name.trim()}`] : []),
    ...(phone?.trim() ? [`Guest phone: ${phone.trim()}`] : []),
  ];
}

/** Service type — Disposal (car at the guest's disposal) or Transfer (point to point). */
export const SERVICE_TYPES = ['DISPOSAL', 'TRANSFER'] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];
export const SERVICE_TYPE_LABEL: Record<ServiceType, string> = { DISPOSAL: 'Disposal', TRANSFER: 'Transfer' };

/** "Service type: Disposal" */
export function formatServiceTypeLine(serviceType: ServiceType): string {
  return `Service type: ${SERVICE_TYPE_LABEL[serviceType]}`;
}

/** Job type — who runs the job: our own driver + vehicle, or an outside source. */
export const JOB_TYPES = ['IN_HOUSE', 'OUTSOURCE'] as const;
export type JobType = (typeof JOB_TYPES)[number];
export const JOB_TYPE_LABEL: Record<JobType, string> = { IN_HOUSE: 'In house', OUTSOURCE: 'Outsource' };

/** The editable dropdown lists behind Job type (fc_limousine_options.kind). */
export const OPTION_KINDS = ['DRIVER', 'VEHICLE', 'SOURCE', 'VEHICLE_TYPE'] as const;
export type OptionKind = (typeof OPTION_KINDS)[number];
export const OPTION_NAME_MAX = 200;
/** An in-house vehicle also lands in bookings.assetnum — VARCHAR(50). */
export const VEHICLE_NAME_MAX = 50;
export const OPTION_KIND_META: Record<OptionKind, { field: string; noun: string; list: string; max: number }> = {
  DRIVER: { field: 'Driver Name', noun: 'driver', list: 'Existing Drivers Available', max: OPTION_NAME_MAX },
  VEHICLE: { field: 'Vehicle', noun: 'car', list: 'Existing Vehicle Available', max: VEHICLE_NAME_MAX },
  SOURCE: { field: 'Source', noun: 'source', list: 'Existing Sources Available', max: OPTION_NAME_MAX },
  VEHICLE_TYPE: { field: 'Vehicle type', noun: 'vehicle type', list: 'Existing Vehicle Types Available', max: OPTION_NAME_MAX },
};

/** In-House odometer readings — whole numbers, up to seven digits. */
export const MAX_MILEAGE = 9_999_999;

/** "Job type: In house" + "Driver: …" / "Vehicle: …" (+ "Start mileage: …" /
 *  "End mileage: …"), or "Job type: Outsource" + "Source: …"; both then carry "Vehicle type: …". */
export function formatJobTypeLines(
  jobType: JobType,
  v: { driverName?: string; vehicleName?: string; sourceName?: string; vehicleType?: string; startMileage?: number | null; endMileage?: number | null },
): string[] {
  const lines = [`Job type: ${JOB_TYPE_LABEL[jobType]}`];
  if (jobType === 'IN_HOUSE') {
    if (v.driverName?.trim()) lines.push(`Driver: ${v.driverName.trim()}`);
    if (v.vehicleName?.trim()) lines.push(`Vehicle: ${v.vehicleName.trim()}`);
    if (v.startMileage != null) lines.push(`Start mileage: ${v.startMileage}`);
    if (v.endMileage != null) lines.push(`End mileage: ${v.endMileage}`);
  } else if (v.sourceName?.trim()) {
    lines.push(`Source: ${v.sourceName.trim()}`);
  }
  if (v.vehicleType?.trim()) lines.push(`Vehicle type: ${v.vehicleType.trim()}`);
  return lines;
}

/** Job IDs are a type letter (L Limousine, C Chauffeur) then YYMMDD plus a
 *  three-digit daily sequence, encoded in radix 32 (0–9, A–V) and padded to six
 *  characters: "L7P0AAH". Earlier IDs (bare six characters, or L + DDMMYY +
 *  running number) remain readable. */
export const LIMOUSINE_CODE_PREFIX = 'L';
export const JOB_CODE_RE = /^L?(?:[0-9A-V]{6}|\d{8,9})$/;

const JOB_ID_RADIX_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUV';

/** "260930" — the job ID date part (Limousine and Chauffeur) for `now`, on the Singapore calendar. */
const SG_YYMMDD = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Singapore', year: '2-digit', month: '2-digit', day: '2-digit' });

export function limousineJobIdDatePrefix(now: Date): string {
 const parts = SG_YYMMDD.formatToParts(now);
 const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
 return `${part('year')}${part('month')}${part('day')}`;
}

/** The YYMMDD × 1000 + sequence number in a six-character radix-32 body, or null. */
function decodeDailyJobId(body: string): number | null {
 if (!/^[0-9A-V]{6}$/.test(body)) return null;
 return [...body].reduce((value, character) => value * 32 + JOB_ID_RADIX_ALPHABET.indexOf(character), 0);
}

/** Issue the next `prefix` + six-character ID for a YYMMDD date, given the IDs
 *  already issued. Only IDs with the same prefix count — plus bare six-character
 *  ones when `countBare` (Limousine IDs issued before the L), so the day's
 *  sequence carries on from them. */
export function nextDailyJobId(prefix: string, datePrefix: string, existing: readonly string[], { countBare = false } = {}): string {
 if (!/^\d{6}$/.test(datePrefix)) throw new Error('Job ID date must be YYMMDD');
 const targetDate = Number(datePrefix);
 const maxSequence = existing.reduce((max, id) => {
   const body = id.startsWith(prefix) && id.length === prefix.length + 6 ? id.slice(prefix.length)
     : countBare && id.length === 6 ? id : null;
   const value = body === null ? null : decodeDailyJobId(body);
   if (value === null || Math.floor(value / 1000) !== targetDate) return max;
   const sequence = value % 1000;
   return sequence > max ? sequence : max;
 }, 0);
 if (maxSequence >= 999) throw new Error('Daily job ID limit reached (999)');

 const value = Number(`${datePrefix}${String(maxSequence + 1).padStart(3, '0')}`);
 const body = value.toString(32).toUpperCase().padStart(6, '0');
 if (body.length !== 6) throw new Error('Job ID exceeded six characters');
 return `${prefix}${body}`;
}

/** The next Limousine job ID: "L" + six characters ("L7P0AAH"). */
export function nextLimousineJobId(datePrefix: string, existing: readonly string[]): string {
 return nextDailyJobId(LIMOUSINE_CODE_PREFIX, datePrefix, existing, { countBare: true });
}

/** "Job code: 30092601" */
export function formatJobCodeLine(code: string): string {
  return `Job code: ${code}`;
}

export interface JobCardInput {
  vehicleType: string;
  serviceType: ServiceType;
  /** YYYY-MM-DD */
  pickupDate: string;
  /** HH:MM */
  pickupTime: string;
  /** HH:MM — optional for Transfer, required for Disposal. */
  dropoffTime?: string | null;
  /** YYYY-MM-DD — Disposal end date or next-day Transfer date. */
  dropoffDate?: string | null;
  pickups: readonly TripStop[];
  dropoffs: readonly TripStop[];
  guestName?: string;
  guestPhone?: string;
  /** Free-text job notes — printed below the Guest line. */
  notes?: string;
  /** Disposal — Malaysia Disposal destination (named on the first line). */
  malaysiaDestination?: MalaysiaDestination | null;
  /** Additional items — printed below the Guest line ("Items: 2 booster seats, …"). */
  items?: AdditionalItems;
  /** Peak Event Period — named on the first line. */
  peakEvent?: boolean;
  jobCode: string;
}

/** "2026-09-30" → "30-09-2026" — the Limousine module's date format (string-parsed, so no timezone shift). */
export function formatJobDate(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : ymd;
}

const SG_YMD = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit' });
const SG_HM = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Singapore', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** An instant (ISO timestamp) → its Singapore date, "30-09-2026"; '' when unparseable. */
export function formatJobDateOfInstant(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : formatJobDate(SG_YMD.format(date));
}

/** An instant (ISO timestamp) → its Singapore date and time, "30-09-2026 14:05"; '' when unparseable. */
export function formatJobDateTimeOfInstant(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : `${formatJobDate(SG_YMD.format(date))} ${SG_HM.format(date)}`;
}

/** Stop text on the card — airports as "SIN T3 SQ321", others as typed. */
function cardStopText(s: TripStop): string {
  return s.locationType === 'AIRPORT' ? s.detail.split(' · ').join(' ') : s.detail.trim();
}

function cardStopLines(prefix: 'PU' | 'DO', stops: readonly TripStop[]): string[] {
  return stops.map((s, i) => `${prefix}${stops.length > 1 ? i + 1 : ''}: ${cardStopText(s)}`);
}

/** The shareable job card (plain text, for WhatsApp / driver dispatch):
 *
 *    Alphard Transfer
 *    Date: 30 Sep 2026
 *    Time: 1405hrs                (with an end time: "Time: 1405hrs – 1800hrs")
 *
 *    PU: SIN T3 SQ321
 *    DO: 10 Bayfront Ave
 *    Guest: Jane Tan +6591234567
 *    Notes:                        (job notes, when any — one line each, as typed)
 *    Meet at Door 5
 *
 *    #30092601
 */
export function formatJobCard(c: JobCardInput): string {
  const guest = [c.guestName?.trim(), c.guestPhone?.trim()].filter(Boolean).join(' ');
  const noteLines = (c.notes ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  return [
    [c.vehicleType.trim(), SERVICE_TYPE_LABEL[c.serviceType]].filter(Boolean).join(' ')
      + (c.serviceType === 'DISPOSAL' && c.malaysiaDestination ? ` (Malaysia — ${MALAYSIA_DESTINATION_LABEL[c.malaysiaDestination]})` : '')
      + (c.peakEvent ? ' · Peak Event' : ''),
    ...(() => {
      const hasDropoffTime = Boolean(c.dropoffTime);
      // A multi-day span shows the date range before its time range.
      if (hasDropoffTime && c.dropoffDate && c.dropoffDate > c.pickupDate) {
        return [`Date: ${formatJobDate(c.pickupDate)} – ${formatJobDate(c.dropoffDate)}`, `Time: ${formatHrs(c.pickupTime)} – ${formatHrs(c.dropoffTime!)}`];
      }
      return [`Date: ${formatJobDate(c.pickupDate)}`, `Time: ${formatTimeRange(c.pickupTime, c.dropoffTime)}`];
    })(),
    '',
    ...cardStopLines('PU', c.pickups),
    // A Disposal has no dropoff location.
    ...cardStopLines('DO', c.serviceType === 'DISPOSAL' ? [] : c.dropoffs),
    ...(guest ? [`Guest: ${guest}`] : []),
    ...(c.items && additionalItemsSummary(c.items) ? [`Items: ${additionalItemsSummary(c.items)}`] : []),
    // "Notes:" on its own line, the notes below it as typed.
    ...(noteLines.length ? ['Notes:', ...noteLines] : []),
    '',
    `#${c.jobCode}`,
  ].join('\n');
}

/** Malaysia Disposal destinations (Disposal jobs only). */
export const MALAYSIA_DESTINATIONS = ['JOHOR_BAHRU', 'MALACCA', 'KUALA_LUMPUR', 'OTHERS'] as const;
export type MalaysiaDestination = (typeof MALAYSIA_DESTINATIONS)[number];
export const MALAYSIA_DESTINATION_LABEL: Record<MalaysiaDestination, string> = {
  JOHOR_BAHRU: 'Johor Bahru', MALACCA: 'Malacca', KUALA_LUMPUR: 'Kuala Lumpur', OTHERS: 'Others',
};
/** The only Vehicle types a Malaysia Disposal may use. */
export const MALAYSIA_VEHICLE_TYPES = ['V-Class', '13-Seater'] as const;

/** Case- and space-insensitive: is this vehicle type allowed for a Malaysia Disposal? */
export function isMalaysiaVehicleType(vehicleType: string): boolean {
  const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  return MALAYSIA_VEHICLE_TYPES.some((t) => norm(t) === norm(vehicleType));
}

/** "Peak event period: Yes" — the job is priced from the Peak Event rates
 *  matrix (and a Disposal bills at least 4 hours). */
export const PEAK_EVENT_LINE = 'Peak event period: Yes';

/** Additional items on a job: child seats (counts), an outside-city-area
 *  pickup/dropoff and a customer discount %. Saved as "Booster seats: 2" /
 *  "Baby seats: 1" / "Outside city area: Yes" / "Discount: 10%" header lines
 *  (only when set). The discount cuts the customer charge only, never the subcon cost. */
export const MAX_CHILD_SEATS = 10;
export interface AdditionalItems {
  boosterSeats: number;
  babySeats: number;
  outsideCity: boolean;
  /** 0–100; 0 or absent = no discount. */
  discountPercent?: number;
}
export const noAdditionalItems: AdditionalItems = { boosterSeats: 0, babySeats: 0, outsideCity: false };

export function formatAdditionalItemLines(a: Partial<AdditionalItems>): string[] {
  return [
    ...(a.boosterSeats ? [`Booster seats: ${a.boosterSeats}`] : []),
    ...(a.babySeats ? [`Baby seats: ${a.babySeats}`] : []),
    ...(a.outsideCity ? ['Outside city area: Yes'] : []),
    ...(a.discountPercent ? [`Discount: ${a.discountPercent}%`] : []),
  ];
}

/** "2 booster seats, 1 baby seat, outside city area" — or '' when none. */
export function additionalItemsSummary(a: AdditionalItems): string {
  return [
    ...(a.boosterSeats ? [`${a.boosterSeats} booster seat${a.boosterSeats > 1 ? 's' : ''}`] : []),
    ...(a.babySeats ? [`${a.babySeats} baby seat${a.babySeats > 1 ? 's' : ''}`] : []),
    // Not the discount: this goes on the job card (driver-facing).
    ...(a.outsideCity ? ['outside city area'] : []),
  ].join(', ');
}

/** The vehicle types charged the higher outside-city-area rate. */
export const LARGE_COACH_TYPES = ['23-Seater', '44-Seater'] as const;
export function isLargeCoach(vehicleType: string): boolean {
  const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  return LARGE_COACH_TYPES.some((t) => norm(t) === norm(vehicleType));
}

/** "Malaysia disposal: Johor Bahru" — Disposal jobs going to Malaysia. */
export function formatMalaysiaLine(destination: MalaysiaDestination): string {
  return `Malaysia disposal: ${MALAYSIA_DESTINATION_LABEL[destination]}`;
}

/** "Chauffeur-only: Yes" / "Chauffeur-only: No" — Disposal jobs with a job type. */
export function formatChauffeurOnlyLine(chauffeurOnly: boolean): string {
  return `Chauffeur-only: ${chauffeurOnly ? 'Yes' : 'No'}`;
}

/** Case-insensitive, whitespace-collapsed name match — "abc  1" matches "ABC 1". */
export function sameOptionName(a: string, b: string): boolean {
  const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  return norm(a) === norm(b);
}

const TRIP_LINE_RE = /^(Pickup|Dropoff)( \d+)?: (Airport|Non-airport) — .+$/;
const JOB_TYPE_LINE_RE = /^Job type: (In house|Outsource)$/;
const ASSIGNEE_LINE_RE = /^(Driver|Vehicle|Source|Vehicle type): (.+)$/;
const MILEAGE_LINE_RE = /^(Start|End) mileage: (\d{1,7})$/;
const PICKUP_TIME_LINE_RE = /^Pickup time: (([01]\d|2[0-3]):[0-5]\d)$/;
const DROPOFF_TIME_LINE_RE = /^Dropoff time: (([01]\d|2[0-3]):[0-5]\d)$/;
const GUEST_NAME_LINE_RE = /^Guest name: (.+)$/;
const GUEST_PHONE_LINE_RE = /^Guest phone: (\+?[0-9]{7,20})$/;
const SERVICE_TYPE_LINE_RE = /^Service type: (Disposal|Transfer)$/;
const JOB_CODE_LINE_RE = /^Job code: (L?(?:[0-9A-V]{6}|\d{8,9}))$/;
const CHAUFFEUR_ONLY_LINE_RE = /^Chauffeur-only: (Yes|No)$/;
const MALAYSIA_LINE_RE = /^Malaysia disposal: (Johor Bahru|Malacca|Kuala Lumpur|Others)$/;
const BOOSTER_LINE_RE = /^Booster seats: (\d{1,2})$/;
const BABY_LINE_RE = /^Baby seats: (\d{1,2})$/;
const OUTSIDE_CITY_LINE_RE = /^Outside city area: Yes$/;
const DISCOUNT_LINE_RE = /^Discount: (100(?:\.0{1,2})?|\d{1,2}(?:\.\d{1,2})?)%$/;
const PEAK_EVENT_LINE_RE = /^Peak event period: Yes$/;
const HEADER_RES = [JOB_CODE_LINE_RE, SERVICE_TYPE_LINE_RE, TRIP_LINE_RE, PICKUP_TIME_LINE_RE, DROPOFF_TIME_LINE_RE, GUEST_NAME_LINE_RE, GUEST_PHONE_LINE_RE, JOB_TYPE_LINE_RE, ASSIGNEE_LINE_RE, MILEAGE_LINE_RE, CHAUFFEUR_ONLY_LINE_RE, MALAYSIA_LINE_RE, BOOSTER_LINE_RE, BABY_LINE_RE, OUTSIDE_CITY_LINE_RE, DISCOUNT_LINE_RE, PEAK_EVENT_LINE_RE];

/** "In house · Driver: Ali · Vehicle: SBA1234A" / "Outsource · Source: ABC Limo", or null. */
export function jobTypeSummaryOf(notes: string | null | undefined): string | null {
  const lines = headerLines(notes);
  const type = lines.map((l) => JOB_TYPE_LINE_RE.exec(l)?.[1]).find(Boolean);
  if (!type) return null;
  return [type, ...lines.filter((l) => ASSIGNEE_LINE_RE.test(l))].join(' · ');
}

/** The leading header block of a booking's notes (time, trip and guest lines). */
function headerLines(notes: string | null | undefined): string[] {
  const out: string[] = [];
  for (const line of (notes ?? '').split('\n')) {
    const t = line.trim();
    if (!HEADER_RES.some((re) => re.test(t))) break;
    out.push(t);
  }
  return out;
}

/** The notes without their header's Start / End mileage lines — a repeated job
 *  starts with no odometer readings. */
export function withoutMileageLines(notes: string | null | undefined): string {
  const headerLength = headerLines(notes).length;
  return (notes ?? '').split('\n').filter((l, i) => i >= headerLength || !MILEAGE_LINE_RE.test(l.trim())).join('\n');
}

/** Guest name and phone from a booking's notes header (null when absent). */
export function guestOf(notes: string | null | undefined): { name: string | null; phone: string | null } {
  let name: string | null = null;
  let phone: string | null = null;
  for (const l of headerLines(notes)) {
    name ??= GUEST_NAME_LINE_RE.exec(l)?.[1] ?? null;
    phone ??= GUEST_PHONE_LINE_RE.exec(l)?.[1] ?? null;
  }
  return { name, phone };
}

/** The trip lines of a booking's notes (empty for bookings made without them). */
export function tripLinesOf(notes: string | null | undefined): string[] {
  return headerLines(notes).filter((l) => TRIP_LINE_RE.test(l));
}

/** The service type label ("Disposal" / "Transfer") from a booking's notes, or null. */
export function serviceTypeOf(notes: string | null | undefined): string | null {
  return headerLines(notes).map((l) => SERVICE_TYPE_LINE_RE.exec(l)?.[1]).find(Boolean) ?? null;
}

const TRIP_LINE_PARTS_RE = /^(Pickup|Dropoff)(?: \d+)?: (Airport|Non-airport) — (.+)$/;

/** A stored limousine job read back into its fields — what Edit job prefills. */
export interface ParsedLimousineJob {
  jobCode: string | null;
  serviceType: ServiceType | null;
  pickupTime: string | null;
  /** Disposal only. */
  dropoffTime: string | null;
  pickups: TripStop[];
  dropoffs: TripStop[];
  guestName: string;
  guestPhone: string;
  jobType: JobType | null;
  driverName: string;
  vehicleName: string;
  sourceName: string;
  vehicleType: string;
  /** In-House odometer readings; null when not recorded. */
  startMileage: number | null;
  endMileage: number | null;
  /** Disposal — Chauffeur-Only Service; null when not recorded. */
  chauffeurOnly: boolean | null;
  /** Disposal — Malaysia Disposal destination; null = not a Malaysia Disposal. */
  malaysiaDestination: MalaysiaDestination | null;
  /** Additional items (child seats, outside city area). */
  items: AdditionalItems;
  /** Peak Event Period — priced from the Peak Event rates. */
  peakEvent: boolean;
  /** The free-text notes below the header. */
  notes: string;
}

/** Inverse of the POST header: every header line back to a field, the rest as notes. */
export function parseLimousineNotes(raw: string | null | undefined): ParsedLimousineJob {
  const header = headerLines(raw);
  const out: ParsedLimousineJob = {
    jobCode: null, serviceType: null, pickupTime: null, dropoffTime: null, pickups: [], dropoffs: [], guestName: '', guestPhone: '',
    jobType: null, driverName: '', vehicleName: '', sourceName: '', vehicleType: '', startMileage: null, endMileage: null, chauffeurOnly: null, malaysiaDestination: null, items: { ...noAdditionalItems }, peakEvent: false,
    notes: (raw ?? '').split('\n').slice(header.length).join('\n').trim(),
  };
  const byLabel = <T extends string>(labels: Record<T, string>, label: string) =>
    (Object.keys(labels) as T[]).find((k) => labels[k] === label) ?? null;
  for (const l of header) {
    let m: RegExpExecArray | null;
    if ((m = JOB_CODE_LINE_RE.exec(l))) out.jobCode = m[1];
    else if ((m = SERVICE_TYPE_LINE_RE.exec(l))) out.serviceType = byLabel(SERVICE_TYPE_LABEL, m[1]);
    else if ((m = PICKUP_TIME_LINE_RE.exec(l))) out.pickupTime = m[1];
    else if ((m = DROPOFF_TIME_LINE_RE.exec(l))) out.dropoffTime = m[1];
    else if ((m = TRIP_LINE_PARTS_RE.exec(l))) {
      const stop = { locationType: byLabel(LOCATION_TYPE_LABEL, m[2])!, detail: m[3] };
      (m[1] === 'Pickup' ? out.pickups : out.dropoffs).push(stop);
    } else if ((m = GUEST_NAME_LINE_RE.exec(l))) out.guestName = m[1];
    else if ((m = GUEST_PHONE_LINE_RE.exec(l))) out.guestPhone = m[1];
    else if ((m = JOB_TYPE_LINE_RE.exec(l))) out.jobType = byLabel(JOB_TYPE_LABEL, m[1]);
    else if ((m = CHAUFFEUR_ONLY_LINE_RE.exec(l))) out.chauffeurOnly = m[1] === 'Yes';
    else if ((m = MALAYSIA_LINE_RE.exec(l))) out.malaysiaDestination = byLabel(MALAYSIA_DESTINATION_LABEL, m[1]);
    else if ((m = BOOSTER_LINE_RE.exec(l))) out.items.boosterSeats = Number(m[1]);
    else if ((m = BABY_LINE_RE.exec(l))) out.items.babySeats = Number(m[1]);
    else if (OUTSIDE_CITY_LINE_RE.test(l)) out.items.outsideCity = true;
    else if ((m = DISCOUNT_LINE_RE.exec(l))) out.items.discountPercent = Number(m[1]);
    else if (PEAK_EVENT_LINE_RE.test(l)) out.peakEvent = true;
    else if ((m = MILEAGE_LINE_RE.exec(l))) out[m[1] === 'Start' ? 'startMileage' : 'endMileage'] = Number(m[2]);
    else if ((m = ASSIGNEE_LINE_RE.exec(l))) {
      const field = ({ Driver: 'driverName', Vehicle: 'vehicleName', Source: 'sourceName', 'Vehicle type': 'vehicleType' } as const)[m[1] as 'Driver' | 'Vehicle' | 'Source' | 'Vehicle type'];
      out[field] = m[2];
    }
  }
  return out;
}

/** Every Job type field filled — In house: driver + vehicle + vehicle type;
 *  Outsource: source + vehicle type. Partial job types are allowed (saved as-is). */
export function isJobTypeComplete(d: { jobType: JobType | '' | null; driverName: string; vehicleName: string; sourceName: string; vehicleType: string }): boolean {
  if (!d.vehicleType.trim()) return false;
  if (d.jobType === 'IN_HOUSE') return Boolean(d.driverName.trim() && d.vehicleName.trim());
  if (d.jobType === 'OUTSOURCE') return Boolean(d.sourceName.trim());
  return false;
}

/** The limousine job lifecycle shown on the Limousine page. */
export type LimousineJobStatus = 'UNASSIGNED' | 'ASSIGNED' | 'COMPLETED';
export const LIMOUSINE_STATUS_LABEL: Record<LimousineJobStatus, string> = { UNASSIGNED: 'Unassigned', ASSIGNED: 'Assigned', COMPLETED: 'Completed' };

/** An Assigned job completes itself this long after it ends — a Transfer's
 *  pickup, a Disposal's dropoff, a Chauffeur job's end time. */
export const AUTO_COMPLETE_AFTER_MS = 24 * 60 * 60 * 1000;
/** Singapore is UTC+8 all year (no DST). */
const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;

/** The pickup moment — "2026-09-30" + "14:05" read as Singapore time — or null. */
export function pickupInstant(ymd: string, time: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  const t = PICKUP_TIME_RE.exec(time) ? time.split(':').map(Number) : null;
  if (!d || !t) return null;
  return new Date(Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), t[0], t[1]) - SGT_OFFSET_MS);
}

/** When the 24h auto-complete clock starts: the recorded dropoff when present,
 *  else the pickup (+ 1 hour for a Transfer). `dropoffDate` is the booking's end_date. */
export function autoCompleteFrom(p: Pick<ParsedLimousineJob,'serviceType' | 'pickupTime' | 'dropoffTime'>, pickupDate: string, dropoffDate?: string | null): Date | null {
  if (p.dropoffTime) return pickupInstant(dropoffDate || pickupDate, p.dropoffTime);
  const pickup = p.pickupTime ? pickupInstant(pickupDate, p.pickupTime) : null;
  // A Transfer with no DO time is taken to end TRANSFER_DEFAULT_MINUTES after pickup.
  return pickup && p.serviceType === 'TRANSFER' ? new Date(pickup.getTime() + TRANSFER_DEFAULT_MINUTES * 60_000) : pickup;
}

/** Assigned and at least 24h past its end (see autoCompleteFrom) → due to auto-complete. */
export function isAutoCompleteDue(notes: string | null | undefined, pickupDate: string, now: Date, dropoffDate?: string | null): boolean {
  const p = parseLimousineNotes(notes);
  if (!isJobTypeComplete(p)) return false;
  const at = autoCompleteFrom(p, pickupDate, dropoffDate);
  return at !== null && now.getTime() - at.getTime() >= AUTO_COMPLETE_AFTER_MS;
}

/** Completed from bookings.status, or (with `pickupDate`) an Assigned job 24h
 *  past its end — before the sweep has stored it; otherwise Assigned exactly
 *  when every Job type field is filled, else Unassigned. `dropoffDate` is the
 *  booking's end_date (a Disposal's dropoff day). */
export function limousineJobStatus(bookingStatus: string, notes: string | null | undefined, pickupDate?: string, now: Date = new Date(), dropoffDate?: string | null): LimousineJobStatus {
  if (bookingStatus.toUpperCase() === 'COMPLETED') return 'COMPLETED';
  if (pickupDate && isAutoCompleteDue(notes, pickupDate, now, dropoffDate)) return 'COMPLETED';
  return isJobTypeComplete(parseLimousineNotes(notes)) ? 'ASSIGNED' : 'UNASSIGNED';
}

/** The job code ("30092601") from a booking's notes, or null. */
export function jobCodeOf(notes: string | null | undefined): string | null {
  return headerLines(notes).map((l) => JOB_CODE_LINE_RE.exec(l)?.[1]).find(Boolean) ?? null;
}

/** The Disposal dropoff time ("18:00") from a booking's notes, or null. */
export function dropoffTimeOf(notes: string | null | undefined): string | null {
  return headerLines(notes).map((l) => DROPOFF_TIME_LINE_RE.exec(l)?.[1]).find(Boolean) ?? null;
}

/** The pickup time ("14:05") from a booking's notes, or null. */
export function pickupTimeOf(notes: string | null | undefined): string | null {
  for (const l of headerLines(notes)) {
    const m = PICKUP_TIME_LINE_RE.exec(l);
    if (m) return m[1];
  }
  return null;
}
