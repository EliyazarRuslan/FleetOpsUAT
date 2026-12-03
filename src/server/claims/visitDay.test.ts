import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ sql: { VarChar: () => 'VarChar', NVarChar: () => 'NVarChar' } }));

import { collectDayVisits, evaluateVisit, likePattern, visitPaidAt } from './visitDay';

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

describe('Same Trip — linked jobs pay and count once', () => {
  const pair = (seq: number, completedAt: string, extra: Record<string, unknown> = {}) => ({
    seq, workshop: 'W', scope: 'S', ccrEmail: WHO.email, completed: true, completedAt, startedAt: completedAt, ...extra,
  });
  const linked = (id: string, at: string, trip: string | null = 'T1') => ({ ...job(id, [pair(1, at)]), same_trip_id: trip });

  it('marks the later visit of a linked trip as sameTrip, the first leads', () => {
    const visits = collectDayVisits([linked('OPEN', t('10:00')), linked('CLOSE', t('10:30'))], WHO, DAY);
    expect(visits.map((v) => [v.jobId, v.tripId, v.sameTrip])).toEqual([
      ['OPEN', 'T1', false],
      ['CLOSE', 'T1', true],
    ]);
  });

  it('does not inflate the Job number of a later unlinked visit', () => {
    const visits = collectDayVisits([
      linked('OPEN', t('10:00')), linked('CLOSE', t('10:30')), job('NEXT', [pair(1, t('11:00'))]),
    ], WHO, DAY);
    expect(evaluateVisit(visits, { jobId: 'NEXT', seq: 1, startedAt: null }, 'COMPLETED').ordinal).toBe(2);
    expect(evaluateVisit(visits, { jobId: 'Z', seq: 1, startedAt: null }, 'COMPLETED').ordinal).toBe(3);
  });

  it('a follower shows the leader\'s Job number and is flagged sameTrip', () => {
    const visits = collectDayVisits([
      job('PRE', [pair(1, t('09:00'))]), linked('OPEN', t('10:00')), linked('CLOSE', t('10:30')),
    ], WHO, DAY);
    expect(evaluateVisit(visits, { jobId: 'CLOSE', seq: 1, startedAt: t('10:20') }, 'COMPLETED'))
      .toEqual({ ordinal: 2, startedAt: t('10:20'), outcome: 'COMPLETED', sameTrip: true });
    expect(evaluateVisit(visits, { jobId: 'OPEN', seq: 1, startedAt: null }, 'COMPLETED').sameTrip).toBeUndefined();
  });

  it('a not-yet-recorded visit follows an already-recorded visit of its trip', () => {
    const visits = collectDayVisits([linked('OPEN', t('10:00'))], WHO, DAY);
    expect(evaluateVisit(visits, { jobId: 'CLOSE', seq: 1, startedAt: null, tripId: 'T1' }, 'COMPLETED'))
      .toEqual({ ordinal: 1, startedAt: null, outcome: 'COMPLETED', sameTrip: true });
    expect(evaluateVisit(visits, { jobId: 'CLOSE', seq: 1, startedAt: null, tripId: 'T2' }, 'COMPLETED').sameTrip).toBeUndefined();
    expect(evaluateVisit(visits, { jobId: 'CLOSE', seq: 1, startedAt: null, tripId: null }, 'COMPLETED').ordinal).toBe(2);
  });

  it('different CCRs never follow each other', () => {
    const other = { ...job('CLOSE', [{ ...pair(1, t('10:30')), ccrEmail: 'x@goldbellcorp.com', ccr: 'X' }]), same_trip_id: 'T1' };
    const a = collectDayVisits([linked('OPEN', t('10:00')), other], WHO, DAY);
    expect(a.map((v) => v.sameTrip)).toEqual([false]);
    const b = collectDayVisits([linked('OPEN', t('10:00')), other], { email: 'x@goldbellcorp.com', name: 'X' }, DAY);
    expect(b.map((v) => v.sameTrip)).toEqual([false]);
  });

  it('different days never follow each other', () => {
    const d1 = collectDayVisits([linked('OPEN', t('10:00')), linked('CLOSE', t('10:30', 28))], WHO, DAY);
    expect(d1.map((v) => [v.jobId, v.sameTrip])).toEqual([['OPEN', false]]);
  });

  it('a failed first visit leads; the later completed one is sameTrip', () => {
    const failed = { ...job('OPEN', [{ seq: 1, workshop: 'W', scope: 'S', unsuccessful: true, failures: [{ ccr: WHO.name, ccrEmail: WHO.email, at: t('10:00') }] }]), same_trip_id: 'T1' };
    const visits = collectDayVisits([failed, linked('CLOSE', t('10:30'))], WHO, DAY);
    expect(visits.map((v) => [v.jobId, v.outcome, v.sameTrip])).toEqual([
      ['OPEN', 'FAILED', false],
      ['CLOSE', 'COMPLETED', true],
    ]);
  });

  it('an early visit never leads nor follows', () => {
    const earlyJob = { ...linked('E', t('08:45')), early_job: true, detail_id: 'CD-1', time_slot: 'MORNING' };
    const visits = collectDayVisits([earlyJob, linked('B', t('10:00'))], WHO, DAY);
    expect(visits.map((v) => [v.jobId, v.early, v.sameTrip])).toEqual([['E', true, false], ['B', false, false]]);
  });

  it('unlinked jobs carry no trip and stay unchanged', () => {
    const visits = collectDayVisits([job('A', [pair(1, t('10:00'))])], WHO, DAY);
    expect(visits[0].tripId).toBeNull();
    expect(visits[0].sameTrip).toBe(false);
  });
});

