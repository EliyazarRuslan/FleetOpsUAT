import { describe, expect, it } from 'vitest';
import { longTermRows, shortTermRows } from './rows';

const CARGO = ['board', 'lpanel', 'rpanel'];
const keysOf = (rows: { key: string }[]) => rows.map((r) => r.key);

describe('longTermRows(vehicleClass)', () => {
  it('passenger: 31 rows, without the rear cargo board and the two cargo side panels', () => {
    const rows = longTermRows('PASSENGER');
    expect(rows).toHaveLength(31);
    for (const key of CARGO) expect(keysOf(rows)).not.toContain(key);
  });

  it('commercial: all 34 rows, the cargo rows included with their labels', () => {
    const rows = longTermRows('COMMERCIAL');
    expect(rows).toHaveLength(34);
    expect(rows.filter((r) => CARGO.includes(r.key)).map((r) => r.label)).toEqual([
      'Rear cargo board', 'Left cargo side panel', 'Right cargo side panel',
    ]);
  });

  it('passenger keeps every other row in the commercial order', () => {
    expect(keysOf(longTermRows('PASSENGER'))).toEqual(keysOf(longTermRows('COMMERCIAL')).filter((k) => !CARGO.includes(k)));
  });

  it('sensors read OK / Faulty / Not fitted, Faulty flagged, no All-OK answer', () => {
    for (const key of ['fsens', 'rsens']) {
      expect(longTermRows('COMMERCIAL').find((r) => r.key === key)).toMatchObject({
        options: ['OK', 'Faulty', 'Not fitted'], flagged: ['Faulty'], ok: null,
      });
    }
  });
});

describe('shortTermRows', () => {
  it('is unchanged: 12 rows', () => {
    expect(keysOf(shortTermRows())).toEqual([
      'remoteKeySet', 'digitalCard', 'spareTyre', 'carJackTools', 'breakdownSign', 'mirror',
      'floorMats', 'cleanliness', 'cam', 'sd', 'aircon', 'seat',
    ]);
  });
});
