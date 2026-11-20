import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const m = vi.hoisted(() => ({
  query: vi.fn(),
  input: vi.fn(),
  getReadPool: vi.fn(),
  getPool: vi.fn(),
  state: vi.fn(),
}));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: { NVarChar: () => 'nvarchar', Int: 'int' },
}));
vi.mock('./syncState', () => ({
  SYNC_SOURCE: { sync: 's', status: 'maximo-wo-status', reconcile: 'r' },
  readMaximoSyncState: m.state,
}));

import { loadMaximoSyncSummary } from './summary';
import { HOLD_CODES, HOLD_REASON } from '@/lib/maximo/types';

const T = new Date('2026-11-20T09:30:00.000Z');
let counts: unknown[];
let problems: unknown[];
let recent: unknown[];

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('MAXIMO_SYNC_MODE', 'mock');
  vi.stubEnv('MAXIMO_SYNC_START_AT', '2026-11-20');
  vi.stubEnv('MAXIMO_SITE_IDS', 'gbe,SG2');
  vi.stubEnv('MAXIMO_SYNC_PILOT_VENDOR_IDS', 'a,b,c');
  counts = [{ sync_status: 'SYNCED', n: 5 }, { sync_status: 'HELD', n: 2 }];
  problems = [];
  recent = [];
  m.state.mockResolvedValue({ lastStatus: 'OK', lastSyncedAt: T, lastMarker: null });
  m.input.mockReturnThis();
  m.query.mockImplementation(async (text: string) => {
    if (text.includes('GROUP BY')) return { recordset: counts };
    if (text.includes('fc_maximo_sync_log')) return { recordset: recent };
    return { recordset: problems };
  });
  m.getReadPool.mockResolvedValue({ request: () => ({ input: m.input, query: m.query }) });
});
afterEach(() => vi.unstubAllEnvs());

const prob = (over: Record<string, unknown> = {}) => ({
  workshop_job_id: 'J1', plate: 'SGX1A', vendor_name: 'Acme', workshop_name: 'Own', sync_status: 'HELD',
  hold_code: 'ASSET_NOT_FOUND', last_error: 'boom', attempts: 0, since_at: T, wonum: null, ...over,
});

