import { describe, expect, it } from 'vitest';
import { escapeLike, groupHitsByTab, sourceTabToKey, LOCATE_TAB_LABEL } from './vehicleLocate';

describe('vehicleLocate', () => {
  it('maps source_tab buckets back to page tabs', () => {
    expect(sourceTabToKey('AVAILABLE')).toBe('available');
    expect(sourceTabToKey('loust')).toBe('loust');
    expect(sourceTabToKey('LONG_TERM')).toBe('long-term');
    expect(sourceTabToKey('CLOSE_RENTAL')).toBe('close-rental');
    expect(sourceTabToKey('MYSTERY')).toBeNull();
    expect(sourceTabToKey(null)).toBeNull();
  });

  it('groups hits in tab order and skips empty tabs', () => {
    const groups = groupHitsByTab([
      { vehicleNo: 'SNJ3475A', tab: 'standby', status: null, detail: null },
      { vehicleNo: 'SNJ3475A', tab: 'pool', status: 'Available', detail: 'EV PV' },
      { vehicleNo: 'SNJ3475B', tab: 'pool', status: 'Workshop', detail: null },
    ]);
    expect(groups.map((g) => g.tab)).toEqual(['pool', 'standby']);
    expect(groups[0].hits).toHaveLength(2);
    expect(groups[0].label).toBe(LOCATE_TAB_LABEL.pool);
  });

  it('escapes LIKE wildcards', () => {
    expect(escapeLike('SN%_[X]')).toBe('SN[%][_][[]X]');
  });
});
