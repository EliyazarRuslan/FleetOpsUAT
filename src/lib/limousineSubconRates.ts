import { z } from 'zod';
import { accountMasterRateValuesSchema } from './limousineAccountRates';
import { CHARGE_AMOUNT_RE } from './limousineCharges';
import { ADDITIONAL_CHARGE_CODES, RATE_HOURS_RE, type ChauffeurRates, type MalaysiaRates } from './limousineRates';
import type { MalaysiaDestination } from './limousineTrip';

/** An outside limousine company we subcontract jobs to (fc_limousine_subcons). */
export interface LimousineSubcon {
  id: string;
  name: string;
}

export const SUBCON_NAME_MAX = 200;

/** Subcon Normal / Peak Period columns, in display order: Vehicle Type × these.
 *  `column` is the fc_limousine_subcon_{vehicle,peak}_rates column; Arrival and
 *  Stopover reuse the original transfer_airport_rate / extra_stop_rate columns.
 *  money = SGD DECIMAL(12,2) ("123.45"); hours = whole hours INT ("3"). */
export const SUBCON_RATE_FIELDS = [
  { key: 'arrivalRate', column: 'transfer_airport_rate', label: 'Arrival', kind: 'money' },
  { key: 'departureRate', column: 'departure_rate', label: 'Departure', kind: 'money' },
  { key: 'transferRate', column: 'transfer_rate', label: 'Transfer', kind: 'money' },
  { key: 'disposalHourlyRate', column: 'disposal_hourly_rate', label: 'Disposal', kind: 'money' },
  { key: 'minDisposalHours', column: 'min_disposal_hours', label: 'Minimum Disposal Hours', kind: 'hours' },
  { key: 'midnightSurcharge', column: 'midnight_surcharge', label: 'Midnight Surcharge', kind: 'money' },
  { key: 'stopoverCharge', column: 'extra_stop_rate', label: 'Stopover charge', kind: 'money' },
  { key: 'outsideCitySurcharge', column: 'outside_city_surcharge', label: 'Outside City surcharge', kind: 'money' },
] as const;

export type SubconRateFieldKey = (typeof SUBCON_RATE_FIELDS)[number]['key'];
export type SubconRowValues = Record<SubconRateFieldKey, string>;

export interface SubconRateRow {
  vehicleType: string;
  values: SubconRowValues;
}

/** A subcon's rate sheet: what they charge us — Normal / Peak Period matrices and
 *  Normal / Peak Malaysia Disposal. Blank = not quoted (nothing falls back to
 *  General Rates). Subcons charge the General Rates Additional charges, so a
 *  sheet has none of its own. */
export interface SubconRateValues {
  standard: SubconRateRow[];
  peak: SubconRateRow[];
  malaysia: MalaysiaRates;
  /** Malaysia Disposal for a Peak Event job. */
  peakMalaysia: MalaysiaRates;
  /** Chauffeur Hourly Rates — what they charge per hour for a Farm-Out Chauffeur job
   *  (fc_limousine_subcon_general_rates CHAUFFEUR_* keys, as General Rates). */
  chauffeur: ChauffeurRates;
}

/** fc_limousine_subcon_general_rates keys for a destination's Peak Malaysia cells. */
export const peakMalaysiaRateKeys = (d: MalaysiaDestination) => ({ minHours: `PEAK_MY_${d}_MIN_HOURS`, rate: `PEAK_MY_${d}_RATE` });

export const emptySubconRowValues = (): SubconRowValues =>
  Object.fromEntries(SUBCON_RATE_FIELDS.map((field) => [field.key, ''])) as SubconRowValues;

const money = z.string().refine((value) => value === '' || CHARGE_AMOUNT_RE.test(value));
const wholeHours = z.string().refine((value) => value === '' || RATE_HOURS_RE.test(value));
const subconRowSchema = z.object({
  vehicleType: z.string().trim().min(1).max(200),
  values: z.object(Object.fromEntries(SUBCON_RATE_FIELDS.map((field) => [field.key, field.kind === 'hours' ? wholeHours : money]))) as unknown as z.ZodType<SubconRowValues>,
});

export const subconRateValuesSchema = z.object({
  standard: z.array(subconRowSchema).max(500),
  peak: z.array(subconRowSchema).max(500),
  malaysia: accountMasterRateValuesSchema.shape.malaysia,
  peakMalaysia: accountMasterRateValuesSchema.shape.malaysia,
  chauffeur: accountMasterRateValuesSchema.shape.chauffeur,
}) satisfies z.ZodType<SubconRateValues>;

/** Outside City is a per-vehicle subcon column: these General Rates Additional
 *  charges are priced from it instead. */
export const SUBCON_MATRIX_CHARGE_CODES: readonly string[] = [
  ADDITIONAL_CHARGE_CODES.OUTSIDE_CITY_LARGE,
  ADDITIONAL_CHARGE_CODES.OUTSIDE_CITY_STANDARD,
];

/** Additional charges are keyed by the general row's code, or its id for rows
 *  the pricing does not read (user-added rows have no code). */
export const additionalChargeKey = (charge: { id: string; code: string | null }) => charge.code ?? charge.id;

/** Case- and space-insensitive name match, so "top  limo" finds "Top Limo". */
export const sameSubconName = (a: string, b: string) =>
  a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();
