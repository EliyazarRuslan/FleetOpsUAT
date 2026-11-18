import { describe, expect, it } from 'vitest';
import { calculateSubconCost } from './limousineSubconCost';
import { emptyRateValues, type AdditionalCharge, type FareInput } from './limousineRates';
import { emptyAccountMasterRateValues } from './limousineAccountRates';
import type { SubconRateValues } from './limousineSubconRates';
import { noAdditionalItems } from './limousineTrip';

const D = '2026-09-26';
const job = (over: Partial<FareInput & { vehicleType: string }> = {}): FareInput & { vehicleType: string } => ({
  serviceType: 'TRANSFER', pickupDate: D, pickupTime: '12:00', dropoffDate: null, dropoffTime: null,
  pickups: [{ locationType: 'NON_AIRPORT', detail: 'MBS' }], dropoffs: [{ locationType: 'NON_AIRPORT', detail: 'Orchard' }],
  vehicleType: 'E-Class', ...over,
});

function sheet(): SubconRateValues {
  const { standard, peak, malaysia, additionalCharges } = emptyAccountMasterRateValues();
  return {
    standard: [...standard, { vehicleType: 'E-Class', values: { ...emptyRateValues(), transferRate: '70.00', transferAirportRate: '80.00', extraStopRate: '15.00' } }],
    peak,
    malaysia,
    additionalCharges: [...additionalCharges, { code: 'BABY_SEAT', charge: '8.00', description: '' }],
  };
}

const general: AdditionalCharge[] = [
  { id: 'a', code: 'BABY_SEAT', item: 'Baby seat', charge: '15.00', description: '' },
  { id: 'b', code: 'BOOSTER_SEAT', item: 'Booster seat', charge: '15.00', description: '' },
];

describe('calculateSubconCost', () => {
  it('prices the job from the subcon sheet, matching vehicle type loosely', () => {
    const result = calculateSubconCost(job({ vehicleType: '  e-class ' }), { name: 'Top Limo', rates: sheet() }, general);
    expect(result).toMatchObject({ ok: true, totalCents: 7000 });
  });

  it('uses the subcon additional charge, not the General one', () => {
    const result = calculateSubconCost(job({ items: { ...noAdditionalItems, babySeats: 2 } }), { name: 'Top Limo', rates: sheet() }, general);
    expect(result).toMatchObject({ ok: true, totalCents: 7000 + 1600 });
  });

  it('does not fall back to General Rates for an item the subcon has not quoted', () => {
    const result = calculateSubconCost(job({ items: { ...noAdditionalItems, boosterSeats: 1 } }), { name: 'Top Limo', rates: sheet() }, general);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Top Limo's Subcon Rates");
  });

  it('reports a vehicle type the subcon has no rates for', () => {
    const result = calculateSubconCost(job({ vehicleType: 'V-Class' }), { name: 'Top Limo', rates: sheet() }, general);
    expect(result).toEqual({ ok: false, error: 'Top Limo has no Normal Period rates for V-Class.' });
  });

  it('names the subcon when a rate cell is blank', () => {
    const result = calculateSubconCost(job({ serviceType: 'DISPOSAL', dropoffDate: D, dropoffTime: '16:00', dropoffs: [] }), { name: 'Top Limo', rates: sheet() }, general);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Top Limo's Normal Period rates");
  });
});
