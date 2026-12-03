import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ sql: { VarChar: () => 'VarChar', NVarChar: () => 'NVarChar' } }));

import { currentVisitOf, resolveVisitEligibility } from './visitEligibility';
import { resetEarlyJobSchemaCache } from './earlyJobStore';
import { __resetSameTripCache } from '@/server/sameTrip/schema';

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

describe('resolveVisitEligibility with an explicit visit', () => {
  const DAY = '2026-10-10';
  const early = { seq: 1, workshop: 'W', scope: 'S', ccrEmail: WHO.email, startedAt: '2026-10-10T00:20:00Z', completed: true, completedAt: '2026-10-10T01:00:00Z' };
  const todayPair = (n: number) => ({ id: `t${n}`, workshop_scopes: JSON.stringify([{ seq: 1, workshop: 'W', scope: 'S', ccrEmail: WHO.email, completed: true, completedAt: new Date().toISOString(), startedAt: new Date().toISOString() }]) });

  function pool(jobScopes: unknown[], dayJobs: { id: string; workshop_scopes: string }[]) {
    const inputs: Record<string, unknown>[] = [];
    const queries: string[] = [];
    const p = {
      request: () => {
        const bound: Record<string, unknown> = {};
        inputs.push(bound);
        return {
          input(n: string, _t: unknown, v: unknown) { bound[n] = v; return this; },
          query: async (q: string) => {
            queries.push(q);
            return /attended_at/.test(q)
              ? { recordset: [{ workshop_scopes: JSON.stringify(jobScopes), attended_at: null }] }
              : { recordset: dayJobs };
          },
        };
      },
    };
    return { p: p as never, inputs, queries };
  }

  it('counts the early visit among ITS day, not today (a later-day untag never lands a $40 on it)', async () => {
    const day = [{ id: 'job-1', workshop_scopes: JSON.stringify([early]) }, ...[1, 2, 3, 4, 5, 6].map(todayPair)];
    const { p, inputs } = pool([early], day);
    const r = await resolveVisitEligibility(p, 'job-1', WHO, 'COMPLETED', { seq: 1, startedAt: early.startedAt, dayIso: DAY });
    expect(r.facts.ordinal).toBe(1);
    expect(r.allowed).toBeNull();
    expect(inputs.some((i) => i.day === DAY)).toBe(true);
  });

  it('evaluates the given pair when the CCR holds two on the job, not their latest', async () => {
    const later = { ...early, seq: 2, completedAt: '2026-10-10T05:00:00Z', startedAt: '2026-10-10T04:00:00Z' };
    const day = [{ id: 'job-1', workshop_scopes: JSON.stringify([early, later]) }];
    const { p } = pool([early, later], day);
    const given = await resolveVisitEligibility(p, 'job-1', WHO, 'COMPLETED', { seq: 1, startedAt: early.startedAt, dayIso: DAY });
    expect(given.facts.ordinal).toBe(1);
  });

  it('existing callers still read the job pairs and evaluate today', async () => {
    const { p, queries } = pool([early], []);
    await resolveVisitEligibility(p, 'job-1', WHO);
    expect(queries.some((q) => /attended_at/.test(q))).toBe(true);
  });
});

describe('resolveVisitEligibility — Job 0', () => {
  afterEach(() => resetEarlyJobSchemaCache());

  const now = new Date().toISOString();
  const pair = (seq: number, extra: Record<string, unknown> = {}) =>
    ({ seq, workshop: 'W', scope: 'S', ccrEmail: WHO.email, startedAt: now, ...extra });

  function pool(job: Record<string, unknown>, dayJobs: Record<string, unknown>[]) {
    return {
      request: () => ({
        input() { return this; },
        query: async (q: string) => {
          if (/COL_LENGTH/.test(q)) return { recordset: [{ ready: 1 }] };
          if (/attended_at/.test(q)) return { recordset: [job] };
          return { recordset: dayJobs };
        },
      }),
    } as never;
  }

  it('the open early visit of a tagged job is Job 0 and earns no visit tier', async () => {
    const job = { id: 'E', workshop_scopes: JSON.stringify([pair(1)]), attended_at: null, early_job: true, detail_id: 'CD-1', time_slot: 'MORNING' };
    const r = await resolveVisitEligibility(pool(job, [job]), 'E', WHO);
    expect(r.facts.ordinal).toBe(0);
    expect(r.allowed).toBeNull();
  });

  it('a visit after a done early visit counts from Job 1', async () => {
    const early = { id: 'E', workshop_scopes: JSON.stringify([pair(1, { completed: true, completedAt: now })]), early_job: true, detail_id: 'CD-1', time_slot: 'MORNING' };
    const job = { id: 'A', workshop_scopes: JSON.stringify([pair(1)]), attended_at: null, early_job: false, detail_id: 'CD-2', time_slot: 'MORNING' };
    const r = await resolveVisitEligibility(pool(job, [early, job]), 'A', WHO);
    expect(r.facts.ordinal).toBe(1);
  });
});

