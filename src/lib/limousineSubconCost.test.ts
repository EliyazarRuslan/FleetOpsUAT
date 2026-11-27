import { describe, expect, it } from 'vitest';
import { calculateSubconCost } from './limousineSubconCost';
import type { AdditionalCharge, FareInput } from './limousineRates';
import { emptyAccountMasterRateValues } from './limousineAccountRates';
import { emptySubconRowValues, type SubconRateValues } from './limousineSubconRates';
import { noAdditionalItems } from './limousineTrip';

const D = '2026-09-26';
const job = (over: Partial<FareInput & { vehicleType: string }> = {}): FareInput & { vehicleType: string } => ({
  serviceType: 'TRANSFER', pickupDate: D, pickupTime: '12:00', dropoffDate: null, dropoffTime: null,
  pickups: [{ locationType: 'NON_AIRPORT', detail: 'MBS' }], dropoffs: [{ locationType: 'NON_AIRPORT', detail: 'Orchard' }],
  vehicleType: 'E-Class', ...over,
});
const airport = { locationType: 'AIRPORT' as const, detail: 'Changi T3' };

function sheet(): SubconRateValues {
  const { malaysia } = emptyAccountMasterRateValues();
  return {
    standard: [{
      vehicleType: 'E-Class',
      values: { ...emptySubconRowValues(), arrivalRate: '80.00', departureRate: '75.00', transferRate: '70.00', stopoverCharge: '15.00', outsideCitySurcharge: '30.00' },
    }],
    peak: [{ vehicleType: 'E-Class', values: { ...emptySubconRowValues(), transferRate: '90.00' } }],
    malaysia: { ...malaysia, JOHOR_BAHRU: { minHours: '5', rate: '85.00' } },
    peakMalaysia: { ...malaysia, JOHOR_BAHRU: { minHours: '10', rate: '90.00' } },
    chauffeur: emptyAccountMasterRateValues().chauffeur,
  };
}

const general: AdditionalCharge[] = [
  { id: 'a', code: 'BABY_SEAT', item: 'Baby seat', charge: '15.00', description: '' },
  { id: 'b', code: 'BOOSTER_SEAT', item: 'Booster seat', charge: '15.00', description: '' },
  { id: 'c', code: 'OUTSIDE_CITY_STANDARD', item: 'Outside city area — others', charge: '50.00', description: '' },
];
const topLimo = (rates = sheet()) => ({ name: 'Top Limo', rates });

