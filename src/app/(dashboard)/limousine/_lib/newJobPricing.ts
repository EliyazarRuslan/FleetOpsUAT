import {
  applyDiscount, calculateFare, waiveBaseFare, withAdditionalItems,
  type AdditionalCharge, type FareResult, type MalaysiaRates, type RateSet, type RateValues,
} from '@/lib/limousineRates';
import { noAdditionalItems, type AdditionalItems } from '@/lib/limousineTrip';
import {
  mergeAccountMasterAdditionalCharges, mergeAccountMasterMalaysiaRates, mergeAccountMasterVehicleRates, type AccountMasterRatePeriod,
} from '@/lib/limousineAccountRates';
import { calculateSubconCost } from '@/lib/limousineSubconCost';
import type { LimousineSubcon, SubconRateValues } from '@/lib/limousineSubconRates';
import type { NewJobFare } from './newJob';

/** The parts of a query result the pricing reads. */
export interface QueryResult<T> {
  data?: T;
  isError: boolean;
  error: Error | null;
}

const failed = (query: QueryResult<unknown>): FareResult => ({ ok: false, error: query.error?.message ?? '' });

export interface NewJobChargesInput {
  fare: NewJobFare | null;
  /** The account's id when it is a saved account (a Master contract may apply). */
  accountId: string | undefined;
  rateSet: RateSet;
  /** A Disposal into Malaysia — priced from the Malaysia rates. */
  malaysia: boolean;
  items: AdditionalItems;
  hasItems: boolean;
  claimCredit: boolean;
  creditsLeft: number;
  master: QueryResult<{ data: AccountMasterRatePeriod | null }>;
  rates: QueryResult<{ data: { vehicleType: string; values: RateValues }[] }>;
  general: QueryResult<{ data: { malaysia: MalaysiaRates } }>;
  additional: QueryResult<{ data: AdditionalCharge[] }>;
}

/** The first query that failed, as a priced error. */
function firstFailure(queries: QueryResult<unknown>[]): FareResult | null {
  const failure = queries.find((query) => query.isError);
  return failure ? failed(failure) : null;
}

/**
 * The New Job's price to the customer: the Master contract's rates when one is
 * valid, else the General Rates (no discount on a contract). null = still loading
 * or nothing to price. With claimCredit, a Transfer's base fare is waived.
 */
export function newJobCharges(input: NewJobChargesInput): FareResult | null {
  const { fare, accountId, rateSet, malaysia, items, hasItems, master, rates, general, additional } = input;
  if (!fare) return null;
  if (!fare.vehicleType.trim()) return { ok: false, error: 'Set a Vehicle Type to price the job.' };
  const failure = firstFailure([master, rates, general, additional]);
  if (failure) return failure;
  if (!rates.data || (accountId && !master.data)) return null;
  const malaysiaRates = general.data?.data.malaysia;
  const additionalCharges = additional.data?.data;
  if ((malaysia && !malaysiaRates) || (hasItems && !additionalCharges)) return null;
  const contract = master.data?.data ?? null;
  const row = mergeAccountMasterVehicleRates(fare.vehicleType, rates.data.data, contract?.[rateSet]);
  if (!row) return { ok: false, error: `No row for “${fare.vehicleType}” in the ${fare.peakEvent ? 'Peak Event rates' : 'Rates'} matrix.` };
  const base = malaysia && malaysiaRates
    ? calculateFare(fare, row.values, { malaysiaRates: mergeAccountMasterMalaysiaRates(malaysiaRates, contract?.malaysia) })
    : calculateFare(fare, row.values);
  const priced = hasItems && additionalCharges
    ? withAdditionalItems(base, items, fare.vehicleType, mergeAccountMasterAdditionalCharges(additionalCharges, contract?.additionalCharges))
    : base;
  // A Master contract's rates are final — no discount on top.
  if (!contract) return applyDiscount(priced, items.discountPercent);
  return input.claimCredit && input.creditsLeft > 0 && fare.serviceType === 'TRANSFER' ? waiveBaseFare(priced) : priced;
}

export interface SubconRatesSheet { data: LimousineSubcon & { rates: SubconRateValues } }

/** What one subcon charges us for the job; null = still loading. */
export function subconCostOf(
  fare: NewJobFare,
  subcon: LimousineSubcon,
  sheet: QueryResult<SubconRatesSheet> | undefined,
  additional: QueryResult<{ data: AdditionalCharge[] }>,
): FareResult | null {
  if (sheet?.isError) return failed(sheet);
  if (additional.isError) return failed(additional);
  if (!sheet?.data || !additional.data) return null;
  return calculateSubconCost(fare, { name: subcon.name, rates: sheet.data.data.rates }, additional.data.data);
}

/** The picked subcon's cost (its own name from the sheet); null = none picked or loading. */
export function pickedSubconCost(
  fare: NewJobFare | null,
  subconId: string | null,
  sheet: QueryResult<SubconRatesSheet>,
  additional: QueryResult<{ data: AdditionalCharge[] }>,
): FareResult | null {
  if (!fare || !subconId) return null;
  if (sheet.isError) return failed(sheet);
  if (additional.isError) return failed(additional);
  if (!sheet.data || !additional.data) return null;
  return calculateSubconCost(fare, { name: sheet.data.data.name, rates: sheet.data.data.rates }, additional.data.data);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A saved account's id (a typed or missing one is not looked up). */
export const savedAccountId = (id: string | null | undefined): string | undefined => (id && UUID_RE.test(id) ? id : undefined);

/** What the New Job price depends on, and which rate sheets it needs. */
export interface CostInputs {
  rateSet: RateSet;
  accountId: string | undefined;
  pickupDate: string | undefined;
  malaysia: boolean;
  items: AdditionalItems;
  hasItems: boolean;
  /** Price every subcon to compare them (Farm-Out with a Vehicle Type). */
  comparing: boolean;
  /** The Additional charges sheet is needed (items, a picked subcon, or the comparison). */
  needsAdditional: boolean;
}

export function costInputsOf(fare: NewJobFare | null, subconId: string | null, compareSubcons: boolean): CostInputs {
  const items = fare?.items ?? noAdditionalItems;
  const hasItems = Boolean(items.boosterSeats || items.babySeats || items.outsideCity);
  return {
    rateSet: fare?.peakEvent ? 'peak' : 'standard',
    accountId: savedAccountId(fare?.accountId),
    pickupDate: fare?.pickupDate,
    malaysia: Boolean(fare?.malaysiaDestination && fare.serviceType === 'DISPOSAL'),
    items,
    hasItems,
    comparing: Boolean(fare && compareSubcons && fare.vehicleType.trim()),
    needsAdditional: Boolean(fare) && (hasItems || Boolean(subconId) || compareSubcons),
  };
}

/** Every subcon priced for the comparison; null = not comparing or the list is loading. */
export function subconQuotesOf(
  fare: NewJobFare | null,
  comparing: boolean,
  subcons: LimousineSubcon[] | undefined,
  sheets: readonly (QueryResult<SubconRatesSheet> | undefined)[],
  additional: QueryResult<{ data: AdditionalCharge[] }>,
): { subcon: LimousineSubcon; cost: FareResult | null }[] | null {
  if (!comparing || !fare || !subcons) return null;
  return subcons.map((subcon, index) => ({ subcon, cost: subconCostOf(fare, subcon, sheets[index], additional) }));
}
