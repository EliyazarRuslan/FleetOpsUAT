/** Repeat Jobs × Master contracts: a copy whose date falls in a different Master
 *  contract period than the source's (or into / out of one) is re-priced from the
 *  rates covering its own date; the source's custom charge lines carry forward.
 *  Copies in the same period keep the source's charges exactly (the server copies them). */
import type { ChargeLine } from '@/lib/limousineCharges';
import type { AccountMasterRatePeriod } from '@/lib/limousineAccountRates';
import type { AdditionalCharge, MalaysiaRates, RateValues } from '@/lib/limousineRates';
import { repeatEndDate } from '@/lib/limousineRepeat';
import {
  hasAdditionalItems, isMalaysiaDisposal, masterPeriodOn, priceLimousineFare, repricedChargeLines,
  type LimousineFare, type MasterPeriodSpan,
} from '@/lib/limousinePricing';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface RepeatChargePlan {
  /** Re-priced charge lines by copy date (dates not listed copy the source's charges). */
  charges: Record<string, ChargeLine[]>;
  /** Dates that couldn't be re-priced (they copy the source's charges) and why. */
  failed: { date: string; error: string }[];
}

type GetJson = (url: string) => Promise<{ ok: boolean; status: number; body: { success?: boolean; error?: string; data?: unknown } }>;

const defaultGetJson: GetJson = async (url) => {
  const res = await fetch(url);
  if (!res.ok) return { ok: false, status: res.status, body: await res.json().catch(() => ({})) };
  return { ok: true, status: res.status, body: await res.json().catch(() => ({})) };
};

async function load<T>(getJson: GetJson, url: string, what: string): Promise<T> {
  const { ok, body } = await getJson(url);
  if (!ok || body.success === false) throw new Error(body.error || `Unable to load ${what}`);
  return body.data as T;
}

/** The re-priced charges for the copies that change Master contract period. */
export async function planRepeatCharges(input: {
  sourceId: string;
  /** The source's fare facts (its own dates); null = not priceable — copies keep its charges. */
  fare: (LimousineFare & { accountId?: string }) | null;
  sourceStart: string;
  sourceEnd: string;
  dates: readonly string[];
}, getJson: GetJson = defaultGetJson): Promise<RepeatChargePlan> {
  const { fare, sourceStart, sourceEnd, dates } = input;
  const plan: RepeatChargePlan = { charges: {}, failed: [] };
  if (!fare?.accountId || !UUID_RE.test(fare.accountId)) return plan;
  const accountId = fare.accountId;

  // The account's periods — none (or the table not set up yet, 503) = no contract anywhere.
  const list = await getJson(`/api/limousine/accounts/${encodeURIComponent(accountId)}/master-rates`);
  if (list.status === 503) return plan;
  if (!list.ok || list.body.success === false) throw new Error(list.body.error || 'Unable to check Master contracts');
  const periods = (list.body.data ?? []) as MasterPeriodSpan[];
  const sourcePeriod = masterPeriodOn(periods, sourceStart)?.id ?? null;
  const moved = dates.filter((d) => (masterPeriodOn(periods, d)?.id ?? null) !== sourcePeriod);
  if (!moved.length) return plan;

  // Rates for the moved copies: each distinct period's values once (null = general rates only).
  const rateSet = fare.peakEvent ? 'peak' : 'standard';
  const [rates, source, general, additional] = await Promise.all([
    load<{ vehicleType: string; values: RateValues }[]>(getJson, `/api/limousine/rates?set=${rateSet}`, 'rates'),
    load<{ lines: ChargeLine[] }>(getJson, `/api/bookings/${encodeURIComponent(input.sourceId)}/charges`, 'the job’s charges'),
    isMalaysiaDisposal(fare) ? load<{ malaysia: MalaysiaRates }>(getJson, '/api/limousine/general-rates', 'general rates') : null,
    hasAdditionalItems(fare) ? load<AdditionalCharge[]>(getJson, '/api/limousine/additional-charges', 'additional charges') : null,
  ]);
  // One independent read per distinct period (keyed by its first moved date), fetched together.
  const firstDateByPeriod = new Map<string, string>();
  for (const date of moved) {
    const period = masterPeriodOn(periods, date);
    if (period && !firstDateByPeriod.has(period.id)) firstDateByPeriod.set(period.id, date);
  }
  const masterById = new Map<string, AccountMasterRatePeriod | null>(await Promise.all(
    [...firstDateByPeriod].map(async ([periodId, date]) => [periodId, await load<AccountMasterRatePeriod | null>(getJson,
      `/api/limousine/accounts/${encodeURIComponent(accountId)}/master-rates?date=${date}`, 'Master contract rates')] as const),
  ));

  for (const date of moved) {
    const period = masterPeriodOn(periods, date);
    const copyFare: LimousineFare = {
      ...fare, pickupDate: date,
      dropoffDate: fare.dropoffDate ? repeatEndDate(sourceStart, sourceEnd, date) : null,
    };
    const result = priceLimousineFare(copyFare, {
      rates, master: period ? masterById.get(period.id) ?? null : null,
      malaysia: general?.malaysia, additional: additional ?? undefined,
    });
    if (result.ok) plan.charges[date] = repricedChargeLines(result.lines, source.lines);
    else plan.failed.push({ date, error: result.error });
  }
  return plan;
}
