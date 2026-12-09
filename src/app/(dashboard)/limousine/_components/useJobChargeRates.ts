'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchEnvelope } from '../_lib/limoFetch';
import { ADDITIONAL_CHARGES_QUERY_KEY, GENERAL_RATES_QUERY_KEY } from '../_lib/queryKeys';
import type {
  AdditionalResponse, ChargeQueries, ChargeRateNeeds, GeneralRatesResponse, HolidaysResponse, MasterRatesResponse, RatesResponse,
} from '../_lib/jobChargePricing';

const load = <T,>(url: string, fallback: string) => (): Promise<T> => fetchEnvelope(url, fallback) as Promise<T>;

/** The rate tables Edit Charges prices a job from — each loaded only when the job needs it. */
export function useJobChargeRates(needs: ChargeRateNeeds, { limousine, chauffeur }: { limousine: boolean; chauffeur: boolean }) {
  const { masterAccountId, serviceDate, rateSet } = needs;
  const masterRates = useQuery<MasterRatesResponse>({
    queryKey: ['limousine-account-master-rates-effective', masterAccountId, serviceDate],
    queryFn: load(`/api/limousine/accounts/${encodeURIComponent(masterAccountId ?? '')}/master-rates?date=${encodeURIComponent(serviceDate ?? '')}`, 'Unable to load Master contract rates'),
    enabled: needs.hasMasterRateLookup,
  });
  const rates = useQuery<RatesResponse>({
    queryKey: ['limousine-rates', rateSet],
    queryFn: load(`/api/limousine/rates?set=${rateSet}`, 'Unable to load rates'),
    enabled: limousine,
  });
  const generalRates = useQuery<GeneralRatesResponse>({
    queryKey: GENERAL_RATES_QUERY_KEY,
    queryFn: load('/api/limousine/general-rates', 'Unable to load general rates'),
    enabled: needs.needsGeneralRates,
  });
  // Chauffeur jobs: weekends + public holidays (Admin → Public Holidays) are their own band all day.
  const holidays = useQuery<HolidaysResponse>({
    queryKey: ['public-holidays'],
    queryFn: load('/api/public-holidays', 'Unable to load public holidays'),
    enabled: chauffeur,
  });
  const additional = useQuery<AdditionalResponse>({
    queryKey: ADDITIONAL_CHARGES_QUERY_KEY,
    queryFn: load('/api/limousine/additional-charges', 'Unable to load additional charges'),
    enabled: needs.needsAdditionalCharges,
  });
  const queries: ChargeQueries = { masterRates, rates, generalRates, holidays, additional };
  return queries;
}