describe('loadDayVisits — column guard', () => {
  const run = async (enabled: boolean) => {
    vi.resetModules();
    const { __resetSameTripCache } = await import('@/server/sameTrip/schema');
    __resetSameTripCache();
    const { loadDayVisits: load } = await import('./visitDay');
    const queries: string[] = [];
    const p = {
      request: () => ({
        input() { return this; },
        query: async (q: string) => {
          queries.push(q);
          return /COL_LENGTH\('fc_detailing_jobs', 'same_trip_id'\)/.test(q) ? { recordset: [{ ready: enabled ? 1 : 0 }] } : { recordset: [] };
        },
      }),
    };
    await load(p as never, WHO, DAY);
    return queries.find((q) => /FROM fc_detailing_jobs\s+WHERE updated_at/.test(q)) ?? '';
  };
  it('selects same_trip_id only when the column exists', async () => {
    expect(await run(true)).toMatch(/,\s*same_trip_id,/);
    const off = await run(false);
    expect(off).toContain('CAST(NULL AS NVARCHAR(100)) AS same_trip_id');
  });
});

describe('Same Trip runs', () => {
  const failure = (id: string, at: string, trip = 'T1') => ({
    ...job(id, [{ seq: 1, workshop: 'W', scope: 'S', unsuccessful: true, failures: [{ ccr: WHO.name, ccrEmail: WHO.email, at }] }]), same_trip_id: trip,
  });

  it('a failed exchange pays once; the same-day retry is a new trip that leads', () => {
    const aPairs = [
      { seq: 1, workshop: 'W', scope: 'S', unsuccessful: false, failures: [{ ccr: WHO.name, ccrEmail: WHO.email, at: t('10:00') }], ccrEmail: WHO.email, completed: true, completedAt: t('15:00'), startedAt: t('14:00') },
    ];
    const jobA = { id: 'A', same_trip_id: 'T1', workshop_scopes: JSON.stringify(aPairs) };
    const jobB = { id: 'B', same_trip_id: 'T1', workshop_scopes: JSON.stringify([
      { seq: 1, workshop: 'W', scope: 'S', ccrEmail: WHO.email, failures: [{ ccr: WHO.name, ccrEmail: WHO.email, at: t('10:05') }], completed: true, completedAt: t('15:10'), startedAt: t('15:05') },
    ]) };
    const visits = collectDayVisits([jobA, jobB], WHO, DAY);
    expect(visits.map((v) => [v.jobId, v.outcome, v.sameTrip])).toEqual([
      ['A', 'FAILED', false],
      ['B', 'FAILED', true],
      ['A', 'COMPLETED', false],
      ['B', 'COMPLETED', true],
    ]);
    // Followers show their run leader's Job number; the retry counts as Job 2.
    const ord = (jobId: string, o: 'FAILED' | 'COMPLETED') => evaluateVisit(visits, { jobId, seq: 1, startedAt: null }, o);
    expect(ord('A', 'FAILED').ordinal).toBe(1);
    expect(ord('B', 'FAILED')).toMatchObject({ ordinal: 1, sameTrip: true });
    expect(ord('A', 'COMPLETED').ordinal).toBe(2);
    expect(ord('B', 'COMPLETED')).toMatchObject({ ordinal: 2, sameTrip: true });
    expect(evaluateVisit(visits, { jobId: 'Z', seq: 1, startedAt: null }, 'COMPLETED').ordinal).toBe(3);
  });

  it('a linked job\'s own multi-visit re-attempt leads a new run', () => {
    const j = { id: 'A', same_trip_id: 'T1', workshop_scopes: JSON.stringify([
      { seq: 1, workshop: 'W', scope: 'S', ccrEmail: WHO.email, completed: true, completedAt: t('10:00') },
      { seq: 2, workshop: 'W', scope: 'S', ccrEmail: WHO.email, completed: true, completedAt: t('15:00') },
    ]) };
    expect(collectDayVisits([j], WHO, DAY).map((v) => v.sameTrip)).toEqual([false, false]);
  });

  it('a not-yet-recorded visit joins the current run unless its job is already in it', () => {
    const visits = collectDayVisits([failure('A', t('10:00'))], WHO, DAY);
    expect(evaluateVisit(visits, { jobId: 'B', seq: 1, startedAt: null, tripId: 'T1' }, 'COMPLETED'))
      .toMatchObject({ ordinal: 1, sameTrip: true });
    const retry = evaluateVisit(visits, { jobId: 'A', seq: 2, startedAt: null, tripId: 'T1' }, 'COMPLETED');
    expect(retry.sameTrip).toBeUndefined();
    expect(retry.ordinal).toBe(2);
  });
});

