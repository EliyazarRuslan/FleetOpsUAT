import { describe, expect, it } from 'vitest';
import type { MobileWorkshopPair } from '@/lib/mobile/types';
import { currentPairIndex, nextVisitState, patchCurrentPair } from './visitPairs';

const pair = (over: Partial<MobileWorkshopPair> = {}): MobileWorkshopPair => ({
  workshop: 'WS', scope: 'Servicing', seq: 1, ccr: 'Me', completed: false, unsuccessful: false, mine: true,
  started: false, collected: false, returned: false, delivered: false, replacementKept: false, photos: [], ...over,
});

describe('visitPairs', () => {
  it('current visit = first open pair of mine', () => {
    expect(currentPairIndex([pair({ mine: false }), pair({ completed: true }), pair({ seq: 3 })])).toBe(2);
    expect(currentPairIndex([pair({ unsuccessful: true })])).toBe(-1);
  });

  it('patches only the current pair, leaving the input untouched', () => {
    const input = [pair({ completed: true }), pair({ seq: 2 })];
    const { idx, pairs } = patchCurrentPair(input, (p) => ({ collected: true, photos: [...p.photos, 'a'] }));
    expect(idx).toBe(1);
    expect(pairs[1]).toMatchObject({ collected: true, photos: ['a'] });
    expect(input[1].collected).toBe(false);
  });

  it('no current pair → unchanged copy', () => {
    const input = [pair({ completed: true })];
    const out = patchCurrentPair(input, () => ({ collected: true }));
    expect(out).toEqual({ idx: -1, pairs: input });
    expect(out.pairs).not.toBe(input);
  });

  it('next visit resets the milestones; none left completes the scope', () => {
    expect(nextVisitState([pair({ completed: true }), pair({ seq: 2, started: true })])).toEqual({
      visitStarted: true, visitCollected: false, visitReturned: false, visitDelivered: false, scopeCompleted: false,
    });
    expect(nextVisitState([pair({ completed: true })])).toEqual({
      visitStarted: null, visitCollected: null, visitReturned: null, visitDelivered: null, scopeCompleted: true,
    });
  });
});
