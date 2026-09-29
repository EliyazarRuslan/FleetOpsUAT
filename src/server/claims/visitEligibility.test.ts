import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ sql: { VarChar: () => 'VarChar', NVarChar: () => 'NVarChar' } }));

import { currentVisitOf } from './visitEligibility';

const WHO = { email: 'ravi@goldbellcorp.com', name: 'Ravi Kumar' };

describe('currentVisitOf', () => {
  it('prefers the first open visit assigned to the CCR', () => {
    const v = currentVisitOf([
      { seq: 1, workshop: 'W', scope: 'S', ccrEmail: WHO.email, completed: true, completedAt: '2026-09-29T01:00:00Z' },
      { seq: 2, workshop: 'W', scope: 'S', ccrEmail: WHO.email, startedAt: '2026-09-29T09:00:00Z' },
    ], WHO);
    expect(v).toEqual({ seq: 2, startedAt: '2026-09-29T09:00:00Z' });
  });

  it('falls back to the CCR\'s most recently completed visit (Ready To Return submit)', () => {
    const v = currentVisitOf([
      { seq: 1, workshop: 'W', scope: 'S', ccrEmail: WHO.email, completed: true, completedAt: '2026-09-29T01:00:00Z', startedAt: 'a' },
      { seq: 3, workshop: 'W', scope: 'S', ccrEmail: WHO.email, completed: true, completedAt: '2026-09-29T05:00:00Z', startedAt: 'b' },
      { seq: 2, workshop: 'W', scope: 'S', ccrEmail: 'other@x.com', startedAt: 'c' },
    ], WHO);
    expect(v).toEqual({ seq: 3, startedAt: 'b' });
  });

  it('is null when no visit is the CCR\'s', () => {
    expect(currentVisitOf([{ seq: 1, workshop: 'W', scope: 'S', ccrEmail: 'other@x.com' }], WHO)).toBeNull();
  });
});
