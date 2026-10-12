import { describe, expect, it } from 'vitest';
import { withComputedDaysOut } from './helpers';
import type { AvailabilityRow } from './types';

const now = new Date('2026-10-11T01:00:00Z');
const row = (patch: Partial<AvailabilityRow>) => ({ id: 1, status: 'Short Term', dateOut: null, daysOut: null, ...patch }) as AvailabilityRow;

describe('withComputedDaysOut', () => {
  it('ignores the stored sheet value and computes from Date Out', () => {
    expect(withComputedDaysOut(row({ dateOut: '2026-08-26', daysOut: '-46219' }), now).daysOut).toBe('46');
  });
  it('clears the count when there is no Date Out', () => {
    expect(withComputedDaysOut(row({ dateOut: null, daysOut: '-46266' }), now).daysOut).toBeNull();
    expect(withComputedDaysOut(row({ dateOut: null, daysOut: 'Limo' }), now).daysOut).toBeNull();
  });
  it('hides the count for Available vehicles', () => {
    expect(withComputedDaysOut(row({ status: 'Available', dateOut: '2026-10-01' }), now).daysOut).toBeNull();
  });
  it('does not mutate the input row', () => {
    const r = row({ dateOut: '2026-10-01', daysOut: '-5' });
    withComputedDaysOut(r, now);
    expect(r.daysOut).toBe('-5');
  });
});
