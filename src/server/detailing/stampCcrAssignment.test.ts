import { describe, expect, it } from 'vitest';
import { applyCcrStamp } from './stampCcrAssignment';

describe('applyCcrStamp', () => {
  it('pins the CCR onto the matching visit and moves it to the front', () => {
    const raw = JSON.stringify([
      { workshop: '', scope: 'Open & close rental SMC4414T. Sales En En', seq: 1 },
    ]);
    const { next, matched } = applyCcrStamp(
      raw,
      1,
      'Kenneth Ng Kim Chong',
      'kenneth@goldbellcorp.com',
      '2026-10-06T06:05:40.000Z',
    );
    expect(matched).toBe(true);
    expect(JSON.parse(next)).toEqual([
      {
        workshop: '',
        scope: 'Open & close rental SMC4414T. Sales En En',
        seq: 1,
        ccr: 'Kenneth Ng Kim Chong',
        ccrEmail: 'kenneth@goldbellcorp.com',
        dispatchedAt: '2026-10-06T06:05:40.000Z',
      },
    ]);
  });

  it('keeps failure history and drops live completed/start flags on reassign', () => {
    const raw = JSON.stringify([
      { workshop: 'A', scope: 'One', seq: 1, ccr: 'Old', completed: true, startedAt: 'x' },
      { workshop: 'B', scope: 'Two', seq: 2, failures: [{ ccr: 'Old', at: 't' }] },
    ]);
    const { next, matched } = applyCcrStamp(raw, 2, 'New', null, 'now');
    expect(matched).toBe(true);
    const pairs = JSON.parse(next);
    expect(pairs[0]).toMatchObject({
      seq: 2,
      ccr: 'New',
      failures: [{ ccr: 'Old', at: 't' }],
    });
    expect(pairs[0].completed).toBeUndefined();
    expect(pairs[1].seq).toBe(1);
  });

  it('returns unmatched when the visit number is missing', () => {
    const { matched } = applyCcrStamp('[]', 1, 'X', null, 'now');
    expect(matched).toBe(false);
  });
});