describe('evaluateVisit — a pair failing twice the same day (M-1)', () => {
  const f = (at: string) => ({ ccr: WHO.name, ccrEmail: WHO.email, at });
  const jobA = { id: 'A', same_trip_id: 'T1', workshop_scopes: JSON.stringify([
    { seq: 1, workshop: 'W', scope: 'S', unsuccessful: true, failures: [f(t('10:00'))] },
  ]) };
  const jobB = { id: 'B', same_trip_id: 'T1', workshop_scopes: JSON.stringify([
    { seq: 1, workshop: 'W', scope: 'S', unsuccessful: true, failures: [f(t('10:05')), f(t('15:00'))] },
  ]) };
  const visits = collectDayVisits([jobA, jobB], WHO, DAY);

  it('matches each failure by its own instant: the first follows, the retry leads a new run', () => {
    const first = evaluateVisit(visits, { jobId: 'B', seq: 1, startedAt: null, tripId: 'T1', at: t('10:05') }, 'FAILED');
    const second = evaluateVisit(visits, { jobId: 'B', seq: 1, startedAt: null, tripId: 'T1', at: t('15:00') }, 'FAILED');
    expect(first).toMatchObject({ ordinal: 1, sameTrip: true });
    expect(second.sameTrip).toBeUndefined();
    expect(second.ordinal).toBe(2);
  });
});

describe('evaluateVisit — `at` only applies on a linked job (N-3)', () => {
  it('an unlinked pair failing twice keeps the pre-feature (first failure) match', () => {
    const f = (at: string) => ({ ccr: WHO.name, ccrEmail: WHO.email, at });
    const j = { id: 'B', workshop_scopes: JSON.stringify([
      { seq: 1, workshop: 'W', scope: 'S', unsuccessful: true, failures: [f(t('10:05')), f(t('15:00'))] },
    ]) };
    const visits = collectDayVisits([j], WHO, DAY);
    const second = evaluateVisit(visits, { jobId: 'B', seq: 1, startedAt: null, at: t('15:00') }, 'FAILED');
    const first = evaluateVisit(visits, { jobId: 'B', seq: 1, startedAt: null }, 'FAILED');
    expect(second).toEqual(first);
  });
});

