import { describe, expect, it } from 'vitest';
import { lineCents, totalCents } from './limousineCharges';
import { compareCosts } from './limousineCostComparison';
import { emptyAccountMasterRateValues } from './limousineAccountRates';
import { applyDiscount, parseDiscountPercent, type FareInput, type FareResult } from './limousineRates';
import { calculateSubconCost } from './limousineSubconCost';
import { emptySubconRowValues } from './limousineSubconRates';
import { additionalItemsSummary, formatAdditionalItemLines, parseLimousineNotes } from './limousineTrip';

const fare = (cents: number): FareResult => ({ ok: true, lines: [{ chargeType: 'BASE_FARE', description: 'Transfer', cents }], totalCents: cents });

describe('applyDiscount', () => {
  it('adds a Discount line taking the % off the customer total', () => {
    const result = applyDiscount(fare(12000), 10);
    expect(result).toEqual({
      ok: true,
      lines: [{ chargeType: 'BASE_FARE', description: 'Transfer', cents: 12000 }, { chargeType: 'DISCOUNT', description: 'Discount 10%', cents: -1200 }],
      totalCents: 10800,
    });
  });

  it('rounds to the cent and accepts decimals', () => {
    expect(applyDiscount(fare(9999), 12.5)).toMatchObject({ totalCents: 9999 - 1250 });
  });

  it('leaves the fare alone for 0%, no %, or an error', () => {
    expect(applyDiscount(fare(5000), 0)).toEqual(fare(5000));
    expect(applyDiscount(fare(5000), undefined)).toEqual(fare(5000));
    expect(applyDiscount({ ok: false, error: 'x' }, 10)).toEqual({ ok: false, error: 'x' });
  });

  it('caps at 100%', () => {
    expect(applyDiscount(fare(5000), 100)).toMatchObject({ totalCents: 0 });
  });
});

describe('parseDiscountPercent', () => {
  it('reads 0–100 with up to 2 decimals, else 0', () => {
    expect(parseDiscountPercent('10')).toBe(10);
    expect(parseDiscountPercent('12.5')).toBe(12.5);
    expect(parseDiscountPercent('100')).toBe(100);
    expect(parseDiscountPercent('101')).toBe(0);
    expect(parseDiscountPercent('1.234')).toBe(0);
    expect(parseDiscountPercent('')).toBe(0);
  });
});

describe('Discount charge lines', () => {
  it('are stored positive and deducted from the total', () => {
    const lines = [
      { chargeType: 'BASE_FARE' as const, description: 'Transfer', amount: '120.00' },
      { chargeType: 'DISCOUNT' as const, description: 'Discount 10%', amount: '12.00' },
    ];
    expect(lineCents(lines[1])).toBe(-1200);
    expect(totalCents(lines)).toBe(10800);
  });

  it('lower the margin against an unchanged subcon cost', () => {
    const customer = applyDiscount(fare(12000), 10);
    if (!customer.ok) throw new Error('priced');
    const result = compareCosts(customer.lines, [{ chargeType: 'BASE_FARE', description: 'Transfer', cents: 7000 }]);
    expect(result).toMatchObject({ chargeTotalCents: 10800, subconTotalCents: 7000, marginCents: 3800 });
    expect(result.rows[1]).toMatchObject({ description: 'Discount 10%', chargeCents: -1200, subconCents: null });
  });
});

describe('job notes', () => {
  it('save the discount as a header line and read it back, off the job card summary', () => {
    const items = { boosterSeats: 0, babySeats: 0, outsideCity: true, discountPercent: 12.5 };
    const lines = formatAdditionalItemLines(items);
    expect(lines).toEqual(['Outside city area: Yes', 'Discount: 12.5%']);
    expect(parseLimousineNotes(lines.join('\n')).items).toEqual(items);
    // The job card (driver-facing) does not mention it.
    expect(additionalItemsSummary(items)).toBe('outside city area');
  });

  it('write nothing for no discount', () => {
    expect(formatAdditionalItemLines({ boosterSeats: 0, babySeats: 0, outsideCity: false, discountPercent: 0 })).toEqual([]);
  });
});

describe('subcon cost', () => {
  it('ignores the job discount', () => {
    const job: FareInput & { vehicleType: string } = {
      serviceType: 'TRANSFER', pickupDate: '2026-09-26', pickupTime: '12:00', dropoffDate: null, dropoffTime: null,
      pickups: [{ locationType: 'NON_AIRPORT', detail: 'MBS' }], dropoffs: [{ locationType: 'NON_AIRPORT', detail: 'Orchard' }],
      vehicleType: 'E-Class', items: { boosterSeats: 0, babySeats: 0, outsideCity: false, discountPercent: 20 },
    };
    const { malaysia } = emptyAccountMasterRateValues();
    const rates = { standard: [{ vehicleType: 'E-Class', values: { ...emptySubconRowValues(), transferRate: '70.00' } }], peak: [], malaysia, peakMalaysia: malaysia, chauffeur: emptyAccountMasterRateValues().chauffeur };
    expect(calculateSubconCost(job, { name: 'Top Limo', rates }, [])).toMatchObject({ ok: true, totalCents: 7000 });
  });
});
