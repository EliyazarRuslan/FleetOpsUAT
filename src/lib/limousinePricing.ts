/** A limousine job's customer fare from loaded rate data — the one pricing path
 *  shared by Edit Charges (JobChargesPanel) and Repeat Jobs, so they can't drift. */
import {
  applyDiscount, CALCULATED_CHARGE_TYPES, calculateFare, centsToAmount, withAdditionalItems,
  type AdditionalCharge, type FareInput, type FareLine, type FareResult, type MalaysiaRates,
} from './limousineRates';
import {
  mergeAccountMasterAdditionalCharges, mergeAccountMasterMalaysiaRates, mergeAccountMasterVehicleRates,
  type AccountMasterRateRow, type AccountMasterRateValues,
} from './limousineAccountRates';
import type { ChargeLine } from './limousineCharges';
import { noAdditionalItems } from './limousineTrip';

export type LimousineFare = FareInput & { vehicleType: string };

export interface LimousinePricingData {
  /** Rates matrix rows for the job's rate set (Peak Event or standard). */
  rates: readonly AccountMasterRateRow[];
  /** The Master contract period covering the job's date, or null. */
  master: AccountMasterRateValues | null;
  /** General rates' Malaysia table — needed for a Malaysia Disposal. */
  malaysia?: MalaysiaRates;
  /** Additional charges — needed when the job has additional items. */
  additional?: readonly AdditionalCharge[];
}

export const isMalaysiaDisposal = (fare: LimousineFare) => Boolean(fare.malaysiaDestination && fare.serviceType === 'DISPOSAL');
export const hasAdditionalItems = (fare: LimousineFare) => {
  const items = fare.items ?? noAdditionalItems;
  return Boolean(items.boosterSeats || items.babySeats || items.outsideCity);
};

/** Base fare (vehicle row, Master contract over general) → additional items →
 *  discount, which a Master contract's final rates don't take. */
export function priceLimousineFare(fare: LimousineFare, data: LimousinePricingData): FareResult {
  if (!fare.vehicleType.trim()) return { ok: false, error: 'No vehicle type on this job — set it in Edit Details → Job type.' };
  const rateSet = fare.peakEvent ? 'peak' : 'standard';
  const row = mergeAccountMasterVehicleRates(fare.vehicleType, data.rates, data.master?.[rateSet]);
  if (!row) return { ok: false, error: `No row for “${fare.vehicleType}” in the ${fare.peakEvent ? 'Peak Event rates' : 'Rates'} matrix.` };
  let result: FareResult;
  if (isMalaysiaDisposal(fare)) {
    if (!data.malaysia) return { ok: false, error: 'General rates (Malaysia) are not loaded.' };
    result = calculateFare(fare, row.values, { malaysiaRates: mergeAccountMasterMalaysiaRates(data.malaysia, data.master?.malaysia) });
  } else {
    result = calculateFare(fare, row.values);
  }
  const items = fare.items ?? noAdditionalItems;
  if (result.ok && hasAdditionalItems(fare)) {
    if (!data.additional) return { ok: false, error: 'Additional charges are not loaded.' };
    result = withAdditionalItems(result, items, fare.vehicleType, mergeAccountMasterAdditionalCharges(data.additional, data.master?.additionalCharges));
  }
  return data.master ? result : applyDiscount(result, items.discountPercent);
}

/** A Master contract period's dates, as the account's period list returns them. */
export interface MasterPeriodSpan { id: string; effectiveFrom: string; effectiveTo: string | null }

/** The period covering `date` — the same rule as GET …/master-rates?date=
 *  (effective_from <= date <= effective_to or open-ended; latest start wins). */
export function masterPeriodOn(periods: readonly MasterPeriodSpan[], date: string): MasterPeriodSpan | null {
  return periods
    .filter((p) => p.effectiveFrom <= date && (!p.effectiveTo || p.effectiveTo >= date))
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] ?? null;
}

/** Fresh calculated lines, then the source's custom (hand-added) lines carried forward. */
export function repricedChargeLines(calculated: readonly FareLine[], source: readonly ChargeLine[]): ChargeLine[] {
  return [
    // A Discount line is calculated as negative cents but stored as a positive amount.
    ...calculated.map((l) => ({ chargeType: l.chargeType, description: l.description, amount: centsToAmount(Math.abs(l.cents)) })),
    ...source.filter((l) => !CALCULATED_CHARGE_TYPES.includes(l.chargeType)),
  ];
}
