'use client';

import { useQueries, useQuery } from '@tanstack/react-query';
import { amountToCents } from '@/lib/limousineCharges';
import {
  ADDITIONAL_CHARGE_CODES, calculateChauffeurFare, type AdditionalCharge, type ChauffeurRates, type FareInput, type FareResult,
} from '@/lib/limousineRates';
import { mergeAccountMasterAdditionalCharges, mergeAccountMasterChauffeurRates, type AccountMasterRatePeriod } from '@/lib/limousineAccountRates';
import type { LimousineSubcon } from '@/lib/limousineSubconRates';
import { ADDITIONAL_CHARGES_QUERY_KEY } from './AdditionalChargesTable';
import { GENERAL_RATES_QUERY_KEY } from './GeneralRatesPanel';
import { SUBCONS_QUERY_KEY, subconRatesKey, type SubconQuote, type SubconRatesResponse } from './useNewJobCosts';

async function readJson<T>(url: string, fallback: string): Promise<T> {
  const response = await fetch(url);
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) throw new Error(result.error || fallback);
  return result as T;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A Chauffeur job's pricing facts: start → end, the account and Entering Malaysia. */
export interface ChauffeurCostFacts { input: FareInput; accountId: string; enteringMalaysia: boolean }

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
  const accountId = facts?.accountId && UUID_RE.test(facts.accountId) ? facts.accountId : undefined;
  const date = facts?.input.pickupDate;
  const master = useQuery<{ data: AccountMasterRatePeriod | null }>({
    queryKey: ['limousine-account-master-rates-effective', accountId, date],
    queryFn: () => readJson(`/api/limousine/accounts/${encodeURIComponent(accountId!)}/master-rates?date=${encodeURIComponent(date!)}`, 'Unable to load Master contract rates'),
    enabled: Boolean(facts && accountId),
  });
  const general = useQuery<{ data: { chauffeur: ChauffeurRates } }>({
    queryKey: GENERAL_RATES_QUERY_KEY,
    queryFn: () => readJson('/api/limousine/general-rates', 'Unable to load general rates'),
    enabled: Boolean(facts),
  });
  const holidays = useQuery<{ data: { date: string }[] }>({
    queryKey: ['public-holidays'],
    queryFn: () => readJson('/api/public-holidays', 'Unable to load public holidays'),
    enabled: Boolean(facts),
  });
  const additional = useQuery<{ data: AdditionalCharge[] }>({
    queryKey: ADDITIONAL_CHARGES_QUERY_KEY,
    queryFn: () => readJson('/api/limousine/additional-charges', 'Unable to load additional charges'),
    enabled: Boolean(facts?.enteringMalaysia),
  });
  const subconList = useQuery<{ data: LimousineSubcon[] }>({
    queryKey: SUBCONS_QUERY_KEY,
    queryFn: () => readJson('/api/limousine/subcons', 'Unable to load subcons'),
    enabled: Boolean(facts && compareSubcons),
  });
  // Every subcon's sheet when comparing, else just the picked one — same keys as Subcon Rates.
  const ids = facts ? (compareSubcons ? (subconList.data?.data ?? []).map((s) => s.id) : subconId ? [subconId] : []) : [];
  const sheets = useQueries({
    queries: ids.map((id) => ({
      queryKey: subconRatesKey(id),
      queryFn: () => readJson<SubconRatesResponse>(`/api/limousine/subcons/${encodeURIComponent(id)}`, 'Unable to load Subcon rates'),
    })),
  });

  const enteringOf = (charges: readonly AdditionalCharge[]) => {
    const entering = charges.find((c) => c.code === ADDITIONAL_CHARGE_CODES.CHAUFFEUR_ENTERING_MALAYSIA);
    return entering ? amountToCents(entering.charge) : null;
  };
  // Shared inputs, or why they are missing: null = loading.
  const base = ((): { holidays: Set<string>; additional: AdditionalCharge[] } | FareResult | null => {
    if (!facts) return null;
    for (const q of [holidays, ...(facts.enteringMalaysia ? [additional] : [])]) if (q.isError) return { ok: false, error: q.error!.message };
    if (!holidays.data || (facts.enteringMalaysia && !additional.data)) return null;
    return { holidays: new Set(holidays.data.data.map((h) => h.date)), additional: additional.data?.data ?? [] };
  })();
  const ready = base && !('ok' in base) ? base : null;

  const charges: FareResult | null = (() => {
    if (!facts || !base) return null;
    if ('ok' in base) return base;
    if (general.isError) return { ok: false, error: general.error.message };
    if (master.isError) return { ok: false, error: master.error.message };
    if (!general.data || (accountId && !master.data)) return null;
    const contract = master.data?.data ?? null;
    return calculateChauffeurFare(facts.input, mergeAccountMasterChauffeurRates(general.data.data.chauffeur, contract?.chauffeur), base.holidays, {
      enteringMalaysia: facts.enteringMalaysia,
      enteringMalaysiaCents: enteringOf(mergeAccountMasterAdditionalCharges(base.additional, contract?.additionalCharges)),
    });
  })();

  const costOf = (index: number, name: string): FareResult | null => {
    if (!base) return null;
    if ('ok' in base) return base;
    const sheet = sheets[index];
    if (sheet?.isError) return { ok: false, error: sheet.error.message };
    if (!sheet?.data || !ready) return null;
    return calculateChauffeurFare(facts!.input, sheet.data.data.rates.chauffeur, ready.holidays, {
      enteringMalaysia: facts!.enteringMalaysia, enteringMalaysiaCents: enteringOf(ready.additional), ratesLabel: `${name}'s Subcon Rates`,
    });
  };

  const subconQuotes: SubconQuote[] | null = facts && compareSubcons && subconList.data
    ? subconList.data.data.map((s, index) => ({ subcon: s, cost: costOf(index, s.name) }))
    : null;
  const subconCost: FareResult | null = !facts || !subconId ? null
    : compareSubcons
      ? subconQuotes?.find((q) => q.subcon.id === subconId)?.cost ?? null
      : costOf(0, sheets[0]?.data?.data.name ?? 'the subcon');

  return { charges, subconCost, subconQuotes };
}
