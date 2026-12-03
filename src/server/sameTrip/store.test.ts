import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({
  sql: { VarChar: () => 'VarChar', NVarChar: () => 'NVarChar' },
  getReadPool: vi.fn(),
}));

import { __resetSameTripCache } from './schema';
import { SameTripError, linkCandidates, linkJobs, loadTrip, unlinkJob } from './store';

interface Row { id: string; company: string; status: string | null; same_trip_id: string | null }

/** Tiny in-memory fc_detailing_jobs that understands the store's statements. */
function fakeDb(rows: Row[], columnReady = true) {
  const log: { q: string; inputs: Record<string, unknown> }[] = [];
  const db = {
    request: () => {
      const inputs: Record<string, unknown> = {};
      return {
        input(n: string, _t: unknown, v: unknown) { inputs[n] = v; return this; },
        query: async (q: string) => {
          log.push({ q, inputs });
          if (/COL_LENGTH/.test(q)) return { recordset: [{ ready: columnReady ? 1 : 0 }] };
          if (/^\s*UPDATE/.test(q)) {
            const ids = Object.entries(inputs).filter(([k]) => /^id\d+$/.test(k)).map(([, v]) => v);
            for (const r of rows) {
              if (/IN \(@id\d/.test(q) ? ids.includes(r.id) : r.id === inputs.id) {
                r.same_trip_id = /SET same_trip_id = NULL/.test(q) ? null : (inputs.trip as string);
              }
            }
            return { recordset: [], rowsAffected: [1] };
          }
          if (/SELECT id FROM fc_detailing_jobs WITH \(UPDLOCK, HOLDLOCK\)/.test(q)) {
            const trips = Object.entries(inputs).filter(([k]) => /^t\d+$/.test(k)).map(([, v]) => v);
            const hit = rows.filter((r) => r.id === inputs.a || r.id === inputs.b
              || (r.same_trip_id !== null && trips.includes(r.same_trip_id)));
            return { recordset: hit.map((r) => ({ id: r.id })) };
          }
          if (/WHERE id IN \(@a, @b\)/.test(q)) return { recordset: rows.filter((r) => r.id === inputs.a || r.id === inputs.b) };
          if (/WHERE same_trip_id = @trip/.test(q)) return { recordset: rows.filter((r) => r.same_trip_id === inputs.trip).map((r) => ({ id: r.id })) };
          if (/SELECT same_trip_id FROM/.test(q)) return { recordset: rows.filter((r) => r.id === inputs.id).map((r) => ({ same_trip_id: r.same_trip_id })) };
          return { recordset: [] };
        },
      };
    },
  };
  return { db: db as never, log, rows };
}

const row = (id: string, tripId: string | null = null, extra: Partial<Row> = {}): Row =>
  ({ id, company: 'Acme Pte Ltd', status: 'PENDING', same_trip_id: tripId, ...extra });

beforeEach(() => __resetSameTripCache());

describe('linkJobs', () => {
  it('links two unlinked jobs under a freshly minted trip id (never a job id)', async () => {
    const f = fakeDb([row('X'), row('Y')]);
    const r = await linkJobs(f.db, 'X', 'Y');
    expect(r.tripId).toMatch(/^trip_[0-9a-f-]{36}$/);
    expect(f.rows.map((x) => x.same_trip_id)).toEqual([r.tripId, r.tripId]);
    expect(r.jobIds.sort()).toEqual(['X', 'Y']);
  });

  it('does not merge old members when an unlinked job is linked again (review I-2)', async () => {
    const f = fakeDb([row('A'), row('B'), row('C'), row('D'), row('X')]);
    await linkJobs(f.db, 'A', 'B');
    await linkJobs(f.db, 'C', 'B');
    await linkJobs(f.db, 'D', 'B');
    const old = f.rows[1].same_trip_id;
    await unlinkJob(f.db, 'B');
    const r = await linkJobs(f.db, 'X', 'B');
    expect(r.tripId).not.toBe(old);
    expect(r.jobIds.sort()).toEqual(['B', 'X']);
    const by = Object.fromEntries(f.rows.map((x) => [x.id, x.same_trip_id]));
    expect(by.A).toBe(old);
    expect(by.C).toBe(old);
    expect(by.D).toBe(old);
    expect(by.X).toBe(r.tripId);
    expect(by.B).toBe(r.tripId);
  });

  it('merges X\'s group into Y\'s group', async () => {
    const f = fakeDb([row('X', 'TX'), row('X2', 'TX'), row('Y', 'TY')]);
    await linkJobs(f.db, 'X', 'Y');
    expect(f.rows.every((x) => x.same_trip_id === 'TY')).toBe(true);
  });

  it('is a no-op when both are already in the same trip', async () => {
    const f = fakeDb([row('X', 'T'), row('Y', 'T')]);
    const r = await linkJobs(f.db, 'X', 'Y');
    expect(r.tripId).toBe('T');
    expect(f.log.some((l) => /^\s*UPDATE/.test(l.q))).toBe(false);
  });

  it('rejects a fifth job', async () => {
    const f = fakeDb([row('A', 'T'), row('B', 'T'), row('C', 'T'), row('D', 'T'), row('E')]);
    await expect(linkJobs(f.db, 'E', 'A')).rejects.toMatchObject({ code: 'CAP' });
    expect(f.rows.find((x) => x.id === 'E')?.same_trip_id).toBeNull();
  });

  it('allows exactly four', async () => {
    const f = fakeDb([row('A', 'T'), row('B', 'T'), row('C', 'T'), row('E')]);
    await linkJobs(f.db, 'E', 'A');
    expect(f.rows.every((x) => x.same_trip_id === 'T')).toBe(true);
  });

  it.each([
    ['SELF', [row('X')], 'X', 'X'],
    ['NOT_FOUND', [row('X')], 'X', 'Y'],
    ['OTHER_COMPANY', [row('X'), row('Y', null, { company: 'Other Co' })], 'X', 'Y'],
    ['CANCELLED', [row('X'), row('Y', null, { status: 'CANCELLED' })], 'X', 'Y'],
    ['CANCELLED', [row('X'), row('Y', null, { status: ' cancelled ' })], 'X', 'Y'],
    ['OTHER_COMPANY', [row('X', null, { company: '' }), row('Y', null, { company: ' ' })], 'X', 'Y'],
    ['OTHER_COMPANY', [row('X', null, { company: '' }), row('Y', null, { company: '' })], 'X', 'Y'],
  ] as const)('throws %s', async (code, rows, a, b) => {
    const f = fakeDb([...rows]);
    const err = await linkJobs(f.db, a, b).catch((e) => e);
    expect(err).toBeInstanceOf(SameTripError);
    expect(err.code).toBe(code);
  });

  it('compares companies trimmed and case-insensitively', async () => {
    const f = fakeDb([row('X', null, { company: ' ACME pte ltd ' }), row('Y')]);
    await expect(linkJobs(f.db, 'X', 'Y')).resolves.toMatchObject({ jobIds: expect.arrayContaining(['X', 'Y']) });
  });

  it('member lock: no NULL trip params — two unlinked jobs lock by id only (final review 7)', async () => {
    const f = fakeDb([row('X'), row('Y')]);
    await linkJobs(f.db, 'X', 'Y');
    const lock = f.log.find((l) => /SELECT id FROM fc_detailing_jobs WITH \(UPDLOCK, HOLDLOCK\)/.test(l.q));
    expect(lock?.q).not.toMatch(/same_trip_id/);
    expect(Object.keys(lock?.inputs ?? {}).sort()).toEqual(['a', 'b']);
  });

  it('member lock: only the non-null trip ids are bound', async () => {
    const f = fakeDb([row('X'), row('Y', 'T'), row('Z', 'T')]);
    const r = await linkJobs(f.db, 'X', 'Y');
    const lock = f.log.find((l) => /SELECT id FROM fc_detailing_jobs WITH \(UPDLOCK, HOLDLOCK\)/.test(l.q));
    expect(lock?.q).toMatch(/OR same_trip_id IN \(@t0\)/);
    expect(lock?.inputs).toEqual({ a: 'X', b: 'Y', t0: 'T' });
    expect(r.jobIds.sort()).toEqual(['X', 'Y', 'Z']);
    expect(Object.values(lock?.inputs ?? {})).not.toContain(null);
  });

  it('member lock: both linked to different trips binds both ids', async () => {
    const f = fakeDb([row('X', 'T1'), row('W', 'T1'), row('Y', 'T2')]);
    const r = await linkJobs(f.db, 'X', 'Y');
    const lock = f.log.find((l) => /SELECT id FROM fc_detailing_jobs WITH \(UPDLOCK, HOLDLOCK\)/.test(l.q));
    expect(lock?.inputs).toEqual({ a: 'X', b: 'Y', t0: 'T1', t1: 'T2' });
    expect(r.jobIds.sort()).toEqual(['W', 'X', 'Y']);
  });

  it('never interpolates ids into SQL (all parameterised)', async () => {
    const f = fakeDb([row("X'; DROP TABLE t;--"), row('Y')]);
    await linkJobs(f.db, "X'; DROP TABLE t;--", 'Y');
    for (const l of f.log) expect(l.q).not.toContain('DROP TABLE');
  });
});

describe('unlinkJob', () => {
  it('clears one member of a three-member trip and keeps the rest', async () => {
    const f = fakeDb([row('A', 'T'), row('B', 'T'), row('C', 'T')]);
    await unlinkJob(f.db, 'A');
    expect(f.rows.map((x) => x.same_trip_id)).toEqual([null, 'T', 'T']);
  });

  it('clears both when only two members were linked', async () => {
    const f = fakeDb([row('A', 'T'), row('B', 'T')]);
    const r = await unlinkJob(f.db, 'A');
    expect(f.rows.map((x) => x.same_trip_id)).toEqual([null, null]);
    expect(r.cleared.sort()).toEqual(['A', 'B']);
  });

  it('does nothing for an unlinked job', async () => {
    const f = fakeDb([row('A')]);
    expect((await unlinkJob(f.db, 'A')).cleared).toEqual([]);
  });
});

describe('column guard + reads', () => {
  it('link/unlink throw UNAVAILABLE when the column does not exist', async () => {
    const f = fakeDb([row('A'), row('B')], false);
    await expect(linkJobs(f.db, 'A', 'B')).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(unlinkJob(f.db, 'A')).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('loadTrip maps the trip and its jobs', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ recordset: [{ ready: 1 }] })
      .mockResolvedValueOnce({ recordset: [
        { id: 'A', vehicle_number: 'SBA1', job_scope: 'Open Rental', status: 'PENDING', job_date: '2026-12-01', ccr: 'Ravi', same_trip_id: 'trip_1' },
        { id: 'B', vehicle_number: 'SBB2', job_scope: 'Close Rental', status: 'COMPLETED', job_date: '2026-12-01', ccr: null, same_trip_id: 'trip_1' },
      ] });
    const t = await loadTrip({ request: () => ({ input() { return this; }, query }) } as never, 'A');
    expect(t).toEqual({ tripId: 'trip_1', jobs: [
      { id: 'A', vehicleNumber: 'SBA1', jobScope: 'Open Rental', status: 'PENDING', date: '2026-12-01', ccr: 'Ravi' },
      { id: 'B', vehicleNumber: 'SBB2', jobScope: 'Close Rental', status: 'COMPLETED', date: '2026-12-01', ccr: null },
    ] });
  });

  it('loadTrip is null for an unlinked job', async () => {
    const query = vi.fn().mockResolvedValueOnce({ recordset: [{ ready: 1 }] }).mockResolvedValueOnce({ recordset: [] });
    expect(await loadTrip({ request: () => ({ input() { return this; }, query }) } as never, 'A')).toBeNull();
  });

  it('linkCandidates maps rows', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ recordset: [{ ready: 1 }] })
      .mockResolvedValueOnce({ recordset: [
        { id: 'C', vehicle_number: 'SBC3', job_scope: 'Close Rental', status: null, job_date: '2026-12-02', ccr: 'Ravi', company: 'Acme', same_trip_id: null, vehicle_model: 'Camry', time_slot: '0930' },
      ] });
    const out = await linkCandidates({ request: () => ({ input() { return this; }, query }) } as never, 'A');
    expect(out).toEqual([{ id: 'C', vehicleNumber: 'SBC3', jobScope: 'Close Rental', status: null, date: '2026-12-02', ccr: 'Ravi', company: 'Acme', sameTripId: null, model: 'Camry', timeSlot: '0930' }]);
    expect(query.mock.calls[1][0]).toMatch(/c\.vehicle_model/);
    expect(query.mock.calls[1][0]).toMatch(/c\.time_slot/);
  });

  it('loadTrip is null when the column does not exist', async () => {
    const f = fakeDb([row('A', 'T')], false);
    expect(await loadTrip(f.db, 'A')).toBeNull();
  });

  it('linkCandidates is empty when the column does not exist', async () => {
    const f = fakeDb([row('A')], false);
    expect(await linkCandidates(f.db, 'A')).toEqual([]);
  });

  it('linkCandidates parameterises the plate search with an escaped LIKE and caps at 20', async () => {
    const f = fakeDb([row('A')]);
    await linkCandidates(f.db, 'A', 'SB_%1');
    const q = f.log.find((l) => /TOP 20/.test(l.q));
    expect(q?.inputs.q).toBe('%SB\\_\\%1%');
    expect(q?.q).toMatch(/ESCAPE/);
    expect(q?.q).toMatch(/CANCELLED/);
    expect(q?.q).toMatch(/DATEADD\(day, -7/);
  });
});
