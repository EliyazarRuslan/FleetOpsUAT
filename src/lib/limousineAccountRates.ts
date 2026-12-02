import { z } from 'zod';
import { ADDITIONAL_CHARGE_CODES, CHAUFFEUR_RATE_FIELDS, emptyRateValues, RATE_FIELDS, RATE_HOURS_RE, type AdditionalCharge, type ChauffeurRates, type MalaysiaRates, type RateValues } from './limousineRates';
import { CHARGE_AMOUNT_RE } from './limousineCharges';
import { MALAYSIA_DESTINATIONS } from './limousineTrip';

export interface AccountMasterRateRow {
  vehicleType: string;
  values: RateValues;
}

export interface AccountMasterAdditionalCharge {
  code: string;
  charge: string;
  description: string;
}

export interface AccountMasterRateValues {
  standard: AccountMasterRateRow[];
  peak: AccountMasterRateRow[];
  chauffeur: ChauffeurRates;
  malaysia: MalaysiaRates;
  additionalCharges: AccountMasterAdditionalCharge[];
}

/** A Transfer job that claimed one of a Master contract's Limousine Credits. */
export interface MasterCreditClaim {
  bookingId: string;
  jobCode: string | null;
  /** YYYY-MM-DD, or null when the job is gone. */
  pickupDate: string | null;
  claimedAt: string;
  cancelled: boolean;
  state: MasterCreditState;
}

/** HELD: kept for a job not yet done. USED: consumed. REFUNDED: given back to the contract. */
export type MasterCreditState = 'HELD' | 'USED' | 'REFUNDED';

/** A claim's state from its job. A credit is used once the job is Completed, outsourced
 *  (farm-out), or cancelled without a refund; a cancelled job may refund it instead. */
export function masterCreditState(job: { refunded: boolean; completed: boolean; outsourced: boolean; cancelled: boolean }): MasterCreditState {
  if (job.cancelled) return job.refunded ? 'REFUNDED' : 'USED';
  return job.completed || job.outsourced ? 'USED' : 'HELD';
}

export interface AccountMasterRatePeriod extends AccountMasterRateValues {
  id: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  updatedAt: string;
  /** Prepaid Transfer jobs (null = none). */
  credits?: number | null;
  /** Claims whose job is Completed. */
  creditsUsed?: number;
  /** Claims whose job is not Completed yet — held, not used. */
  creditsReserved?: number;
  creditClaims?: MasterCreditClaim[];
}

/** Limousine Credits as typed: whole numbers only, '' = none. */
export const MASTER_CREDITS_MAX = 100_000;
export const masterCreditsSchema = z.number().int().min(0).max(MASTER_CREDITS_MAX).nullable();

/** Credits a new job can still claim: neither used nor held for a job (0 when it carries none). */
export const creditsRemaining = (period: Pick<AccountMasterRatePeriod, 'credits' | 'creditsUsed' | 'creditsReserved'> | null | undefined) =>
  Math.max(0, (period?.credits ?? 0) - (period?.creditsUsed ?? 0) - (period?.creditsReserved ?? 0));

const money = z.string().refine((value) => value === '' || CHARGE_AMOUNT_RE.test(value));
const wholeHours = z.string().refine((value) => value === '' || RATE_HOURS_RE.test(value));
const rateValuesSchema = z.object(Object.fromEntries(RATE_FIELDS.map((field) => [field.key, field.kind === 'hours' ? wholeHours : money]))) as unknown as z.ZodType<RateValues>;
const chauffeurSchema = z.object(Object.fromEntries(CHAUFFEUR_RATE_FIELDS.map((field) => [field.key, money]))) as unknown as z.ZodType<ChauffeurRates>;
const malaysiaSchema = z.object(Object.fromEntries(MALAYSIA_DESTINATIONS.map((destination) => {
  return [destination, z.object({
    minHours: z.string().refine((value) => value === '' || /^\d{1,3}(\.\d)?$/.test(value)),
    rate: money,
  })];
}))) as unknown as z.ZodType<MalaysiaRates>;

