import { describe, it, expect, vi } from 'vitest';

vi.mock('@/hooks/useCoverLoads', () => ({ useCoverLoads: () => new Map() }));

import { isAssignable, toAvailCandidate, toLoustCandidate } from './candidates';
import { SOURCE_TABS, TAB_HINTS } from './types';
import type { AvailabilityVehicle } from './types';

const ROW = {
  id: 42, vehicleNo: 'SLX6186P', makeModel: 'TOYOTA ALPHARD', colour: 'Black', category: 'Band B',
  carParkLocation: null, location: 'HQ', ordDate: '2018-04-02', status: 'Available',
} as unknown as AvailabilityVehicle;

describe('LOUST in Assign Replacement', () => {
  it('lists LOUST as its own source tab after Vehicle Availability', () => {
    expect(SOURCE_TABS.map((t) => t.key)).toEqual(['pool', 'availability', 'loust', 'long-term', 'on-cover']);
    expect(SOURCE_TABS.find((t) => t.key === 'loust')?.label).toBe('LOUST');
    expect(TAB_HINTS.loust).toMatch(/Available or Interim/);
  });

  it('maps a LOUST register row like an availability row, assigned by register id', () => {
    const c = toLoustCandidate(ROW);
    expect(c).toMatchObject({ source: 'availability', assignId: 42, vehicle: 'SLX6186P', badge: 'Available' });
    expect(c.key).toBe('loust-42');
    expect(c.key).not.toBe(toAvailCandidate(ROW).key);
  });

  it('only offers assignable statuses', () => {
    expect(isAssignable('Available')).toBe(true);
    expect(isAssignable('Interim')).toBe(true);
    expect(isAssignable('Short Term')).toBe(false);
  });
});
