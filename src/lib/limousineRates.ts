/** Limousine rate matrix — one row per Vehicle Type (fc_limousine_rates), keyed
 *  by the vehicle type NAME (jobs store their vehicle type as text), one column
 *  per base charge — and calculateFare, which Edit Charges uses to price a job.
 *  Money is SGD DECIMAL(12,2), carried as "123.45" strings; blank = not set. */
import { amountToCents, CHARGE_AMOUNT_RE, type ChargeType } from './limousineCharges';
import {
  disposalMinutes, formatHrs, formatJobDate, formatTimeRange, isLargeCoach, MALAYSIA_DESTINATION_LABEL,
  type AdditionalItems, type MalaysiaDestination, type ServiceType, type TripStop,
} from './limousineTrip';

/** Limousine → Rates tabs, one rate table each. Labels are renamable (stored in
 *  fc_limousine_rate_tabs); the key is fixed and decides which table a tab shows. */
export const RATE_TABS = [
  // Normal Period + Peak Period matrices, Malaysia Disposal, Additional charges.
  { key: 'DISPOSAL', defaultLabel: 'Disposal' },
  // Chauffeur-Only Service rates + chauffeur charges (service withdrawn for now).
  { key: 'CHAUFFEUR', defaultLabel: 'Chauffeur' },
  // Public holidays live at Admin → Public Holidays (src/lib/publicHolidays.ts).
] as const;
export type RateTabKey = (typeof RATE_TABS)[number]['key'];
export const RATE_TAB_LABEL_MAX = 40;

/** The two vehicle rate matrices: standard, and the Peak Event Period one
 *  (same shape; a job marked Peak Event Period is priced from it). */
export const RATE_SETS = ['standard', 'peak'] as const;
export type RateSet = (typeof RATE_SETS)[number];

/** The matrix columns, in display order. `kind` decides storage and input:
 *  money = SGD DECIMAL(12,2) ("123.45"); hours = whole hours INT ("3"). */
export const RATE_FIELDS = [
  { key: 'transferAirportRate', column: 'transfer_airport_rate', label: 'Transfer Pickup at airport', kind: 'money' },
  { key: 'transferRate', column: 'transfer_rate', label: 'Transfer Standard', kind: 'money' },
  { key: 'disposalHourlyRate', column: 'disposal_hourly_rate', label: 'Disposal per hour', kind: 'money' },
  // Per-vehicle Disposal floor (billed hours never below it). Stored only for now —
  // calculateFare still uses DISPOSAL_MIN_HOURS / PEAK_DISPOSAL_MIN_HOURS.
  { key: 'minDisposalHours', column: 'min_disposal_hours', label: 'Minimum Disposal Hours', kind: 'hours' },
  { key: 'midnightSurcharge', column: 'midnight_surcharge', label: 'Midnight Surcharge', note: '2300–0659hrs', kind: 'money' },
  { key: 'extraStopRate', column: 'extra_stop_rate', label: 'Extra pickup/dropoff location', kind: 'money' },
] as const;

export type RateField = (typeof RATE_FIELDS)[number];
export type RateFieldKey = RateField['key'];
export type RateValues = Record<RateFieldKey, string>;

export const emptyRateValues = (): RateValues =>
  Object.fromEntries(RATE_FIELDS.map((f) => [f.key, ''])) as RateValues;

/** Blank (not set) or SGD with up to 2 decimals. */
export function isRateValueValid(value: string): boolean {
  const v = value.trim();
  return v === '' || CHARGE_AMOUNT_RE.test(v);
}

/** Whole hours, 1–999. */
export const RATE_HOURS_RE = /^[1-9]\d{0,2}$/;

/** Blank, or valid for the field's kind (SGD amount / whole hours). */
export function isRateFieldValueValid(field: Pick<RateField, 'kind'>, value: string): boolean {
  const v = value.trim();
  return v === '' || (field.kind === 'hours' ? RATE_HOURS_RE.test(v) : CHARGE_AMOUNT_RE.test(v));
}

/** Strip what the field can't hold as the user types: digits only for hours. */
export function cleanRateFieldInput(field: Pick<RateField, 'kind'>, value: string): string {
  return value.replace(field.kind === 'hours' ? /\D/g : /[^\d.]/g, '');
}

