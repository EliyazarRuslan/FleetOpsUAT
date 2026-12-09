/**
 * Pricing for Edit Charges (Limousine and Chauffeur jobs) and the Chauffeur job
 * costs — pure, fed with the loaded rate queries.
 */
import { amountToCents } from '@/lib/limousineCharges';
import {
  ADDITIONAL_CHARGE_CODES, calculateChauffeurFare,
  type AdditionalCharge, type ChauffeurRates, type FareInput, type FareResult, type MalaysiaRates, type RateSet, type RateValues,
} from '@/lib/limousineRates';
import { mergeAccountMasterAdditionalCharges, mergeAccountMasterChauffeurRates, type AccountMasterRatePeriod } from '@/lib/limousineAccountRates';
import { hasAdditionalItems, isMalaysiaDisposal, priceLimousineFare } from '@/lib/limousinePricing';

/** What the fare calculation needs from the job (vehicle type + trip facts); null
 *  for a booking without a service type. */
export type JobFareFacts = (FareInput & { vehicleType: string; accountId?: string }) | null;

/** A chauffeur job's pricing facts: its start → end and the Entering Malaysia Yes/No. */
export interface ChauffeurFareFacts { input: FareInput; enteringMalaysia: boolean; accountId?: string }

/** The slice of a TanStack query result the pricing reads. */
export interface QueryLike<T> { data?: T; isError: boolean; error: Error | null }

export interface RatesResponse { data: { vehicleType: string; values: RateValues }[] }
export interface MasterRatesResponse { success?: boolean; data: AccountMasterRatePeriod | null }
export interface GeneralRatesResponse { data: { malaysia: MalaysiaRates; chauffeur: ChauffeurRates } }
export interface HolidaysResponse { data: { date: string }[] }
export interface AdditionalResponse { data: AdditionalCharge[] }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The account id when it can carry a Master contract (a UUID), else undefined. */
export function masterAccountIdOf(accountId: string | undefined): string | undefined {
  return accountId && UUID_RE.test(accountId) ? accountId : undefined;
}

/** Which rate tables Edit Charges loads for this job. */
export interface ChargeRateNeeds {
  rateSet: RateSet;
  accountId: string | undefined;
  masterAccountId: string | undefined;
  serviceDate: string | undefined;
  hasMasterRateLookup: boolean;
  /** Malaysia Disposal: base fare from the General rates Malaysia table. */
  malaysia: boolean;
  /** Additional items (child seats, outside city area) — priced from Additional charges. */
  hasItems: boolean;
  needsGeneralRates: boolean;
  needsAdditionalCharges: boolean;
}

export function chargeRateNeeds(fare: JobFareFacts, chauffeur: ChauffeurFareFacts | undefined): ChargeRateNeeds {
  const accountId = fare?.accountId ?? chauffeur?.accountId;
  const masterAccountId = masterAccountIdOf(accountId);
  const serviceDate = fare?.pickupDate ?? chauffeur?.input.pickupDate;
  const malaysia = fare ? isMalaysiaDisposal(fare) : false;
  const hasItems = fare ? hasAdditionalItems(fare) : false;
  return {
    // A Peak Event Period job is priced from the Peak Event rates matrix.
    rateSet: fare?.peakEvent ? 'peak' : 'standard',
    accountId,
    masterAccountId,
    serviceDate,
    hasMasterRateLookup: Boolean(masterAccountId && serviceDate),
    malaysia,
    hasItems,
    needsGeneralRates: malaysia || Boolean(chauffeur) || Boolean(accountId),
    needsAdditionalCharges: hasItems || Boolean(chauffeur?.enteringMalaysia) || Boolean(accountId),
  };
}

