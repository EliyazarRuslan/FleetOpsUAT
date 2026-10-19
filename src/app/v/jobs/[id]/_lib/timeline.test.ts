import { describe, expect, it } from 'vitest';
import { orderTimeline, timelineLabel } from './timeline';

describe('timeline labels', () => {
  it('names each kind and adds the revision to quotes', () => {
    expect(timelineLabel({ kind: 'RELEASED', revision: null })).toBe('Released to you');
    expect(timelineLabel({ kind: 'SUBMITTED', revision: 1 })).toBe('Quote submitted (r1)');
    expect(timelineLabel({ kind: 'AMENDED', revision: 2 })).toBe('Quote amended (r2)');
    expect(timelineLabel({ kind: 'REJECTED', revision: 2 })).toBe('Needs changes');
    expect(timelineLabel({ kind: 'AUTHORISED', revision: null })).toBe('Authorised to proceed');
    expect(timelineLabel({ kind: 'SUPPLEMENTARY', revision: 1 })).toBe('Additional quote submitted');
    expect(timelineLabel({ kind: 'READY_RETURN', revision: null })).toBe('Ready to return');
  });

  it('orders oldest first, keeping server order for equal times', () => {
    const at = '2026-10-19T02:00:00.000Z';
    const out = orderTimeline([
      { at: '2026-10-19T03:00:00.000Z', kind: 'SUBMITTED', actor: null, note: null, revision: 1 },
      { at, kind: 'APPROVED', actor: null, note: null, revision: null },
      { at, kind: 'AUTHORISED', actor: null, note: null, revision: null },
    ]);
    expect(out.map((e) => e.kind)).toEqual(['APPROVED', 'AUTHORISED', 'SUBMITTED']);
  });
});