describe('loadMaximoSyncSummary', () => {
  it('reports config, zero-filled counts and the status heartbeat', async () => {
    const s = await loadMaximoSyncSummary();
    expect(s.mode).toBe('mock');
    expect(s.startAt).toBe('2026-11-20T00:00:00');
    expect(s.siteIds).toEqual(['GBE', 'SG2']);
    expect(s.pilotVendorCount).toBe(3);
    expect(s.counts).toEqual({ PENDING: 0, SYNCED: 5, HELD: 2, FAILED: 0 });
    expect(s.lastStatusRead).toEqual({ at: T.toISOString(), status: 'OK' });
    expect(m.state).toHaveBeenCalledWith('maximo-wo-status');
  });

  it('lastStatusRead is nulls when there is no heartbeat row', async () => {
    m.state.mockResolvedValue(null);
    expect((await loadMaximoSyncSummary()).lastStatusRead).toEqual({ at: null, status: null });
  });

  it('uses only the read pool', async () => {
    await loadMaximoSyncSummary();
    expect(m.getPool).not.toHaveBeenCalled();
  });

  it('problems: hold reason is plain text, never the code', async () => {
    problems = HOLD_CODES.map((c, i) => prob({ workshop_job_id: `J${i}`, hold_code: c }));
    const s = await loadMaximoSyncSummary();
    s.problems.forEach((p, i) => {
      expect(p.reason).toBe(HOLD_REASON[HOLD_CODES[i]]);
      for (const code of HOLD_CODES) expect(p.reason).not.toContain(code);
    });
  });

  it('problems: reason falls back to last_error, then to the waiting text', async () => {
    problems = [
      prob({ sync_status: 'FAILED', hold_code: null, last_error: 'Gateway 500' }),
      prob({ sync_status: 'PENDING', hold_code: null, last_error: '   ', attempts: 2 }),
      prob({ sync_status: 'HELD', hold_code: 'NOT_A_CODE', last_error: null }),
    ];
    const s = await loadMaximoSyncSummary();
    expect(s.problems.map((p) => p.reason)).toEqual(['Gateway 500', 'Waiting to be sent', 'Waiting to be sent']);
  });

  it('problems: maps plate, workshop name preference, since and attempts', async () => {
    problems = [
      prob({ vendor_name: 'Acme', workshop_name: 'Own' }),
      prob({ workshop_job_id: 'J2', vendor_name: null, workshop_name: 'Own', plate: null }),
      prob({ workshop_job_id: 'J3', vendor_name: null, workshop_name: null, attempts: 4, wonum: '1234' }),
    ];
    const s = await loadMaximoSyncSummary();
    expect(s.problems[0]).toEqual({
      workshopJobId: 'J1', plate: 'SGX1A', workshopName: 'Acme', syncStatus: 'HELD',
      reason: HOLD_REASON.ASSET_NOT_FOUND, attempts: 0, since: T.toISOString(), wonum: null,
    });
    expect(s.problems[1].workshopName).toBe('Own');
    expect(s.problems[1].plate).toBeNull();
    expect(s.problems[2].workshopName).toBeNull();
    expect(s.problems[2].attempts).toBe(4);
    expect(s.problems[2].wonum).toBe('1234');
  });

  it('problems: "since" is when the problem was first alerted, not the last touch', async () => {
    const first = new Date('2026-11-13T08:00:00.000Z');
    problems = [prob({ since_at: first, updated_at: T })];
    expect((await loadMaximoSyncSummary()).problems[0].since).toBe(first.toISOString());
  });

  it('recent: drops unknown actions, serialises timestamps, carries id and plate', async () => {
    recent = [
      { id: 7, at: T, workshop_job_id: 'J1', plate: 'SGX1A', action: 'CREATE', detail: 'ok', wonum: '9' },
      { id: 6, at: T, workshop_job_id: 'J2', plate: null, action: 'BOGUS', detail: null, wonum: null },
      { id: 5, at: T, workshop_job_id: 'J3', plate: null, action: 'REQUEUE', detail: null, wonum: null },
    ];
    const s = await loadMaximoSyncSummary();
    expect(s.recent).toEqual([
      { id: 7, at: T.toISOString(), workshopJobId: 'J1', plate: 'SGX1A', action: 'CREATE', detail: 'ok', wonum: '9' },
      { id: 5, at: T.toISOString(), workshopJobId: 'J3', plate: null, action: 'REQUEUE', detail: null, wonum: null },
    ]);
  });

  it('recent: strips a leading hold code from the detail, keeps other text as is', async () => {
    recent = [
      { id: 3, at: T, workshop_job_id: 'J1', plate: 'A', action: 'HOLD', detail: `${HOLD_CODES[0]}: ${HOLD_REASON[HOLD_CODES[0]]}`, wonum: null },
      { id: 2, at: T, workshop_job_id: 'J1', plate: 'A', action: 'HOLD', detail: 'No asset: check the plate', wonum: null },
      { id: 1, at: T, workshop_job_id: 'J1', plate: 'A', action: 'FAIL', detail: 'Gateway 500', wonum: null },
    ];
    const s = await loadMaximoSyncSummary();
    expect(s.recent.map((r) => r.detail)).toEqual([HOLD_REASON[HOLD_CODES[0]], 'No asset: check the plate', 'Gateway 500']);
  });

  it('SQL: bounded, ordered, collation-safe, and inlines no value', async () => {
    await loadMaximoSyncSummary();
    const texts: string[] = m.query.mock.calls.map((c) => c[0] as string);
    const p = texts.find((t) => t.includes('workshop_jobs'))!;
    expect(p).toContain('TOP (100)');
    expect(p).toContain('COALESCE(mw.alerted_at, mw.updated_at) AS since_at');
    expect(p).toContain('ORDER BY since_at DESC');
    expect(p).not.toContain('ORDER BY mw.updated_at');
    expect(p).toContain('COLLATE DATABASE_DEFAULT');
    expect(p).toContain('v.vehicle_number');
    const r = texts.find((t) => t.includes('fc_maximo_sync_log'))!;
    expect(r).toContain('TOP (50)');
    expect(r).toContain('ORDER BY l.at DESC, l.id DESC');
    expect(r).toContain('wj.id = l.workshop_job_id COLLATE DATABASE_DEFAULT');
    expect(r).toContain('v.vehicle_number');
    expect(texts.join('\n')).not.toMatch(/'(HELD|FAILED|PENDING)'/);
  });
});
