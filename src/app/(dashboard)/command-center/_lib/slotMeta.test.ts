import { describe, expect, it } from 'vitest';
import { RENTAL_LANE_META, SLOT_META, slotLabelOf } from './constants';

describe('SLOT_META rental section', () => {
  it('offers the merged Open / Close Rental lane alongside the three explicit lanes', () => {
    const keys = SLOT_META.map((m) => m.key);
    expect(keys).toEqual(expect.arrayContaining(['RETURNS', 'OPEN_RENTAL', 'CLOSE_RENTAL', 'SAFEKEEPING']));
    expect(keys.indexOf('RETURNS')).toBeLessThan(keys.indexOf('OPEN_RENTAL'));
    expect(slotLabelOf('RETURNS')).toBe('Open / Close Rental');
  });

  it('keeps the merged lane out of the three rail lanes — its rows fold in by plate', () => {
    expect(RENTAL_LANE_META.map((m) => m.key)).toEqual(['OPEN_RENTAL', 'CLOSE_RENTAL', 'SAFEKEEPING']);
  });
});
