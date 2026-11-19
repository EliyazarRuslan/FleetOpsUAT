import { describe, expect, it } from 'vitest';
import { compareCosts, formatMarginPercent, type CostLine } from './limousineCostComparison';

const line = (chargeType: string, description: string, cents: number): CostLine => ({ chargeType, description, cents });

describe('formatMarginPercent', () => {
  it('is the margin over the customer Total, to one decimal', () => {
    expect(formatMarginPercent(2000, 8000)).toBe('25.0%');
    expect(formatMarginPercent(1000, 3000)).toBe('33.3%');
    expect(formatMarginPercent(-1000, 4000)).toBe('-25.0%');
    expect(formatMarginPercent(0, 5000)).toBe('0.0%');
  });

  it('shows a dash when there is no Total', () => {
    expect(formatMarginPercent(-500, 0)).toBe('—');
  });
});

describe('compareCosts', () => {
  it('pairs lines of the same charge type in order and totals both sides', () => {
    const result = compareCosts(
      [line('BASE_FARE', 'Transfer — standard', 6000), line('EXTRA_STOP', '1 extra pickup × S$20', 2000)],
      [line('BASE_FARE', 'Transfer', 5000), line('EXTRA_STOP', '1 extra pickup × S$10', 1000)],
    );
    expect(result.rows).toEqual([
      { key: 'BASE_FARE#0', description: 'Transfer — standard', chargeCents: 6000, subconCents: 5000 },
      { key: 'EXTRA_STOP#0', description: '1 extra pickup × S$20', chargeCents: 2000, subconCents: 1000 },
    ]);
    expect(result).toMatchObject({ chargeTotalCents: 8000, subconTotalCents: 6000, marginCents: 2000 });
  });

  it('pairs repeated types by position', () => {
    const result = compareCosts(
      [line('ADDITIONAL_ITEM', '1 baby seat', 1500), line('ADDITIONAL_ITEM', 'Outside city', 5000)],
      [line('ADDITIONAL_ITEM', '1 baby seat', 1500), line('ADDITIONAL_ITEM', 'Outside city', 1000)],
    );
    expect(result.rows.map((r) => [r.chargeCents, r.subconCents])).toEqual([[1500, 1500], [5000, 1000]]);
  });

  it('keeps unmatched lines on either side', () => {
    const result = compareCosts(
      [line('BASE_FARE', 'Disposal', 15000), line('OTHER', 'Parking', 500)],
      [line('BASE_FARE', 'Disposal', 12000), line('MIDNIGHT_SURCHARGE', 'Pickup at 2330hrs', 1000)],
    );
    expect(result.rows).toEqual([
      { key: 'BASE_FARE#0', description: 'Disposal', chargeCents: 15000, subconCents: 12000 },
      { key: 'OTHER#0', description: 'Parking', chargeCents: 500, subconCents: null },
      { key: 'MIDNIGHT_SURCHARGE#0', description: 'Pickup at 2330hrs', chargeCents: null, subconCents: 1000 },
    ]);
    expect(result.marginCents).toBe(15500 - 13000);
  });

  it('reports a negative margin', () => {
    expect(compareCosts([line('BASE_FARE', 'Transfer', 4000)], [line('BASE_FARE', 'Transfer', 5000)]).marginCents).toBe(-1000);
  });
});
