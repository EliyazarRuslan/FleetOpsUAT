import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ sql: { VarChar: () => 'VarChar', NVarChar: () => 'NVarChar' } }));

import { collectDayVisits, evaluateVisit, likePattern } from './visitDay';

const WHO = { email: 'ravi@goldbellcorp.com', name: 'Ravi Kumar' };
const DAY = '2026-09-29';
// SGT wall time on DAY → ISO (UTC+8).
const t = (hhmm: string, day = 29) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(2026, 8, day, h - 8, m)).toISOString();
};

const job = (id: string, pairs: unknown[]) => ({ id, workshop_scopes: JSON.stringify(pairs) });

describe('collectDayVisits', () => {
  it('orders completed and failed visits of the SGT day by time', () => {
    const visits = collectDayVisits([
      job('A', [
        { seq: 1, workshop: 'W', scope: 'S', ccrEmail: 'Ravi@goldbellcorp.com', ccr: 'Ravi Kumar', completed: true, completedAt: t('11:00'), startedAt: t('10:00') },
        { seq: 2, workshop: 'W', scope: 'S', unsuccessful: true, failures: [{ ccr: 'Ravi Kumar', ccrEmail: 'ravi@goldbellcorp.com', at: t('08:30'), startedAt: t('07:50') }] },
      ]),
      job('B', [
        // Legacy pair without email — matched by name.
        { seq: 1, workshop: 'W', scope: 'S', ccr: 'ravi kumar', completed: true, completedAt: t('09:45') },
      ]),
    ], WHO, DAY);
    expect(visits.map((v) => [v.jobId, v.seq, v.outcome])).toEqual([
      ['A', 2, 'FAILED'],
      ['B', 1, 'COMPLETED'],
      ['A', 1, 'COMPLETED'],
    ]);
    expect(visits[0].startedAt).toBe(t('07:50'));
  });

  it('ignores other CCRs, other days, open visits and unsuccessful pairs', () => {
    const visits = collectDayVisits([
      job('A', [
        { seq: 1, workshop: 'W', scope: 'S', ccrEmail: 'someone@goldbellcorp.com', completed: true, completedAt: t('11:00') },
        { seq: 2, workshop: 'W', scope: 'S', ccrEmail: WHO.email, completed: true, completedAt: t('11:00', 28) },
        { seq: 3, workshop: 'W', scope: 'S', ccrEmail: WHO.email, startedAt: t('08:00') },
        { seq: 4, workshop: 'W', scope: 'S', ccrEmail: WHO.email, completed: true, unsuccessful: true, completedAt: t('12:00') },
        { seq: 5, workshop: 'W', scope: 'S', failures: [{ ccr: 'Someone Else', at: t('12:00') }] },
      ]),
    ], WHO, DAY);
    expect(visits).toEqual([]);
  });

  it('tolerates malformed scope JSON', () => {
    expect(collectDayVisits([{ id: 'X', workshop_scopes: '{not json' }], WHO, DAY)).toEqual([]);
  });
});

describe('evaluateVisit', () => {
  const visits = collectDayVisits([
    job('A', [1, 2, 3, 4].map((seq) => ({
      seq, workshop: 'W', scope: 'S', ccrEmail: WHO.email, completed: true, completedAt: t(`1${seq}:00`),
    }))),
  ], WHO, DAY);

  it('places a not-yet-completed visit after every visit already done today', () => {
    expect(evaluateVisit(visits, { jobId: 'Z', seq: 1, startedAt: t('17:00') }, 'COMPLETED'))
      .toEqual({ ordinal: 5, startedAt: t('17:00'), outcome: 'COMPLETED' });
  });

  it('uses the position of a visit already completed today', () => {
    expect(evaluateVisit(visits, { jobId: 'A', seq: 2, startedAt: null }, 'COMPLETED').ordinal).toBe(2);
  });
});

describe('Job 0 — Early Job visit', () => {
  // Job E is tagged Early Job; its first pair (seq 1) is the early visit.
  const early = { ...job('E', [
    { seq: 1, workshop: 'W', scope: 'S', ccrEmail: WHO.email, completed: true, completedAt: t('08:45'), startedAt: t('08:10') },
  ]), early_job: true, detail_id: 'CD-1', time_slot: 'MORNING' };
  const later = job('A', [1, 2, 3, 4].map((seq) => ({
    seq, workshop: 'W', scope: 'S', ccrEmail: WHO.email, completed: true, completedAt: t(`1${seq}:00`),
  })));

  it('marks the early visit and skips it in the Job count', () => {
    const visits = collectDayVisits([early, later], WHO, DAY);
    expect(visits.map((v) => v.early)).toEqual([true, false, false, false, false]);
    expect(evaluateVisit(visits, { jobId: 'E', seq: 1, startedAt: null }, 'COMPLETED').ordinal).toBe(0);
    expect(evaluateVisit(visits, { jobId: 'A', seq: 1, startedAt: null }, 'COMPLETED').ordinal).toBe(1);
    // Job 0 + 4 visits done: the next one is Job 5, not visit 6.
    expect(evaluateVisit(visits, { jobId: 'Z', seq: 1, startedAt: null }, 'COMPLETED').ordinal).toBe(5);
  });

  it('counts the same visit normally once the job is not tagged', () => {
    const visits = collectDayVisits([{ ...early, early_job: false }, later], WHO, DAY);
    expect(evaluateVisit(visits, { jobId: 'Z', seq: 1, startedAt: null }, 'COMPLETED').ordinal).toBe(6);
  });

  it('honours an explicit early override (Traffic untag / re-tag in flight)', () => {
    const visits = collectDayVisits([early, later], WHO, DAY);
    expect(evaluateVisit(visits, { jobId: 'E', seq: 1, startedAt: null, early: false }, 'COMPLETED').ordinal).toBe(1);
    expect(evaluateVisit(visits, { jobId: 'Z', seq: 1, startedAt: null, early: true }, 'COMPLETED').ordinal).toBe(0);
  });

  it('on a recovery job the early visit is the second pair (the first is the SRT)', () => {
    const recovery = { ...job('R', [
      { seq: 1, workshop: 'W', scope: 'S', ccrEmail: WHO.email, completed: true, completedAt: t('08:00') },
      { seq: 2, workshop: 'W', scope: 'S', ccrEmail: WHO.email, completed: true, completedAt: t('09:00') },
    ]), early_job: 1, detail_id: 'CRSR-1', time_slot: null };
    expect(collectDayVisits([recovery], WHO, DAY).map((v) => [v.seq, v.early])).toEqual([[1, false], [2, true]]);
  });
});

describe('likePattern', () => {
  it('escapes LIKE wildcards', () => {
    expect(likePattern('a_b%c[d')).toBe('%a\\_b\\%c\\[d%');
  });
});

describe('collectDayVisits — name-only claimant (runner link)', () => {
  it('matches by name when the claimant has no email', () => {
    const visits = collectDayVisits([job('A', [
      { seq: 1, workshop: 'W', scope: 'S', ccrEmail: 'ravi@goldbellcorp.com', ccr: 'Ravi Kumar', completed: true, completedAt: t('11:00') },
    ])], { email: '', name: 'Ravi Kumar' }, DAY);
    expect(visits).toHaveLength(1);
  });
});
