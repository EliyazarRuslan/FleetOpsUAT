import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', () => ({ sql: {} }));
import { CUSTODY_APPLY, mapDetailingRow } from './detailingCard';
import { backToBackBPair } from '@/server/backToBack/bJob';

// Progress ruling (c): the Back-To-Back custody leg (vehicle B, job = B job)
// must never read as the B job's replacement (A) custody.
describe('CUSTODY_APPLY and Back-To-Back legs', () => {
  it('still matches on the job id alone, and skips BACK_TO_BACK legs', () => {
    expect(CUSTODY_APPLY).toMatch(/WHERE c\.job_id = j\.id AND ISNULL\(c\.purpose, ''\) <> 'BACK_TO_BACK'/);
    expect(CUSTODY_APPLY).not.toMatch(/c\.vehicle_no\s*=/);
  });
});

// I3: B's first visit must count as outstanding, so Submit Job is not the
// primary action on it — even when R's job had no scoped non-return visit.
describe('B job card — the Back-To-Back visit is outstanding', () => {
  it('an R job with only a return visit still gives B a visit that blocks Submit', () => {
    const bPair = backToBackBPair({
      sourcePairs: [{ workshop: 'Borneo Motors', scope: 'Returning of Vehicle' }],
      ccrName: 'Ravi Kumar', ccrEmail: 'ravi@x.com', nowIso: '2026-12-02T02:00:00.000Z',
    });
    const card = mapDetailingRow(
      { id: 'job-b', vehicle_number: 'SKC9012C', replacement_vehicle: 'SKA5678B', job_date: '2026-12-02', workshop_scopes: JSON.stringify([bPair]) },
      'Ravi Kumar', 'ravi@x.com',
    );
    expect(card.anyPairOutstanding).toBe(true);
    expect(card.workshopPairs).toHaveLength(1);
    expect(card.workshopPairs?.[0]).toMatchObject({ scope: 'Back-To-Back', mine: true, completed: false });
  });
});
