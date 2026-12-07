'use client';

import { useQueries, useQuery } from '@tanstack/react-query';
import {
  applyDiscount, calculateFare, waiveBaseFare, withAdditionalItems, type AdditionalCharge, type FareResult, type MalaysiaRates, type RateSet, type RateValues,
} from '@/lib/limousineRates';
import {
  creditsRemaining, mergeAccountMasterAdditionalCharges, mergeAccountMasterMalaysiaRates, mergeAccountMasterVehicleRates, type AccountMasterRatePeriod,
} from '@/lib/limousineAccountRates';
import { calculateSubconCost } from '@/lib/limousineSubconCost';
import type { LimousineSubcon, SubconRateValues } from '@/lib/limousineSubconRates';
import { noAdditionalItems } from '@/lib/limousineTrip';
import type { NewJobFare } from '../_lib/newJob';
import { ADDITIONAL_CHARGES_QUERY_KEY } from './AdditionalChargesTable';
import { GENERAL_RATES_QUERY_KEY } from './GeneralRatesPanel';

async function readJson<T>(url: string, fallback: string): Promise<T> {
  const response = await fetch(url);
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) throw new Error(result.error || fallback);
  return result as T;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const id = accountId && UUID_RE.test(accountId) ? accountId : undefined;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(pickupDate) ? pickupDate : undefined;
  const master = useQuery({
    queryKey: masterEffectiveKey(id, date),
    queryFn: () => fetchMasterEffective(id!, date!),
    enabled: Boolean(enabled && id && date),
  });
  if (!date) return { state: 'no-date' };
  if (master.isError) return { state: 'error', message: master.error.message };
  if (!master.data) return { state: 'loading' };
  return master.data.data ? { state: 'ready', creditsLeft: creditsRemaining(master.data.data) } : { state: 'no-contract' };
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
  const rateSet: RateSet = fare?.peakEvent ? 'peak' : 'standard';
  const accountId = fare?.accountId && UUID_RE.test(fare.accountId) ? fare.accountId : undefined;
  const malaysia = Boolean(fare?.malaysiaDestination && fare.serviceType === 'DISPOSAL');
  const items = fare?.items ?? noAdditionalItems;
  const hasItems = Boolean(items.boosterSeats || items.babySeats || items.outsideCity);

  const master = useQuery<{ data: AccountMasterRatePeriod | null }>({
    queryKey: masterEffectiveKey(accountId, fare?.pickupDate),
    queryFn: () => fetchMasterEffective(accountId!, fare!.pickupDate),
    enabled: Boolean(fare && accountId),
  });
  const rates = useQuery<{ data: { vehicleType: string; values: RateValues }[] }>({
    queryKey: ['limousine-rates', rateSet],
    queryFn: () => readJson(`/api/limousine/rates?set=${rateSet}`, 'Unable to load rates'),
    enabled: Boolean(fare),
  });
  const general = useQuery<{ data: { malaysia: MalaysiaRates } }>({
    queryKey: GENERAL_RATES_QUERY_KEY,
    queryFn: () => readJson('/api/limousine/general-rates', 'Unable to load general rates'),
    enabled: malaysia,
  });
  const additional = useQuery<{ data: AdditionalCharge[] }>({
    queryKey: ADDITIONAL_CHARGES_QUERY_KEY,
    queryFn: () => readJson('/api/limousine/additional-charges', 'Unable to load additional charges'),
    enabled: Boolean(fare) && (hasItems || Boolean(subconId) || compareSubcons),
  });
  const subcon = useQuery<SubconRatesResponse>({
    queryKey: subconRatesKey(subconId ?? ''),
    queryFn: () => readJson(`/api/limousine/subcons/${encodeURIComponent(subconId!)}`, 'Unable to load Subcon rates'),
    enabled: Boolean(fare && subconId),
  });
  const comparing = Boolean(fare && compareSubcons && fare.vehicleType.trim());
  const subconList = useQuery<{ data: LimousineSubcon[] }>({
    queryKey: SUBCONS_QUERY_KEY,
    queryFn: () => readJson('/api/limousine/subcons', 'Unable to load subcons'),
    enabled: comparing,
  });
  // Same keys as the single-subcon query, so the picked subcon's sheet is shared.
  const allRates = useQueries({
    queries: (comparing ? subconList.data?.data ?? [] : []).map((s) => ({
      queryKey: subconRatesKey(s.id),
      queryFn: () => readJson<SubconRatesResponse>(`/api/limousine/subcons/${encodeURIComponent(s.id)}`, 'Unable to load Subcon rates'),
    })),
  });

  const creditsLeft = accountId ? creditsRemaining(master.data?.data) : 0;
  const charges: FareResult | null = (() => {
    if (!fare) return null;
    if (!fare.vehicleType.trim()) return { ok: false, error: 'Set a Vehicle Type to price the job.' };
    for (const q of [master, rates, general, additional]) if (q.isError) return { ok: false, error: q.error.message };
    if (!rates.data || (accountId && !master.data) || (malaysia && !general.data) || (hasItems && !additional.data)) return null;
    const contract = master.data?.data ?? null;
    const row = mergeAccountMasterVehicleRates(fare.vehicleType, rates.data.data, contract?.[rateSet]);
    if (!row) return { ok: false, error: `No row for “${fare.vehicleType}” in the ${fare.peakEvent ? 'Peak Event rates' : 'Rates'} matrix.` };
    const base = malaysia
      ? calculateFare(fare, row.values, { malaysiaRates: mergeAccountMasterMalaysiaRates(general.data!.data.malaysia, contract?.malaysia) })
      : calculateFare(fare, row.values);
    const priced = hasItems
      ? withAdditionalItems(base, items, fare.vehicleType, mergeAccountMasterAdditionalCharges(additional.data!.data, contract?.additionalCharges))
      : base;
    // A Master contract's rates are final — no discount on top.
    if (!contract) return applyDiscount(priced, items.discountPercent);
    return claimCredit && creditsLeft > 0 && fare.serviceType === 'TRANSFER' ? waiveBaseFare(priced) : priced;
  })();
  /** A Master contract is valid for this account on the pickup date (its rates price the job). */
  const masterContractApplies = Boolean(accountId && master.data?.data);

  const subconCost: FareResult | null = (() => {
    if (!fare || !subconId) return null;
    if (subcon.isError) return { ok: false, error: subcon.error.message };
    if (additional.isError) return { ok: false, error: additional.error.message };
    if (!subcon.data || !additional.data) return null;
    return calculateSubconCost(fare, { name: subcon.data.data.name, rates: subcon.data.data.rates }, additional.data.data);
  })();

  const subconQuotes: SubconQuote[] | null = (() => {
    if (!comparing || !fare || !subconList.data) return null;
    return subconList.data.data.map((s, index): SubconQuote => {
      const sheet = allRates[index];
      if (sheet?.isError) return { subcon: s, cost: { ok: false, error: sheet.error.message } };
      if (additional.isError) return { subcon: s, cost: { ok: false, error: additional.error.message } };
      if (!sheet?.data || !additional.data) return { subcon: s, cost: null };
      return { subcon: s, cost: calculateSubconCost(fare, { name: s.name, rates: sheet.data.data.rates }, additional.data.data) };
    });
  })();

  return { charges, subconCost, subconQuotes, masterContractApplies, creditsLeft };
}