describe('calculateSubconCost', () => {
  it('prices a Transfer from the subcon sheet, matching vehicle type loosely', () => {
    const result = calculateSubconCost(job({ vehicleType: '  e-class ' }), topLimo(), general);
    expect(result).toMatchObject({ ok: true, totalCents: 7000 });
    if (result.ok) expect(result.lines[0].description).toBe('Transfer');
  });

  it('uses Arrival when the first pickup is an airport', () => {
    const result = calculateSubconCost(job({ pickups: [airport] }), topLimo(), general);
    expect(result).toMatchObject({ ok: true, totalCents: 8000 });
    if (result.ok) expect(result.lines[0].description).toBe('Arrival — pickup at airport');
  });

  it('uses Departure when the last dropoff is an airport', () => {
    const result = calculateSubconCost(job({ dropoffs: [{ locationType: 'NON_AIRPORT', detail: 'Orchard' }, airport] }), topLimo(), general);
    // Departure + one Stopover for the extra dropoff.
    expect(result).toMatchObject({ ok: true, totalCents: 7500 + 1500 });
    if (result.ok) expect(result.lines[0].description).toBe('Departure — dropoff at airport');
  });

  it('prices from the Peak Period sheet for a Peak Event job', () => {
    expect(calculateSubconCost(job({ peakEvent: true }), topLimo(), general)).toMatchObject({ ok: true, totalCents: 9000 });
  });

  it('names the missing Arrival / Departure cell', () => {
    const rates = sheet();
    rates.standard[0].values.departureRate = '';
    const result = calculateSubconCost(job({ dropoffs: [airport] }), topLimo(rates), general);
    expect(result).toEqual({ ok: false, error: 'No "Departure" rate in Top Limo\'s Normal Period rates for this vehicle type.' });
  });

  it('charges the vehicle row\'s Outside City surcharge, not the General one', () => {
    const result = calculateSubconCost(job({ items: { ...noAdditionalItems, outsideCity: true } }), topLimo(), general);
    expect(result).toMatchObject({ ok: true, totalCents: 7000 + 3000 });
  });

  it('reports a blank Outside City surcharge', () => {
    const rates = sheet();
    rates.standard[0].values.outsideCitySurcharge = '';
    const result = calculateSubconCost(job({ items: { ...noAdditionalItems, outsideCity: true } }), topLimo(rates), general);
    expect(result).toEqual({ ok: false, error: 'No "Outside City surcharge" rate in Top Limo\'s Normal Period rates for this vehicle type.' });
  });

  it('costs seats at the General Rates Additional charges', () => {
    const result = calculateSubconCost(job({ items: { ...noAdditionalItems, babySeats: 2, boosterSeats: 1 } }), topLimo(), general);
    expect(result).toMatchObject({ ok: true, totalCents: 7000 + 2 * 1500 + 1500 });
  });

  it('reports a seat General Rates has no charge for', () => {
    const result = calculateSubconCost(job({ items: { ...noAdditionalItems, babySeats: 1 } }), topLimo(), general.filter((c) => c.code !== 'BABY_SEAT'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('General rates → Additional charges');
  });

  it('reports a vehicle type the subcon has no rates for', () => {
    const result = calculateSubconCost(job({ vehicleType: 'V-Class' }), topLimo(), general);
    expect(result).toEqual({ ok: false, error: 'Top Limo has no Normal Period rates for V-Class.' });
  });

  it('names the subcon when a rate cell is blank', () => {
    const result = calculateSubconCost(job({ serviceType: 'DISPOSAL', dropoffDate: D, dropoffTime: '16:00', dropoffs: [] }), topLimo(), general);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Top Limo's Normal Period rates");
  });

  describe('Disposal minimum', () => {
    const disposal = (dropoffTime: string, over: Partial<FareInput> = {}) =>
      job({ serviceType: 'DISPOSAL', dropoffDate: D, dropoffTime, dropoffs: [], ...over });
    const withDisposal = (minDisposalHours: string, set: 'standard' | 'peak' = 'standard') => {
      const rates = sheet();
      rates[set][0].values = { ...rates[set][0].values, disposalHourlyRate: '50.00', minDisposalHours };
      return topLimo(rates);
    };

    it("bills at least the subcon's Minimum Disposal Hours", () => {
      // 12:00 → 14:00 is 2 hours; the subcon's 5-hour minimum applies.
      const result = calculateSubconCost(disposal('14:00'), withDisposal('5'), general);
      expect(result).toMatchObject({ ok: true, totalCents: 5 * 5000 });
      if (result.ok) expect(result.lines[0].description).toContain('minimum 5 hrs');
    });

    it('bills the hours used when they exceed the minimum', () => {
      expect(calculateSubconCost(disposal('18:30'), withDisposal('5'), general)).toMatchObject({ ok: true, totalCents: 7 * 5000 });
    });

    it('can set a minimum below the 3-hour default', () => {
      expect(calculateSubconCost(disposal('14:00'), withDisposal('2'), general)).toMatchObject({ ok: true, totalCents: 2 * 5000 });
    });

    it('keeps the 3-hour default when the cell is blank', () => {
      expect(calculateSubconCost(disposal('13:00'), withDisposal(''), general)).toMatchObject({ ok: true, totalCents: 3 * 5000 });
    });

    it('uses the Peak Period row minimum for a Peak Event job, else 4 hours', () => {
      expect(calculateSubconCost(disposal('13:00', { peakEvent: true }), withDisposal('6', 'peak'), general)).toMatchObject({ ok: true, totalCents: 6 * 5000 });
      expect(calculateSubconCost(disposal('13:00', { peakEvent: true }), withDisposal('', 'peak'), general)).toMatchObject({ ok: true, totalCents: 4 * 5000 });
    });
  });

  it('prices Malaysia Disposal from the Normal or Peak Malaysia table', () => {
    const jb = (peakEvent: boolean) => job({
      serviceType: 'DISPOSAL', vehicleType: 'V-Class', malaysiaDestination: 'JOHOR_BAHRU', peakEvent,
      dropoffDate: D, dropoffTime: '15:00', dropoffs: [],
    });
    // 3 hours used: Normal minimum 5h × S$85; Peak minimum 10h × S$90.
    const rates = sheet();
    rates.standard.push({ vehicleType: 'V-Class', values: emptySubconRowValues() });
    rates.peak.push({ vehicleType: 'V-Class', values: emptySubconRowValues() });
    expect(calculateSubconCost(jb(false), topLimo(rates), general)).toMatchObject({ ok: true, totalCents: 5 * 8500 });
    expect(calculateSubconCost(jb(true), topLimo(rates), general)).toMatchObject({ ok: true, totalCents: 10 * 9000 });
  });

  it('calls a blank stop rate the Stopover charge', () => {
    const rates = sheet();
    rates.standard[0].values.stopoverCharge = '';
    const result = calculateSubconCost(job({ pickups: [{ locationType: 'NON_AIRPORT', detail: 'A' }, { locationType: 'NON_AIRPORT', detail: 'B' }] }), topLimo(rates), general);
    expect(result).toEqual({ ok: false, error: 'No "Stopover charge" rate in Top Limo\'s Normal Period rates for this vehicle type.' });
  });
});
