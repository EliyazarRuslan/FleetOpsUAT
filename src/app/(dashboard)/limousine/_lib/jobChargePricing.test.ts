import { describe, expect, it } from 'vitest';
import { noAdditionalItems } from '@/lib/limousineTrip';
import { emptyRateValues } from '@/lib/limousineRates';
import {
  chargeRateNeeds, masterAccountIdOf, priceJobCharges, rateSourceText, type ChargeQueries, type JobFareFacts,
} from './jobChargePricing';

const ACCOUNT = '11111111-2222-4333-8444-555555555555';
const fare: NonNullable<JobFareFacts> = {
  serviceType: 'TRANSFER', accountId: ACCOUNT, vehicleType: 'S-Class', pickupDate: '2026-12-02', pickupTime: '09:00',
  dropoffDate: null, dropoffTime: null, items: noAdditionalItems, peakEvent: false,
  pickups: [{ locationType: 'NON_AIRPORT', detail: 'A' }], dropoffs: [{ locationType: 'NON_AIRPORT', detail: 'B' }],
};
const idle = { isError: false, error: null };
const queries = (over: Partial<ChargeQueries> = {}): ChargeQueries => ({
  masterRates: { ...idle, data: { data: null } },
  rates: { ...idle, data: { data: [{ vehicleType: 'S-Class', values: { ...emptyRateValues(), transferRate: '100.00' } }] } },
  generalRates: idle, holidays: idle, additional: idle,
  ...over,
});

describe('chargeRateNeeds', () => {
  it('looks a Master contract up only for a UUID account with a date', () => {
    expect(chargeRateNeeds(fare, undefined)).toMatchObject({ rateSet: 'standard', masterAccountId: ACCOUNT, hasMasterRateLookup: true, malaysia: false, hasItems: false });
    expect(chargeRateNeeds({ ...fare, accountId: 'legacy-7', peakEvent: true }, undefined)).toMatchObject({ rateSet: 'peak', hasMasterRateLookup: false });
    expect(masterAccountIdOf(undefined)).toBeUndefined();
  });
});

describe('rateSourceText', () => {
  it('names the price list', () => {
    expect(rateSourceText(fare, undefined, false)).toBe('S-Class rates');
    expect(rateSourceText({ ...fare, peakEvent: true }, undefined, true)).toBe('S-Class Peak Event and Malaysia Disposal rates');
  });
});

describe('priceJobCharges', () => {
  const needs = chargeRateNeeds(fare, undefined);
  it('prices a Limousine job from the rates', () => {
    const result = priceJobCharges(fare, undefined, queries(), needs);
    expect(result?.ok && result.totalCents).toBe(10000);
  });
  it('waits for the Master contract lookup', () => {
    expect(priceJobCharges(fare, undefined, queries({ masterRates: idle }), needs)).toBeNull();
  });
  it('surfaces the first failed table', () => {
    expect(priceJobCharges(fare, undefined, queries({ rates: { isError: true, error: new Error('rates down') } }), needs)).toEqual({ ok: false, error: 'rates down' });
  });
  it('needs a vehicle type', () => {
    expect(priceJobCharges({ ...fare, vehicleType: ' ' }, undefined, queries(), needs)).toMatchObject({ ok: false });
  });
  it('nothing to price without a fare or chauffeur', () => {
    expect(priceJobCharges(null, undefined, queries(), needs)).toBeNull();
  });
  it('a Chauffeur job waits for general rates and holidays', () => {
    const chauffeur = { input: fare, enteringMalaysia: false };
    expect(priceJobCharges(null, chauffeur, queries(), chargeRateNeeds(null, chauffeur))).toBeNull();
  });
});
