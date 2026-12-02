import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ sql: {} }));
vi.mock('@/server/events', () => ({ pushRunnerUpdate: vi.fn() }));

import { stampVisitReturned, visitCallerOf } from './visitReturn';
import type { WorkshopScopePair } from '@/app/(dashboard)/command-center/_lib/workshopScopes';

const NOW = '2026-12-02T02:00:00.000Z';
const me = visitCallerOf({ fullName: ' Ravi Kumar ', email: 'Ravi@X.com' });
const PAIRS: WorkshopScopePair[] = [
  { workshop: 'GBS', scope: 'Servicing', seq: 1, ccrEmail: 'ravi@x.com', completed: true },
  { workshop: 'GBS', scope: 'Returning of Vehicle', seq: 2, ccrEmail: 'ravi@x.com', collectedAt: '2026-12-02T01:00:00.000Z' },
];

describe('stampVisitReturned', () => {
  it('stamps the caller’s current visit without touching the input', () => {
    const before = JSON.stringify(PAIRS);
    const r = stampVisitReturned(PAIRS, me, { by: 'Ravi Kumar', nowIso: NOW, replacementKept: false });
    expect(JSON.stringify(PAIRS)).toBe(before);
    if (r.kind !== 'STAMPED') throw new Error(r.kind);
    expect(r.index).toBe(1);
    expect(r.visitSeq).toBe(2);
    expect(r.claimVisit).toBe(true);
    expect(r.returnedScope).toBe('Returning of Vehicle');
    expect(r.pairs[0]).toBe(PAIRS[0]);
    expect(r.pairs[1]).toEqual({ ...PAIRS[1], returnedAt: NOW, returnedBy: 'Ravi Kumar', incentiveClaimedAt: NOW });
  });

  it('adds the kept stamps and the Back-To-Back id when asked', () => {
    const r = stampVisitReturned(PAIRS, me, { by: 'Ravi Kumar', nowIso: NOW, replacementKept: true, backToBackId: 77 });
    if (r.kind !== 'STAMPED') throw new Error(r.kind);
    expect(r.pair).toMatchObject({ replacementKeptAt: NOW, replacementKeptBy: 'Ravi Kumar', backToBackId: 77 });
  });

  it('does not claim a visit twice', () => {
    const claimed = PAIRS.map((p, i) => (i === 1 ? { ...p, incentiveClaimedAt: '2026-12-01T00:00:00.000Z' } : p));
    const r = stampVisitReturned(claimed, me, { by: 'Ravi Kumar', nowIso: NOW, replacementKept: false });
    if (r.kind !== 'STAMPED') throw new Error(r.kind);
    expect(r.claimVisit).toBe(false);
    expect(r.pair.incentiveClaimedAt).toBe('2026-12-01T00:00:00.000Z');
  });

  it('NOT_COLLECTED before Collected; NO_VISIT when nothing is outstanding or the pair is someone else’s', () => {
    const notCollected = PAIRS.map((p, i) => (i === 1 ? { ...p, collectedAt: undefined } : p));
    expect(stampVisitReturned(notCollected, me, { by: 'x', nowIso: NOW, replacementKept: false }).kind).toBe('NOT_COLLECTED');
    const returned = PAIRS.map((p, i) => (i === 1 ? { ...p, returnedAt: NOW } : p));
    expect(stampVisitReturned(returned, me, { by: 'x', nowIso: NOW, replacementKept: false }).kind).toBe('NO_VISIT');
    const other = visitCallerOf({ fullName: 'Someone', email: 'someone@x.com' });
    expect(stampVisitReturned(PAIRS, other, { by: 'x', nowIso: NOW, replacementKept: false }).kind).toBe('NO_VISIT');
  });

  it('matches legacy pairs by name when they carry no email', () => {
    const legacy: WorkshopScopePair[] = [{ workshop: 'GBS', scope: 'Returning of Vehicle', ccr: 'RAVI KUMAR', collectedAt: NOW }];
    expect(stampVisitReturned(legacy, me, { by: 'x', nowIso: NOW, replacementKept: false }).kind).toBe('STAMPED');
  });
});