describe('resolveVisitEligibility — Same Trip', () => {
  beforeEach(() => __resetSameTripCache());
  const now = new Date().toISOString();
  const pair = (seq: number, extra: Record<string, unknown> = {}) =>
    ({ seq, workshop: 'W', scope: 'S', ccrEmail: WHO.email, startedAt: now, ...extra });

  function pool(enabled: boolean, job: Record<string, unknown>, dayJobs: Record<string, unknown>[]) {
    const queries: string[] = [];
    const p = {
      request: () => ({
        input() { return this; },
        query: async (q: string) => {
          queries.push(q);
          if (/COL_LENGTH\('fc_detailing_jobs', 'same_trip_id'\)/.test(q)) return { recordset: [{ ready: enabled ? 1 : 0 }] };
          if (/COL_LENGTH/.test(q)) return { recordset: [{ ready: 0 }] };
          // Without the column the real SELECT yields NULL for it.
          const nullTrip = (r: Record<string, unknown>) => (enabled ? r : { ...r, same_trip_id: null });
          if (/attended_at/.test(q)) return { recordset: [nullTrip(job)] };
          return { recordset: dayJobs.map(nullTrip) };
        },
      }),
    } as never;
    return { p, queries };
  }
  const leader = { id: 'OPEN', same_trip_id: 'T1', workshop_scopes: JSON.stringify([pair(1, { completed: true, completedAt: now })]) };
  const follower = { id: 'CLOSE', same_trip_id: 'T1', attended_at: null, workshop_scopes: JSON.stringify([pair(1)]) };

  it('the second job of a linked trip is sameTrip: no tier, trip reason', async () => {
    const { p } = pool(true, follower, [leader, follower]);
    const r = await resolveVisitEligibility(p, 'CLOSE', WHO);
    expect(r.facts.sameTrip).toBe(true);
    expect(r.allowed).toBeNull();
    expect(r.reason).toBe('Same trip as another job — the trip pays once.');
  });

  it('is unchanged when the column does not exist yet', async () => {
    const { p, queries } = pool(false, follower, [leader, follower]);
    const r = await resolveVisitEligibility(p, 'CLOSE', WHO);
    expect(r.facts.sameTrip).toBeUndefined();
    expect(r.facts.ordinal).toBe(2);
    expect(queries.find((q) => /attended_at/.test(q))).toContain('CAST(NULL AS NVARCHAR(100)) AS same_trip_id');
  });

  it('explicit-visit path carries the job\'s trip: a later job of the trip is sameTrip', async () => {
    const day = '2026-12-03';
    const lead = { id: 'OPEN', same_trip_id: 'T1', workshop_scopes: JSON.stringify([pair(1, { completed: true, completedAt: '2026-12-03T02:00:00Z' })]) };
    const queries: string[] = [];
    const p = {
      request: () => ({
        input() { return this; },
        query: async (q: string) => {
          queries.push(q);
          if (/COL_LENGTH\('fc_detailing_jobs', 'same_trip_id'\)/.test(q)) return { recordset: [{ ready: 1 }] };
          if (/COL_LENGTH/.test(q)) return { recordset: [{ ready: 0 }] };
          if (/^\s*SELECT same_trip_id FROM/.test(q)) return { recordset: [{ same_trip_id: 'T1' }] };
          return { recordset: [lead] };
        },
      }),
    } as never;
    const r = await resolveVisitEligibility(p, 'CLOSE', WHO, 'COMPLETED', { seq: 1, startedAt: now, dayIso: day });
    expect(r.facts).toMatchObject({ ordinal: 1, sameTrip: true });
    expect(r.allowed).toBeNull();
    expect(queries.some((q) => /^\s*SELECT same_trip_id FROM/.test(q))).toBe(true);
  });
});
