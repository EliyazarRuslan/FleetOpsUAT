'use client';

import { useQueries, useQuery } from '@tanstack/react-query';
import type { AdditionalCharge, ChauffeurRates, FareResult } from '@/lib/limousineRates';
import type { AccountMasterRatePeriod } from '@/lib/limousineAccountRates';
import type { LimousineSubcon } from '@/lib/limousineSubconRates';
import { ADDITIONAL_CHARGES_QUERY_KEY, GENERAL_RATES_QUERY_KEY } from '../_lib/queryKeys';
import { fetchEnvelope } from '../_lib/limoFetch';
import { masterAccountIdOf } from '../_lib/jobChargePricing';
import {
  chauffeurCostBase, chauffeurCustomerCharge, chauffeurSubconCost, pickedSubconCost, subconSheetIds, type ChauffeurCostFacts,
} from '../_lib/chauffeurCostPricing';
import { SUBCONS_QUERY_KEY, subconRatesKey, type SubconQuote, type SubconRatesResponse } from './useNewJobCosts';

export type { ChauffeurCostFacts } from '../_lib/chauffeurCostPricing';

const readJson = <T,>(url: string, fallback: string): Promise<T> => fetchEnvelope(url, fallback) as Promise<T>;

/** A Chauffeur job's price to the customer (General Rates → Chauffeur Hourly Rates,
 *  or the account's Master contract — the same rules as Edit Charges) and, for
 *  Farm-Out, what each subcon charges us from its own Chauffeur Hourly Rates
 *  (Entering Malaysia at the General Rates Additional charge, as Limousine subcons).
 *  subconCost: the picked subcon. subconQuotes: every subcon, when compareSubcons.
 *  null = still loading or nothing to price yet. */
export function useChauffeurCosts(facts: ChauffeurCostFacts | null, subconId: string | null, { compareSubcons = false } = {}): {
  charges: FareResult | null;
  subconCost: FareResult | null;
  subconQuotes: SubconQuote[] | null;
} {
  const hasFacts = facts !== null;
  const accountId = masterAccountIdOf(facts?.accountId);
  const date = facts?.input.pickupDate;
  const master = useQuery<{ data: AccountMasterRatePeriod | null }>({
    queryKey: ['limousine-account-master-rates-effective', accountId, date],
    queryFn: () => readJson(`/api/limousine/accounts/${encodeURIComponent(accountId ?? '')}/master-rates?date=${encodeURIComponent(date ?? '')}`, 'Unable to load Master contract rates'),
    enabled: hasFacts && Boolean(accountId),
  });
  const general = useQuery<{ data: { chauffeur: ChauffeurRates } }>({
    queryKey: GENERAL_RATES_QUERY_KEY,
    queryFn: () => readJson('/api/limousine/general-rates', 'Unable to load general rates'),
    enabled: hasFacts,
  });
  const holidays = useQuery<{ data: { date: string }[] }>({
    queryKey: ['public-holidays'],
    queryFn: () => readJson('/api/public-holidays', 'Unable to load public holidays'),
    enabled: hasFacts,
  });
  const additional = useQuery<{ data: AdditionalCharge[] }>({
    queryKey: ADDITIONAL_CHARGES_QUERY_KEY,
    queryFn: () => readJson('/api/limousine/additional-charges', 'Unable to load additional charges'),
    enabled: Boolean(facts?.enteringMalaysia),
  });
  const subconList = useQuery<{ data: LimousineSubcon[] }>({
    queryKey: SUBCONS_QUERY_KEY,
    queryFn: () => readJson('/api/limousine/subcons', 'Unable to load subcons'),
    enabled: hasFacts && compareSubcons,
  });
  // Every subcon's sheet when comparing, else just the picked one — same keys as Subcon Rates.
  const sheets = useQueries({
    queries: subconSheetIds(hasFacts, compareSubcons, subconList.data?.data, subconId).map((id) => ({
      queryKey: subconRatesKey(id),
      queryFn: () => readJson<SubconRatesResponse>(`/api/limousine/subcons/${encodeURIComponent(id)}`, 'Unable to load Subcon rates'),
    })),
  });

  const base = chauffeurCostBase(facts, holidays, additional);
  const charges = chauffeurCustomerCharge(facts, base, { general, master, hasMaster: Boolean(accountId) });
  const subcons = compareSubcons ? subconList.data?.data : undefined;
  const subconQuotes: SubconQuote[] | null = hasFacts && subcons
    ? subcons.map((s, index) => ({ subcon: s, cost: chauffeurSubconCost(facts, base, sheets[index], s.name) }))
    : null;
  const subconCost = pickedSubconCost({
    hasFacts, subconId, compareSubcons, quotes: subconQuotes,
    single: () => chauffeurSubconCost(facts, base, sheets[0], sheets[0]?.data?.data.name ?? 'the subcon'),
  });
  return { charges, subconCost, subconQuotes };
}
