/** A Chauffeur job's customer price and subcon costs, from the loaded rate queries. Pure. */
import { calculateChauffeurFare, type AdditionalCharge, type ChauffeurRates, type FareInput, type FareResult } from '@/lib/limousineRates';
import { mergeAccountMasterAdditionalCharges, mergeAccountMasterChauffeurRates, type AccountMasterRatePeriod } from '@/lib/limousineAccountRates';
import type { LimousineSubcon } from '@/lib/limousineSubconRates';
import type { SubconQuote, SubconRatesResponse } from '../_components/useNewJobCosts';
import { enteringMalaysiaCents, type QueryLike } from './jobChargePricing';

/** A Chauffeur job's pricing facts: start → end, the account and Entering Malaysia. */
export interface ChauffeurCostFacts { input: FareInput; accountId: string; enteringMalaysia: boolean }

/** Inputs every price shares. */
export interface ChauffeurCostBase { holidays: Set<string>; additional: AdditionalCharge[] }

/** The shared inputs, or why they are missing (a failed FareResult); null = loading. */
export function chauffeurCostBase(facts: ChauffeurCostFacts | null, holidays: QueryLike<{ data: { date: string }[] }>,
  additional: QueryLike<{ data: AdditionalCharge[] }>): ChauffeurCostBase | FareResult | null {
  if (!facts) return null;
  const failed = [holidays, ...(facts.enteringMalaysia ? [additional] : [])].find((q) => q.isError);
  if (failed) return { ok: false, error: failed.error?.message ?? '' };
  if (!holidays.data || (facts.enteringMalaysia && !additional.data)) return null;
  return { holidays: new Set(holidays.data.data.map((h) => h.date)), additional: additional.data?.data ?? [] };
}

const isFailure = (base: ChauffeurCostBase | FareResult): base is FareResult => 'ok' in base;

/** The customer charge: General Rates → Chauffeur Hourly Rates, or the account's Master contract. */
export function chauffeurCustomerCharge(facts: ChauffeurCostFacts | null, base: ChauffeurCostBase | FareResult | null, q: {
  general: QueryLike<{ data: { chauffeur: ChauffeurRates } }>;
  master: QueryLike<{ data: AccountMasterRatePeriod | null }>;
  hasMaster: boolean;
}): FareResult | null {
  if (!facts || !base) return null;
  if (isFailure(base)) return base;
  if (q.general.isError) return { ok: false, error: q.general.error?.message ?? '' };
  if (q.master.isError) return { ok: false, error: q.master.error?.message ?? '' };
  if (!q.general.data || (q.hasMaster && !q.master.data)) return null;
  const contract = q.master.data?.data ?? null;
  return calculateChauffeurFare(facts.input, mergeAccountMasterChauffeurRates(q.general.data.data.chauffeur, contract?.chauffeur), base.holidays, {
    enteringMalaysia: facts.enteringMalaysia,
    enteringMalaysiaCents: enteringMalaysiaCents(mergeAccountMasterAdditionalCharges(base.additional, contract?.additionalCharges)),
  });
}

/** One subcon's cost from its own Chauffeur Hourly Rates (Entering Malaysia at the General Rates charge). */
export function chauffeurSubconCost(facts: ChauffeurCostFacts | null, base: ChauffeurCostBase | FareResult | null,
  sheet: QueryLike<SubconRatesResponse> | undefined, name: string): FareResult | null {
  if (!facts || !base) return null;
  if (isFailure(base)) return base;
  if (sheet?.isError) return { ok: false, error: sheet.error?.message ?? '' };
  if (!sheet?.data) return null;
  return calculateChauffeurFare(facts.input, sheet.data.data.rates.chauffeur, base.holidays, {
    enteringMalaysia: facts.enteringMalaysia, enteringMalaysiaCents: enteringMalaysiaCents(base.additional), ratesLabel: `${name}'s Subcon Rates`,
  });
}

/** Every subcon's sheet when comparing, else just the picked one. */
export function subconSheetIds(hasFacts: boolean, compareSubcons: boolean, subcons: readonly LimousineSubcon[] | undefined, subconId: string | null): string[] {
  if (!hasFacts) return [];
  if (compareSubcons) return (subcons ?? []).map((s) => s.id);
  return subconId ? [subconId] : [];
}

/** The picked subcon's cost: from the comparison when comparing, else its own sheet. */
export function pickedSubconCost(opts: {
  hasFacts: boolean; subconId: string | null; compareSubcons: boolean; quotes: SubconQuote[] | null; single: () => FareResult | null;
}): FareResult | null {
  if (!opts.hasFacts || !opts.subconId) return null;
  if (!opts.compareSubcons) return opts.single();
  return opts.quotes?.find((q) => q.subcon.id === opts.subconId)?.cost ?? null;
}