/** Every cell blank — saving such a row removes it from the matrix. */
export function isBlankRate(values: RateValues): boolean {
  return RATE_FIELDS.every((f) => !values[f.key].trim());
}

/** Case-insensitive, whitespace-collapsed — how a job's vehicle type finds its matrix row. */
export function rateKeyOf(vehicleType: string): string {
  return vehicleType.trim().replace(/\s+/g, ' ').toLowerCase();
}

// ── Fare calculation (Edit Charges) ─────────────────────────────────────────

/** Disposal is billed for at least this many hours ("Min. 3 hrs"). */
export const DISPOSAL_MIN_HOURS = 3;
/** …and at least this many in a Peak Event Period. */
export const PEAK_DISPOSAL_MIN_HOURS = 4;
/** Midnight surcharge window on the pickup time: 2300 to 0659 inclusive. */
const MIDNIGHT_FROM_MIN = 23 * 60;
const MIDNIGHT_UNTIL_MIN = 7 * 60;

/** The charge-line types the calculation owns; Recalculate replaces only these. */
export const CALCULATED_CHARGE_TYPES: readonly ChargeType[] = ['BASE_FARE', 'CHAUFFEUR', 'EXTRA_STOP', 'MIDNIGHT_SURCHARGE', 'ADDITIONAL_ITEM', 'DISCOUNT'];

/** "12.5" → 12.5 (0–100, up to 2 decimals); 0 for blank or anything else. */
export const DISCOUNT_PERCENT_RE = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;
export function parseDiscountPercent(value: string): number {
  const v = value.trim();
  return DISCOUNT_PERCENT_RE.test(v) ? Number(v) : 0;
}

/** The customer fare less a percentage discount, as its own Discount line
 *  (negative cents; rounded to the cent). Not applied to subcon costs, nor when a
 *  Master contract prices the job — the caller decides. 0% = unchanged. */
export function applyDiscount(fare: FareResult, percent: number | undefined): FareResult {
  if (!fare.ok || !percent || percent <= 0) return fare;
  const off = Math.round((fare.totalCents * Math.min(percent, 100)) / 100);
  if (off <= 0) return fare;
  const lines = [...fare.lines, { chargeType: 'DISCOUNT' as const, description: `Discount ${percent}%`, cents: -off }];
  return { ok: true, lines, totalCents: fare.totalCents - off };
}

/** A Transfer that claimed a Limousine credit: its base fare is prepaid, so the
 *  Base fare line is S$0 (marked as such). Extra stops, surcharges and items stay. */
export const LIMOUSINE_CREDIT_TAG = ' — Limousine credit';
export function waiveBaseFare(fare: FareResult): FareResult {
  if (!fare.ok) return fare;
  const lines = fare.lines.map((l) => (l.chargeType === 'BASE_FARE'
    ? { ...l, cents: 0, description: l.description.endsWith(LIMOUSINE_CREDIT_TAG) ? l.description : `${l.description}${LIMOUSINE_CREDIT_TAG}` }
    : l));
  return { ok: true, lines, totalCents: lines.reduce((sum, l) => sum + l.cents, 0) };
}

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Pickup at 2300–0659hrs. */
export function isMidnightPickup(pickupTime: string): boolean {
  const m = minutesOf(pickupTime);
  return m >= MIDNIGHT_FROM_MIN || m < MIDNIGHT_UNTIL_MIN;
}

/** Hours used, pickup date+time → dropoff date+time (across days: 26 Sep 2200 →
 *  27 Sep 0200 = 4h). A job saved before the dropoff date existed (dropoff date =
 *  pickup date, dropoff ≤ pickup time) reads the dropoff as next day. */
export function disposalHoursUsed(pickupDate: string, pickupTime: string, dropoffDate: string | null, dropoffTime: string): number {
  return disposalMinutes(pickupDate, pickupTime, dropoffDate, dropoffTime) / 60;
}

/** Whole-hour blocks, rounded up (3.2 → 4), never below the minimum (1.6 → 3). */
export function disposalBilledHours(hoursUsed: number, minHours: number = DISPOSAL_MIN_HOURS): number {
  return Math.max(minHours, Math.ceil(hoursUsed - 1e-9));
}