describe('Same Trip — a visit joins its trip from the moment it is paid (final I-1)', () => {
  // Return press: returnedAt + incentiveClaimedAt stamped, auto-claim paid, pair NOT completed yet.
  const returned = (id: string, at: string, trip: string | null = 'T1', extra: Record<string, unknown> = {}) => ({
    ...job(id, [{ seq: 1, workshop: 'W', scope: 'S', ccrEmail: WHO.email, collectedAt: at, returnedAt: at, incentiveClaimedAt: at, ...extra }]),
    same_trip_id: trip,
  });
  // Completed Job press: completedAt + incentiveClaimedAt (scope-completed stamps both).
  const completed = (id: string, at: string, trip: string | null = 'T1', extra: Record<string, unknown> = {}) => ({
    ...job(id, [{ seq: 1, workshop: 'W', scope: 'S', ccrEmail: WHO.email, completed: true, completedAt: at, incentiveClaimedAt: at, ...extra }]),
    same_trip_id: trip,
  });

  it('Return on the actual car at 10:00, interim Completed at 10:15 → the interim follows', () => {
    const visits = collectDayVisits([returned('X', t('10:00')), completed('Y', t('10:15'))], WHO, DAY);
    expect(visits.map((v) => [v.jobId, v.outcome, v.at, v.sameTrip])).toEqual([
      ['X', 'COMPLETED', t('10:00'), false],
      ['Y', 'COMPLETED', t('10:15'), true],
    ]);
    expect(evaluateVisit(visits, { jobId: 'Y', seq: 1, startedAt: null, tripId: 'T1' }, 'COMPLETED').sameTrip).toBe(true);
    expect(evaluateVisit(visits, { jobId: 'X', seq: 1, startedAt: null, tripId: 'T1' }, 'COMPLETED').sameTrip).toBeUndefined();
  });

  it('a Back-To-Back confirm (returnedAt + incentiveClaimedAt, not completed) leads like a Return', () => {
    const b2b = returned('X', t('10:00'), 'T1', { backToBackId: 7 });
    const visits = collectDayVisits([b2b, completed('Y', t('10:20'))], WHO, DAY);
    expect(visits.map((v) => [v.jobId, v.sameTrip])).toEqual([['X', false], ['Y', true]]);
  });

  it('a not-yet-paid visit joins the run a Return press already led', () => {
    const visits = collectDayVisits([returned('X', t('10:00'))], WHO, DAY);
    expect(evaluateVisit(visits, { jobId: 'Y', seq: 1, startedAt: null, tripId: 'T1' }, 'COMPLETED'))
      .toMatchObject({ ordinal: 1, sameTrip: true });
  });

  it('orders by the paid instant: Return 10:00 then Completed Job 10:30 still leads a 10:15 visit', () => {
    const x = returned('X', t('10:00'), 'T1', { completed: true, completedAt: t('10:30') });
    const visits = collectDayVisits([x, completed('Y', t('10:15'))], WHO, DAY);
    expect(visits.map((v) => [v.jobId, v.at, v.sameTrip])).toEqual([
      ['X', t('10:00'), false],
      ['Y', t('10:15'), true],
    ]);
  });

  it('a visit paid on an earlier day is not re-counted on the day it is completed', () => {
    const x = returned('X', t('18:00', 28), 'T1', { completed: true, completedAt: t('09:00') });
    expect(collectDayVisits([x], WHO, DAY)).toEqual([]);
    expect(collectDayVisits([x], WHO, '2026-09-28').map((v) => v.at)).toEqual([t('18:00', 28)]);
  });

  it('an unsuccessful pair is never a paid visit', () => {
    expect(collectDayVisits([returned('X', t('10:00'), 'T1', { unsuccessful: true })], WHO, DAY)).toEqual([]);
  });

  it('unlinked jobs are unchanged: a Return-only pair is not a visit, a completed one keeps completedAt', () => {
    expect(collectDayVisits([returned('X', t('10:00'), null)], WHO, DAY)).toEqual([]);
    const y = completed('Y', t('10:15'), null, { incentiveClaimedAt: t('10:00') });
    expect(collectDayVisits([y], WHO, DAY).map((v) => v.at)).toEqual([t('10:15')]);
  });
});

describe('visitPaidAt', () => {
  it('is the claim instant, else the Return, else Completed Job', () => {
    expect(visitPaidAt({ workshop: 'W', scope: 'S', incentiveClaimedAt: 'a', returnedAt: 'b', completedAt: 'c' })).toBe('a');
    expect(visitPaidAt({ workshop: 'W', scope: 'S', returnedAt: 'b', completedAt: 'c' })).toBe('b');
    expect(visitPaidAt({ workshop: 'W', scope: 'S', completed: true, completedAt: 'c' })).toBe('c');
    expect(visitPaidAt({ workshop: 'W', scope: 'S' })).toBeNull();
  });
});