/** "S-Class Peak Event rates", "chauffeur rates", … — where the calculation's prices come from. */
export function rateSourceText(fare: JobFareFacts, chauffeur: ChauffeurFareFacts | undefined, malaysia: boolean): string {
  if (chauffeur) return 'chauffeur rates';
  const vehicle = `${fare?.vehicleType ?? ''}${fare?.peakEvent ? ' Peak Event' : ''}`;
  return malaysia ? `${vehicle} and Malaysia Disposal rates` : `${vehicle} rates`;
}

/** The Entering Malaysia charge (cents) among additional charges, or null when not set. */
export function enteringMalaysiaCents(charges: readonly AdditionalCharge[]): number | null {
  const entering = charges.find((c) => c.code === ADDITIONAL_CHARGE_CODES.CHAUFFEUR_ENTERING_MALAYSIA);
  return entering ? amountToCents(entering.charge) : null;
}

const firstError = (queries: readonly QueryLike<unknown>[]): FareResult | null => {
  const failed = queries.find((q) => q.isError);
  return failed?.error ? { ok: false, error: failed.error.message } : null;
};

export interface ChargeQueries {
  masterRates: QueryLike<MasterRatesResponse>;
  rates: QueryLike<RatesResponse>;
  generalRates: QueryLike<GeneralRatesResponse>;
  holidays: QueryLike<HolidaysResponse>;
  additional: QueryLike<AdditionalResponse>;
}

/** A Chauffeur job: hourly bands from Rates → Chauffeur (+ Entering Malaysia). null = loading. */
export function priceChauffeurCharges(chauffeur: ChauffeurFareFacts, q: ChargeQueries, hasMasterRateLookup: boolean): FareResult | null {
  const failed = firstError([q.masterRates, q.generalRates, q.holidays, ...(chauffeur.enteringMalaysia ? [q.additional] : [])]);
  if (failed) return failed;
  if (!q.generalRates.data || !q.holidays.data) return null;
  if ((hasMasterRateLookup && !q.masterRates.data) || (chauffeur.enteringMalaysia && !q.additional.data)) return null;
  const master = q.masterRates.data?.data ?? null;
  const charges = mergeAccountMasterAdditionalCharges(q.additional.data?.data ?? [], master?.additionalCharges);
  const chauffeurRates = mergeAccountMasterChauffeurRates(q.generalRates.data.data.chauffeur, master?.chauffeur);
  return calculateChauffeurFare(chauffeur.input, chauffeurRates, new Set(q.holidays.data.data.map((h) => h.date)), {
    enteringMalaysia: chauffeur.enteringMalaysia, enteringMalaysiaCents: enteringMalaysiaCents(charges),
  });
}

/** A Limousine job: base fare, additional items, discount — see priceLimousineFare. null = loading. */
export function priceLimousineCharges(fare: NonNullable<JobFareFacts>, q: ChargeQueries, needs: ChargeRateNeeds): FareResult | null {
  if (!fare.vehicleType.trim()) return { ok: false, error: 'No vehicle type on this job — set it in Edit Details → Job type.' };
  const failed = firstError([q.masterRates, q.rates, ...(needs.malaysia ? [q.generalRates] : []), ...(needs.hasItems ? [q.additional] : [])]);
  if (failed) return failed;
  if (!q.rates.data || (needs.hasMasterRateLookup && !q.masterRates.data)) return null;
  if ((needs.malaysia && !q.generalRates.data) || (needs.hasItems && !q.additional.data)) return null;
  return priceLimousineFare(fare, {
    rates: q.rates.data.data, master: q.masterRates.data?.data ?? null,
    malaysia: q.generalRates.data?.data.malaysia, additional: q.additional.data?.data,
  });
}

/** The job priced from its rates, or why it can't be (null = loading / nothing to price). */
export function priceJobCharges(fare: JobFareFacts, chauffeur: ChauffeurFareFacts | undefined, q: ChargeQueries, needs: ChargeRateNeeds): FareResult | null {
  if (chauffeur) return priceChauffeurCharges(chauffeur, q, needs.hasMasterRateLookup);
  return fare ? priceLimousineCharges(fare, q, needs) : null;
}