export interface FareInput {
  serviceType: ServiceType;
  /** YYYY-MM-DD */
  pickupDate: string;
  /** HH:MM */
  pickupTime: string | null;
  /** YYYY-MM-DD — Disposal only (the booking's end_date) */
  dropoffDate: string | null;
  /** HH:MM — Disposal only */
  dropoffTime: string | null;
  /** Disposal — Chauffeur-Only Service: priced from the General rates chauffeur table. */
  chauffeurOnly?: boolean;
  /** Disposal — Malaysia Disposal destination: base fare from the General rates Malaysia table. */
  malaysiaDestination?: MalaysiaDestination | null;
  /** Additional items — priced by withAdditionalItems from the Additional charges table. */
  items?: AdditionalItems;
  /** Peak Event Period: the caller passes the Peak Event rates row; Disposal minimum 4h. */
  peakEvent?: boolean;
  pickups: readonly TripStop[];
  dropoffs: readonly TripStop[];
}

export interface FareLine { chargeType: ChargeType; description: string; cents: number }
export type FareResult = { ok: true; lines: FareLine[]; totalCents: number } | { ok: false; error: string };

/** 192 → "3 hrs 12 mins", 180 → "3 hrs", 45 → "45 mins", 60 → "1 hr". */
export function hrsMins(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return [h ? `${h} hr${h === 1 ? '' : 's'}` : '', m ? `${m} min${m === 1 ? '' : 's'}` : ''].filter(Boolean).join(' ') || '0 mins';
}

const sgd = (cents: number) => `S$${cents % 100 ? (cents / 100).toFixed(2) : cents / 100}`;

/** Applies a vehicle type's matrix row to a job:
 *  - Base fare — Transfer: "Pickup at airport" when the (first) pickup is an Airport,
 *    else "Standard". Disposal: hourly rate × ceil(hours used), minimum 3h.
 *    A Malaysia Disposal instead uses its destination's General rates row:
 *    rate × ceil(hours used), never below that destination's minimum booking.
 *  - Extra pickup/dropoff — every pickup / dropoff beyond the first of each (both types).
 *  - Midnight surcharge — once, when the pickup is at 2300–0659hrs (both types). */
