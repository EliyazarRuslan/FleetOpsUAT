import { describe, expect, it } from 'vitest';
import { groupWorkshopVisits, type WorkshopHistoryJob } from './workshopVisits';

let n = 0;
const job = (over: Partial<WorkshopHistoryJob> & { checkedInAt: Date }): WorkshopHistoryJob => ({
  id: `w${++n}`,
  jobId: null,
  workshopName: 'BORNEO MOTORS',
  status: 'CHECK_IN',
  completedAt: null,
  ...over,
});
const d = (iso: string) => new Date(iso);

describe('groupWorkshopVisits', () => {
  it('folds rows opened while an earlier row was still open into one visit', () => {
    const rows = [
      job({ id: 'a', checkedInAt: d('2026-07-27T22:40:00Z'), jobId: 'J1' }),
      job({ id: 'b', checkedInAt: d('2026-07-27T22:41:00Z'), jobId: 'J1', workshopName: 'CITY TYRE' }),
      job({ id: 'c', checkedInAt: d('2026-07-29T20:30:00Z'), jobId: 'J1', workshopName: 'ESTEEM', status: 'ONGOING' }),
    ];
    const visits = groupWorkshopVisits(rows);
    expect(visits).toHaveLength(1);
    expect(visits[0]).toMatchObject({ id: 'c', workshopName: 'ESTEEM', status: 'ONGOING', rowIds: ['a', 'b', 'c'] });
    // The visit starts when the first row checked in.
    expect(visits[0].checkedInAt).toEqual(d('2026-07-27T22:40:00Z'));
  });

  it('starts a new visit after a completed or cancelled one', () => {
    const visits = groupWorkshopVisits([
      job({ id: 'a', checkedInAt: d('2026-01-01T00:00:00Z'), status: 'COMPLETED', completedAt: d('2026-01-05T00:00:00Z') }),
      job({ id: 'b', checkedInAt: d('2026-02-01T00:00:00Z'), status: 'CANCELLED' }),
      job({ id: 'c', checkedInAt: d('2026-03-01T00:00:00Z') }),
    ]);
    expect(visits.map((v) => v.rowIds)).toEqual([['c'], ['b'], ['a']]);
  });

  it('returns visits newest first whatever the input order', () => {
    const visits = groupWorkshopVisits([
      job({ id: 'late', checkedInAt: d('2026-03-01T00:00:00Z') }),
      job({ id: 'early', checkedInAt: d('2026-01-01T00:00:00Z'), status: 'COMPLETED' }),
    ]);
    expect(visits.map((v) => v.id)).toEqual(['late', 'early']);
  });

  it('does not mutate the input', () => {
    const rows = [job({ id: 'x', checkedInAt: d('2026-01-02T00:00:00Z') }), job({ id: 'y', checkedInAt: d('2026-01-01T00:00:00Z') })];
    const copy = rows.map((r) => ({ ...r }));
    groupWorkshopVisits(rows);
    expect(rows).toEqual(copy);
  });
});
