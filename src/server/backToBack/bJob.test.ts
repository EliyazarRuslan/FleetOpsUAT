import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', () => ({ sql: {} }));
import { backToBackBPair, BACK_TO_BACK_FALLBACK_SCOPE } from './bJob';

const NOW = '2026-12-02T02:00:00.000Z';
const base = { ccrName: 'Ravi Kumar', ccrEmail: 'ravi@x.com', nowIso: NOW };
const RETURN = { workshop: 'Borneo Motors', scope: 'Returning of Vehicle' };

describe('backToBackBPair — B’s first visit', () => {
  it('takes the scope R went in for; names no workshop (B goes to GBCR)', () => {
    const p = backToBackBPair({ ...base, sourcePairs: [{ workshop: 'Borneo Motors', scope: 'Servicing' }, RETURN] });
    expect(p).toMatchObject({ workshop: '', scope: 'Servicing', ccr: 'Ravi Kumar', ccrEmail: 'ravi@x.com' });
    expect(p).toMatchObject({ dispatchedAt: NOW, startedAt: NOW, collectedAt: NOW, startedBy: 'Ravi Kumar', collectedBy: 'Ravi Kumar' });
  });

  // I2: the Back-To-Back visit pays like ONE return trip — the confirm already
  // claimed R's trip; B's first visit must not claim a second one.
  it('is stamped incentive-claimed now, so finishing it never auto-claims a second trip', () => {
    const p = backToBackBPair({ ...base, sourcePairs: [{ workshop: 'Borneo Motors', scope: 'Servicing' }, RETURN] });
    expect(p.incentiveClaimedAt).toBe(NOW);
  });

  // I3: never an empty pair (an empty pair is not outstanding → B's job
  // would complete on its first Submit).
  it('R has no scoped non-return visit but a workshop → the workshop names the visit; workshop stays blank', () => {
    const p = backToBackBPair({ ...base, sourcePairs: [{ workshop: 'Borneo Motors', scope: '' }, RETURN] });
    expect(p).toMatchObject({ workshop: '', scope: 'Borneo Motors' });
  });

  it('R has only the return visit → “Back-To-Back”', () => {
    expect(backToBackBPair({ ...base, sourcePairs: [RETURN] }).scope).toBe(BACK_TO_BACK_FALLBACK_SCOPE);
    expect(backToBackBPair({ ...base, sourcePairs: [] }).scope).toBe('Back-To-Back');
    expect(backToBackBPair({ ...base, sourcePairs: [{ workshop: ' ', scope: ' ' }] }).scope).toBe('Back-To-Back');
  });

  it('prefers a scoped visit over a workshop-only one', () => {
    const p = backToBackBPair({ ...base, sourcePairs: [{ workshop: 'KM Auto', scope: '' }, { workshop: 'X', scope: 'Body repair' }, RETURN] });
    expect(p.scope).toBe('Body repair');
  });
});