export function calculateFare(job: FareInput, rate: RateValues, opts: {
  malaysiaRates?: MalaysiaRates;
  /** Disposal floor in hours, replacing the 3h / 4h (Peak) default — Subcon Rates' Minimum Disposal Hours. */
  disposalMinHours?: number;
} = {}): FareResult {
  if (!job.pickupTime) return { ok: false, error: 'The job has no pickup time.' };
  const lines: FareLine[] = [];
  const matrix = job.peakEvent ? 'Peak Event rates matrix' : 'matrix';
  const missing = (label: string) => ({ ok: false as const, error: `No "${label}" rate in the ${matrix} for this vehicle type.` });
  const peak = job.peakEvent ? ' (Peak Event)' : '';

  if (job.serviceType === 'TRANSFER') {
    const atAirport = job.pickups[0]?.locationType === 'AIRPORT';
    const base = amountToCents(atAirport ? rate.transferAirportRate : rate.transferRate);
    if (base === null) return missing(atAirport ? 'Transfer Pickup at airport' : 'Transfer Standard');
    lines.push({ chargeType: 'BASE_FARE', description: `${atAirport ? 'Transfer — pickup at airport' : 'Transfer — standard'}${peak}`, cents: base });
  } else if (job.malaysiaDestination) {
    if (!job.dropoffTime) return { ok: false, error: 'Disposal jobs need a dropoff time to calculate.' };
    const dest = MALAYSIA_DESTINATION_LABEL[job.malaysiaDestination];
    const row = opts.malaysiaRates?.[job.malaysiaDestination];
    const hourly = row ? amountToCents(row.rate) : null;
    if (hourly === null) return { ok: false, error: `No Malaysia Disposal rate set for ${dest} in General rates.` };
    const minHours = row?.minHours.trim() ? Number(row.minHours) : DISPOSAL_MIN_HOURS;
    const used = disposalHoursUsed(job.pickupDate, job.pickupTime, job.dropoffDate, job.dropoffTime);
    const billed = disposalBilledHours(used, minHours);
    const span = formatTimeRange(job.pickupTime, job.dropoffTime, { pickupDate: job.pickupDate, dropoffDate: job.dropoffDate });
    lines.push({
      chargeType: 'BASE_FARE',
      description: `Malaysia Disposal — ${dest} ${span} (${hrsMins(Math.round(used * 60))}; minimum ${hrsMins(Math.ceil(minHours) * 60)}) → ${hrsMins(billed * 60)} × ${sgd(hourly)}`,
      cents: billed * hourly,
    });
  } else {
    if (!job.dropoffTime) return { ok: false, error: 'Disposal jobs need a dropoff time to calculate.' };
    const hourly = amountToCents(rate.disposalHourlyRate);
    if (hourly === null) return missing('Disposal per hour');
    const used = disposalHoursUsed(job.pickupDate, job.pickupTime, job.dropoffDate, job.dropoffTime);
    // Peak Event Period: at least 4 hours instead of 3 — unless the caller sets its own floor.
    const minHours = opts.disposalMinHours ?? (job.peakEvent ? PEAK_DISPOSAL_MIN_HOURS : DISPOSAL_MIN_HOURS);
    const billed = disposalBilledHours(used, minHours);
    const span = formatTimeRange(job.pickupTime, job.dropoffTime, { pickupDate: job.pickupDate, dropoffDate: job.dropoffDate });
    const showMinimum = job.peakEvent || opts.disposalMinHours !== undefined;
    lines.push({
      chargeType: 'BASE_FARE',
      description: `Disposal${peak} ${span} (${hrsMins(Math.round(used * 60))}${showMinimum ? `; minimum ${hrsMins(minHours * 60)}` : ''}) → ${hrsMins(billed * 60)} × ${sgd(hourly)}`,
      cents: billed * hourly,
    });
  }

  const extraPickups = Math.max(0, job.pickups.length - 1);
  // A Disposal has no dropoff location — an old job's stored one is not charged.
  const extraDropoffs = job.serviceType === 'DISPOSAL' ? 0 : Math.max(0, job.dropoffs.length - 1);
  const extra = extraPickups + extraDropoffs;
  if (extra > 0) {
    const each = amountToCents(rate.extraStopRate);
    if (each === null) return missing('Extra pickup/dropoff location');
    // "1 extra pickup × S$20" / "1 extra pickup + 2 extra dropoffs × S$20"
    const which = [
      ...(extraPickups ? [`${extraPickups} extra pickup${extraPickups > 1 ? 's' : ''}`] : []),
      ...(extraDropoffs ? [`${extraDropoffs} extra dropoff${extraDropoffs > 1 ? 's' : ''}`] : []),
    ].join(' + ');
    lines.push({ chargeType: 'EXTRA_STOP', description: `${which} × ${sgd(each)}`, cents: extra * each });
  }

  if (isMidnightPickup(job.pickupTime)) {
    const surcharge = amountToCents(rate.midnightSurcharge);
    if (surcharge === null) return missing('Midnight Surcharge');
    lines.push({ chargeType: 'MIDNIGHT_SURCHARGE', description: `Pickup at ${formatHrs(job.pickupTime)} (2300–0659hrs)`, cents: surcharge });
  }

  return { ok: true, lines, totalCents: lines.reduce((s, l) => s + l.cents, 0) };
}

// ── General rates: Malaysia Disposal (per hour, minimum booking) ───────────

/** Per destination: minimum booking (hours) and rate (S$ per hour), "" = not set. */
export type MalaysiaRates = Record<MalaysiaDestination, { minHours: string; rate: string }>;
/** fc_limousine_general_rates keys for a destination's two cells. */
export const malaysiaRateKeys = (d: MalaysiaDestination) => ({ minHours: `MY_${d}_MIN_HOURS`, rate: `MY_${d}_RATE` });

// ── General rates: Additional charges (Item · Charge · Description) ────────

/** A row of the Additional charges table (fc_limousine_additional_charges).
 *  `code` marks a row the pricing reads (not deletable); user rows have none. */
