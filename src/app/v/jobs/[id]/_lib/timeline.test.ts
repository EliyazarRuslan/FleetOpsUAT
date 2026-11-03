import { describe, expect, it } from 'vitest';
import { orderTimeline, timelineLabel } from './timeline';

describe('timeline labels', () => {
  it('names each kind and adds the revision to quotes', () => {
    expect(timelineLabel({ kind: 'RELEASED', revision: null })).toBe('Sent to you');
    expect(timelineLabel({ kind: 'SUBMITTED', revision: 1 })).toBe('Quote sent (revision 1)');
    expect(timelineLabel({ kind: 'AMENDED', revision: 2 })).toBe('Quote amended (revision 2)');
    expect(timelineLabel({ kind: 'REJECTED', revision: 2 })).toBe('Changes requested');
    expect(timelineLabel({ kind: 'AUTHORISED', revision: null })).toBe('Authorised to proceed');
    expect(timelineLabel({ kind: 'SUPPLEMENTARY', revision: 1 })).toBe('Additional quote sent');
    expect(timelineLabel({ kind: 'READY_RETURN', revision: null })).toBe('Ready to Return');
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
