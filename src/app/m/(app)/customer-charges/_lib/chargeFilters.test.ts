import { describe, expect, it } from 'vitest';
import type { CustomerChargeDto } from '@/lib/mobile/types';
import { chargeFilterOptions, filterCharges } from './chargeFilters';

const charge = (id: string, status: string): CustomerChargeDto => ({
  id,
  ref: `CH-${id}`,
  sourceType: 'JOB',
  customerCode: 'C1',
  customerName: 'Acme',
  category: 'MISC',
  amount: 100,
  status,
  createdAt: '2026-10-10T02:00:00Z',
});

const all = [charge('1', 'DRAFT'), charge('2', 'SENT'), charge('3', 'DISPUTED'), charge('4', 'PAID'), charge('5', 'WAIVED')];

describe('filterCharges', () => {
  it('puts draft, sent and disputed charges under To action', () => {
    expect(filterCharges(all, 'open').map((c) => c.id)).toEqual(['1', '2', '3']);
  });
  it('puts paid and waived under Settled', () => {
    expect(filterCharges(all, 'settled').map((c) => c.id)).toEqual(['4', '5']);
  });
  it('labels the segments with counts', () => {
    expect(chargeFilterOptions(all).map((o) => o.label)).toEqual(['To action · 3', 'Settled · 2', 'All · 5']);
  });
});