export interface AdditionalCharge {
  id: string;
  code: string | null;
  item: string;
  /** "100.00" */
  charge: string;
  description: string;
}
/** Codes of the Additional charges the pricing uses. */
export const ADDITIONAL_CHARGE_CODES = {
  // Kept on Rates → Chauffeur; not applied while Chauffeur-Only Service is withdrawn.
  CHAUFFEUR_ENTERING_MALAYSIA: 'CHAUFFEUR_ENTERING_MALAYSIA',
  BOOSTER_SEAT: 'BOOSTER_SEAT',
  BABY_SEAT: 'BABY_SEAT',
  OUTSIDE_CITY_LARGE: 'OUTSIDE_CITY_LARGE',
  OUTSIDE_CITY_STANDARD: 'OUTSIDE_CITY_STANDARD',
} as const;
export const ADDITIONAL_ITEM_MAX = 100;
export const ADDITIONAL_DESCRIPTION_MAX = 500;

/** Additional items priced from the Additional charges table, one line each:
 *  booster seats and baby seats per seat; an outside-city-area pickup/dropoff
 *  once — the 23-Seater / 44-Seater rate for those, the standard rate otherwise. */
export function calculateAdditionalItems(items: AdditionalItems, vehicleType: string, charges: readonly AdditionalCharge[]): FareResult {
  const lines: FareLine[] = [];
  const byCode = (code: string) => charges.find((c) => c.code === code);
  const priced = (code: string, what: string): { error: string } | { cents: number; row: AdditionalCharge } => {
    const row = byCode(code);
    const cents = row ? amountToCents(row.charge) : null;
    return cents === null || !row ? { error: `No "${what}" charge in General rates → Additional charges.` } : { cents, row };
  };
  for (const [count, code, noun] of [
    [items.boosterSeats, ADDITIONAL_CHARGE_CODES.BOOSTER_SEAT, 'booster seat'],
    [items.babySeats, ADDITIONAL_CHARGE_CODES.BABY_SEAT, 'baby seat'],
  ] as const) {
    if (!count) continue;
    const p = priced(code, noun === 'booster seat' ? 'Booster seat' : 'Baby seat');
    if ('error' in p) return { ok: false, error: p.error };
    lines.push({ chargeType: 'ADDITIONAL_ITEM', description: `${count} ${noun}${count > 1 ? 's' : ''} × ${sgd(p.cents)}`, cents: count * p.cents });
  }
  if (items.outsideCity) {
    const large = isLargeCoach(vehicleType);
    const p = priced(large ? ADDITIONAL_CHARGE_CODES.OUTSIDE_CITY_LARGE : ADDITIONAL_CHARGE_CODES.OUTSIDE_CITY_STANDARD,
      large ? 'Outside city area — 23-Seater and 44-Seater' : 'Outside city area — others');
    if ('error' in p) return { ok: false, error: p.error };
    lines.push({
      chargeType: 'ADDITIONAL_ITEM',
      description: `Pick-up or drop-off outside city area${large ? ` (${vehicleType.trim()})` : ''}${p.row.description ? `\n${p.row.description}` : ''}`,
      cents: p.cents,
    });
  }
  return { ok: true, lines, totalCents: lines.reduce((s, l) => s + l.cents, 0) };
}

/** A fare plus its additional-item lines (an error from either wins). */
export function withAdditionalItems(fare: FareResult, items: AdditionalItems, vehicleType: string, charges: readonly AdditionalCharge[]): FareResult {
  if (!fare.ok) return fare;
  const extra = calculateAdditionalItems(items, vehicleType, charges);
  if (!extra.ok) return extra;
  const lines = [...fare.lines, ...extra.lines];
  return { ok: true, lines, totalCents: lines.reduce((s, l) => s + l.cents, 0) };
}

// ── General rates: Chauffeur-Only Service (per hour) ───────────────────────

/** General rates tab → Chauffeur rates (fc_limousine_general_rates.rate_key). */
export const CHAUFFEUR_RATE_FIELDS = [
  { key: 'CHAUFFEUR_DAY', label: '0700 – 2259hrs', band: 'Weekday non-midnight' },
  { key: 'CHAUFFEUR_NIGHT', label: '2300 – 0659hrs', band: 'Weekday midnight' },
  { key: 'CHAUFFEUR_WEEKEND_PH', label: 'Weekends & Public Holidays', band: 'Weekend / Public holiday' },
] as const;
export type ChauffeurRateKey = (typeof CHAUFFEUR_RATE_FIELDS)[number]['key'];
export type ChauffeurRates = Record<ChauffeurRateKey, string>;

