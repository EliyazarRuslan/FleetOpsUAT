'use client';

import { useQueries, useQuery } from '@tanstack/react-query';
import type { AdditionalCharge, FareResult, MalaysiaRates, RateValues } from '@/lib/limousineRates';
import { creditsRemaining, type AccountMasterRatePeriod } from '@/lib/limousineAccountRates';
import type { LimousineSubcon, SubconRateValues } from '@/lib/limousineSubconRates';
import type { NewJobFare } from '../_lib/newJob';
import { costInputsOf, newJobCharges, pickedSubconCost, savedAccountId, subconQuotesOf, type CostInputs } from '../_lib/newJobPricing';
import { ADDITIONAL_CHARGES_QUERY_KEY, GENERAL_RATES_QUERY_KEY } from '../_lib/queryKeys';
import { fetchEnvelope } from '../_lib/limoFetch';

const readJson = <T,>(url: string, fallback: string): Promise<T> => fetchEnvelope(url, fallback) as Promise<T>;

export const subconRatesKey = (id: string) => ['limousine-subcon-rates', id] as const;
/** The subcon list (re-exported by SubconRatesTab). */
export const SUBCONS_QUERY_KEY = ['limousine-subcons'] as const;
export interface SubconRatesResponse { success: boolean; data: LimousineSubcon & { rates: SubconRateValues } }

/** One subcon's price for the job (null cost = still loading). */
export interface SubconQuote { subcon: LimousineSubcon; cost: FareResult | null }

/** The Master contract valid for an account on a date — one cache entry shared by the
 *  New Job pricing and the credit check (same key). */
const masterEffectiveKey = (accountId: string | undefined, date: string | undefined) => ['limousine-account-master-rates-effective', accountId, date] as const;
const fetchMasterEffective = (accountId: string, date: string) =>
  readJson<{ data: AccountMasterRatePeriod | null }>(`/api/limousine/accounts/${encodeURIComponent(accountId)}/master-rates?date=${encodeURIComponent(date)}`, 'Unable to load Master contract rates');

export type CreditAvailability =
  | { state: 'no-date' }
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'no-contract' }
  | { state: 'ready'; creditsLeft: number };

/** Limousine credits for a New Transfer job, from the account and PU date alone —
 *  so the claim switch shows before the rest of the job is filled in. */
export function useMasterCreditAvailability(accountId: string | null | undefined, pickupDate: string, enabled: boolean): CreditAvailability {
  const id = savedAccountId(accountId);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(pickupDate) ? pickupDate : undefined;
  const master = useQuery({
    queryKey: masterEffectiveKey(id, date),
    queryFn: () => fetchMasterEffective(id ?? '', date ?? ''),
    enabled: Boolean(enabled && id && date),
  });
  if (!date) return { state: 'no-date' };
  if (master.isError) return { state: 'error', message: master.error.message };
  if (!master.data) return { state: 'loading' };
  return master.data.data ? { state: 'ready', creditsLeft: creditsRemaining(master.data.data) } : { state: 'no-contract' };
}

/** The customer's rate sheets: Master contract, Rates matrix, Malaysia rates, Additional charges. */
function useCustomerRateSheets(inputs: CostInputs, pricing: boolean) {
  const { accountId, pickupDate, rateSet } = inputs;
  const master = useQuery<{ data: AccountMasterRatePeriod | null }>({
    queryKey: masterEffectiveKey(accountId, pickupDate),
    queryFn: () => fetchMasterEffective(accountId ?? '', pickupDate ?? ''),
    enabled: Boolean(pricing && accountId),
  });
  const rates = useQuery<{ data: { vehicleType: string; values: RateValues }[] }>({
    queryKey: ['limousine-rates', rateSet],
    queryFn: () => readJson(`/api/limousine/rates?set=${rateSet}`, 'Unable to load rates'),
    enabled: pricing,
  });
  const general = useQuery<{ data: { malaysia: MalaysiaRates } }>({
    queryKey: GENERAL_RATES_QUERY_KEY,
    queryFn: () => readJson('/api/limousine/general-rates', 'Unable to load general rates'),
    enabled: inputs.malaysia,
  });
  const additional = useQuery<{ data: AdditionalCharge[] }>({
    queryKey: ADDITIONAL_CHARGES_QUERY_KEY,
    queryFn: () => readJson('/api/limousine/additional-charges', 'Unable to load additional charges'),
    enabled: inputs.needsAdditional,
  });
  return { master, rates, general, additional };
}

const fetchSubconSheet = (id: string) =>
  readJson<SubconRatesResponse>(`/api/limousine/subcons/${encodeURIComponent(id)}`, 'Unable to load Subcon rates');

/** The picked subcon's rate sheet, and (comparing) every subcon's. */
function useSubconRateSheets(subconId: string | null, pricing: boolean, comparing: boolean) {
  const subcon = useQuery<SubconRatesResponse>({
    queryKey: subconRatesKey(subconId ?? ''),
    queryFn: () => fetchSubconSheet(subconId ?? ''),
    enabled: Boolean(pricing && subconId),
  });
  const subconList = useQuery<{ data: LimousineSubcon[] }>({
    queryKey: SUBCONS_QUERY_KEY,
    queryFn: () => readJson('/api/limousine/subcons', 'Unable to load subcons'),
    enabled: comparing,
  });
  // Same keys as the single-subcon query, so the picked subcon's sheet is shared.
  const allRates = useQueries({
    queries: (comparing ? subconList.data?.data ?? [] : []).map((s) => ({
      queryKey: subconRatesKey(s.id),
      queryFn: () => fetchSubconSheet(s.id),
    })),
  });
  return { subcon, subconList, allRates };
}

/** The New Job's price to the customer (Master contract, else General Rates —
 *  the same rules as Edit Charges) and, for a Farm-Out job, what the picked
 *  subcon charges us. With compareSubcons, every subcon is priced too (subconQuotes)
 *  so they can be compared and one picked. null = still loading or nothing to price yet.
 *  With claimCredit, a Transfer's base fare is waived (a Limousine credit pays it). */
export function useNewJobCosts(fare: NewJobFare | null, subconId: string | null, { compareSubcons = false, claimCredit = false } = {}): {
  charges: FareResult | null;
  subconCost: FareResult | null;
  subconQuotes: SubconQuote[] | null;
  masterContractApplies: boolean;
  /** Limousine credits left on the Master contract covering the pickup date (0 = none). */
  creditsLeft: number;
} {
  const inputs = costInputsOf(fare, subconId, compareSubcons);
  const { accountId } = inputs;
  const { master, rates, general, additional } = useCustomerRateSheets(inputs, Boolean(fare));
  const { subcon, subconList, allRates } = useSubconRateSheets(subconId, Boolean(fare), inputs.comparing);

  const creditsLeft = accountId ? creditsRemaining(master.data?.data) : 0;
  const charges = newJobCharges({ ...inputs, fare, claimCredit, creditsLeft, master, rates, general, additional });
  /** A Master contract is valid for this account on the pickup date (its rates price the job). */
  const masterContractApplies = Boolean(accountId && master.data?.data);
  const subconCost = pickedSubconCost(fare, subconId, subcon, additional);
  const subconQuotes = subconQuotesOf(fare, inputs.comparing, subconList.data?.data, allRates, additional);

  return { charges, subconCost, subconQuotes, masterContractApplies, creditsLeft };
}