const masterRateRowSchema = z.object({
  vehicleType: z.string().trim().min(1).max(200),
  values: rateValuesSchema,
});

export const accountMasterRateValuesSchema = z.object({
  standard: z.array(masterRateRowSchema).max(500),
  peak: z.array(masterRateRowSchema).max(500),
  chauffeur: chauffeurSchema,
  malaysia: malaysiaSchema,
  additionalCharges: z.array(z.object({
    code: z.string().trim().min(1).max(80),
    charge: money,
    description: z.string().max(500),
  })).max(100),
}) satisfies z.ZodType<AccountMasterRateValues>;

export const emptyAccountMasterRateValues = (): AccountMasterRateValues => ({
  standard: [],
  peak: [],
  chauffeur: Object.fromEntries(CHAUFFEUR_RATE_FIELDS.map((field) => [field.key, ''])) as ChauffeurRates,
  malaysia: Object.fromEntries(MALAYSIA_DESTINATIONS.map((destination) => [destination, { minHours: '', rate: '' }])) as MalaysiaRates,
  additionalCharges: [],
});

export function mergeAccountMasterVehicleRates(
  vehicleType: string,
  general: readonly AccountMasterRateRow[],
  master: readonly AccountMasterRateRow[] | undefined,
): AccountMasterRateRow | undefined {
  const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();
  const base = general.find((row) => normalize(row.vehicleType) === normalize(vehicleType));
  const custom = master?.find((row) => normalize(row.vehicleType) === normalize(vehicleType));
  if (!base && !custom) return undefined;
  const fallback = base?.values ?? emptyRateValues();
  const overrides = custom?.values ?? emptyRateValues();
  return {
    vehicleType,
    values: Object.fromEntries(RATE_FIELDS.map((field) => [
      field.key,
      overrides[field.key].trim() || fallback[field.key],
    ])) as RateValues,
  };
}

export function mergeAccountMasterChauffeurRates(general: ChauffeurRates, master?: ChauffeurRates): ChauffeurRates {
  return Object.fromEntries(CHAUFFEUR_RATE_FIELDS.map((field) => [
    field.key,
    master?.[field.key]?.trim() || general[field.key],
  ])) as ChauffeurRates;
}

export function mergeAccountMasterMalaysiaRates(general: MalaysiaRates, master?: MalaysiaRates): MalaysiaRates {
  return Object.fromEntries(MALAYSIA_DESTINATIONS.map((destination) => [
    destination,
    {
      minHours: master?.[destination].minHours.trim() || general[destination].minHours,
      rate: master?.[destination].rate.trim() || general[destination].rate,
    },
  ])) as MalaysiaRates;
}

export function mergeAccountMasterAdditionalCharges(
  general: readonly AdditionalCharge[],
  master?: readonly AccountMasterAdditionalCharge[],
): AdditionalCharge[] {
  const overrides = new Map((master ?? []).map((charge) => [charge.code, charge]));
  return general.map((charge) => {
    const override = charge.code ? overrides.get(charge.code) : undefined;
    return override?.charge.trim()
      ? { ...charge, charge: override.charge, description: override.description || charge.description }
      : charge;
  });
}

export const ACCOUNT_MASTER_RATE_CODES = Object.values(ADDITIONAL_CHARGE_CODES);

/** A file (signed contract, rate card) attached to one master-rate period. */
export interface AccountMasterRateDocument {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  /** App-relative `/api/files/…` path, built server-side from the stored sub-path. */
  url: string;
  createdAt: string;
}

export const MASTER_RATE_DOCUMENT_MAX_BYTES = 15 * 1024 * 1024;

/** Allowed upload types → stored extension. The server picks the extension, so it
 *  also fixes the served Content-Type. */
export const MASTER_RATE_DOCUMENT_TYPES: Readonly<Record<string, string>> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};

/** `accept` attribute for the file picker. */
export const MASTER_RATE_DOCUMENT_ACCEPT = Object.keys(MASTER_RATE_DOCUMENT_TYPES)
  .concat(Object.values(MASTER_RATE_DOCUMENT_TYPES).map((ext) => `.${ext}`))
  .join(',');