/** Chauffeur time is billed per minute, for at least 8 hours. */
export const CHAUFFEUR_MIN_HOURS = 8;
const DAY_BAND_FROM = 7 * 60;   // 0700
const DAY_BAND_UNTIL = 23 * 60; // 2259 inclusive

/** The chauffeur rate band for a moment: a weekend or public-holiday DATE is
 *  that rate all day; otherwise 0700–2259 day, 2300–0659 night. */
export function chauffeurBandAt(ymd: string, minuteOfDay: number, holidays: ReadonlySet<string>): ChauffeurRateKey {
  const weekday = new Date(`${ymd}T00:00:00Z`).getUTCDay();
  if (weekday === 0 || weekday === 6 || holidays.has(ymd)) return 'CHAUFFEUR_WEEKEND_PH';
  return minuteOfDay >= DAY_BAND_FROM && minuteOfDay < DAY_BAND_UNTIL ? 'CHAUFFEUR_DAY' : 'CHAUFFEUR_NIGHT';
}

const ymdOfDay = (dayNumber: number) => new Date(dayNumber * 86_400_000).toISOString().slice(0, 10);

/** "7 Oct 2026 2100hrs – 2300hrs", or across days "7 Oct 2026 2300hrs – 8 Oct 2026 0700hrs"
 *  (absolute minutes from day 0 of the epoch). */
function spanText(fromAbs: number, toAbs: number): string {
  const at = (abs: number) => ({ ymd: ymdOfDay(Math.floor(abs / 1440)), hhmm: `${String(Math.floor((abs % 1440) / 60)).padStart(2, '0')}${String(abs % 60).padStart(2, '0')}hrs` });
  const a = at(fromAbs);
  const b = at(toAbs);
  const range = a.ymd === b.ymd ? `${formatJobDate(a.ymd)} ${a.hhmm} – ${b.hhmm}` : `${formatJobDate(a.ymd)} ${a.hhmm} – ${formatJobDate(b.ymd)} ${b.hhmm}`;
  return `${range} (${hrsMins(toAbs - fromAbs)})`;
}

/** Seconds past midnight of "HH:MM" or "HH:MM:SS". */
const secondsOf = (time: string) => minutesOf(time) * 60 + (Number(time.slice(6, 8)) || 0);

/** Chauffeur minutes billed: time used rounded UP to the whole minute
 *  (18 min 42 s → 19 min), never below the 8-hour minimum. */
export function chauffeurBilledMinutes(pickupDate: string, pickupTime: string, dropoffDate: string | null, dropoffTime: string): number {
  const seconds = disposalMinutes(pickupDate, pickupTime, dropoffDate, dropoffTime) * 60 + secondsOf(dropoffTime) % 60 - secondsOf(pickupTime) % 60;
  return Math.max(CHAUFFEUR_MIN_HOURS * 60, Math.ceil(seconds / 60 - 1e-9));
}

/** Chauffeur-Only Service, as ONE charge line, priced per minute from the
 *  hourly rates: billed minutes = time used rounded up to the minute, minimum
 *  8 hours. Minutes run on from the pickup (minimum padding included) and each
 *  is charged at the band in force at that minute — weekday non-midnight /
 *  midnight, or weekend / public holiday all day. A band's amount is
 *  minutes × hourly ÷ 60, rounded to the cent. The amount is the total; the
 *  description breaks it down per band with its time spans. */
export function calculateChauffeurFare(
  job: FareInput, rates: ChauffeurRates, holidays: ReadonlySet<string>,
  // enteringMalaysia: a Chauffeur job's own Yes/No (default: the job is a Malaysia Disposal).
  // ratesLabel: where the hourly rates come from, for the "not set" message.
  opts: { enteringMalaysiaCents?: number | null; enteringMalaysia?: boolean; ratesLabel?: string } = {},
): FareResult {
  if (!job.pickupTime) return { ok: false, error: 'The job has no pickup time.' };
  if (!job.dropoffTime) return { ok: false, error: 'Disposal jobs need a dropoff time to calculate.' };
  const billed = chauffeurBilledMinutes(job.pickupDate, job.pickupTime, job.dropoffDate, job.dropoffTime);

  // Absolute minute of the pickup; minute k is start + k.
  const start = (Date.parse(`${job.pickupDate}T00:00:00Z`) / 86_400_000) * 1440 + minutesOf(job.pickupTime);
  const minutesByBand = new Map<ChauffeurRateKey, number>();
  const spansByBand = new Map<ChauffeurRateKey, [number, number][]>();
  for (let k = 0; k < billed; k += 1) {
    const at = start + k;
    const band = chauffeurBandAt(ymdOfDay(Math.floor(at / 1440)), at % 1440, holidays);
    minutesByBand.set(band, (minutesByBand.get(band) ?? 0) + 1);
    const spans = spansByBand.get(band) ?? [];
    const last = spans[spans.length - 1];
    if (last && last[1] === at) last[1] = at + 1; // contiguous with the previous minute of this band
    else spans.push([at, at + 1]);
    spansByBand.set(band, spans);
  }

  // One Chauffeur line: the amount is the total of every band; the description
  // keeps the breakdown — a block per band, separated by a blank line:
  //   "Weekday non-midnight: 16 hrs × S$45/hr = S$720" + one time span per line.
  const blocks: string[] = [];
  let totalCents = 0;
  for (const f of CHAUFFEUR_RATE_FIELDS) {
    const minutes = minutesByBand.get(f.key);
    if (!minutes) continue;
    const hourly = amountToCents(rates[f.key] ?? '');
    if (hourly === null) return { ok: false, error: `No "${f.label}" chauffeur rate set in ${opts.ratesLabel ?? 'General rates'}.` };
    // Per minute from the hourly rate, rounded to the cent per band.
    const cents = Math.round((minutes * hourly) / 60);
    const spans = (spansByBand.get(f.key) ?? []).map(([a, b]) => spanText(a, b));
    blocks.push([`${f.band}: ${hrsMins(minutes)} × ${sgd(hourly)}/hr = ${sgd(cents)}`, ...spans].join('\n'));
    totalCents += cents;
  }
  // Entering Malaysia adds the "Chauffeur Entering Malaysia" additional charge.
  if (opts.enteringMalaysia ?? Boolean(job.malaysiaDestination)) {
    const entering = opts.enteringMalaysiaCents;
    if (entering === null || entering === undefined) return { ok: false, error: 'No "Chauffeur Entering Malaysia" charge in General rates → Additional charges.' };
    blocks.push(`Entering Malaysia: ${sgd(entering)}`);
    totalCents += entering;
  }
  return { ok: true, lines: [{ chargeType: 'CHAUFFEUR', description: blocks.join('\n\n'), cents: totalCents }], totalCents };
}

/** A Chauffeur-Only Disposal priced in full: the vehicle's Disposal base fare
 *  (and extra pickup/dropoff locations) from the Vehicle rates matrix, then the
 *  Chauffeur lines. The vehicle midnight surcharge is not added — the chauffeur
 *  midnight / weekend / public-holiday bands price those hours. */
export function calculateChauffeurJob(
  job: FareInput, vehicleRate: RateValues, chauffeurRates: ChauffeurRates, holidays: ReadonlySet<string>,
  opts: { malaysiaRates?: MalaysiaRates; enteringMalaysiaCents?: number | null } = {},
): FareResult {
  const vehicle = calculateFare({ ...job, chauffeurOnly: false }, vehicleRate, { malaysiaRates: opts.malaysiaRates });
  if (!vehicle.ok) return vehicle;
  const chauffeur = calculateChauffeurFare(job, chauffeurRates, holidays, { enteringMalaysiaCents: opts.enteringMalaysiaCents });
  if (!chauffeur.ok) return chauffeur;
  const lines = [...vehicle.lines.filter((l) => l.chargeType !== 'MIDNIGHT_SURCHARGE'), ...chauffeur.lines];
  return { ok: true, lines, totalCents: lines.reduce((s, l) => s + l.cents, 0) };
}

/** 9250 → "92.50" — the charge-line amount format. */
export function centsToAmount(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}
