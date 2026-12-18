// POST /api/mobile/assignments/[id]/delivered — today's behaviour (flag off)
// and the pre-open delivery guard on Open Rental / Open-Close legs (plan Task
// 4.7). The real guard runs over a fake read pool; the warn writer and
// consumePreOpen are spies, so the route's wiring and its ordering are what is
// under test. The route's own SELECT / UPDATE go through a recording getPool().
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  mobileUser: vi.fn(),
  getReadPool: vi.fn(),
  getPool: vi.fn(),
  mergePhotos: vi.fn(),
  hasSchema: vi.fn(),
  verifyHandoverJob: vi.fn(),
  getEnumSetting: vi.fn(),
  consumePreOpen: vi.fn(),
  blocks: vi.fn(),
  job: null as Record<string, unknown> | null,
  token: null as string | null,
  latest: [] as Record<string, unknown>[],
  writes: [] as string[],
}));

const writePool = {
  request: () => {
    const r = {
      input: () => r,
      query: async (q: string) => {
        if (q.includes('SELECT') && q.includes('FROM fc_detailing_jobs')) return { recordset: m.job ? [m.job] : [] };
        if (q.includes('fc_runner_tokens')) return { recordset: m.token ? [{ token: m.token }] : [] };
        m.writes.push(q);
        return { recordset: [], rowsAffected: [1] };
      },
    };
    return r;
  },
};

const readPool = {
  request: () => {
    const r = {
      input: () => r,
      query: async (q: string) => ({ recordset: q.includes('fc_preopen_checks') ? m.latest : [] }),
    };
    return r;
  },
};

vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.mobileUser }));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool, getPool: m.getPool, sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Int: 'Int' },
}));
vi.mock('@/server/detailingPhotos', () => ({ mergeDetailingJobPhotoUrls: m.mergePhotos }));
vi.mock('@/server/appSettings', () => ({ getEnumSetting: m.getEnumSetting }));
vi.mock('@/server/preopen/schema', () => ({ hasPreopenQcSchema: m.hasSchema }));
vi.mock('@/server/preopen/handoverJob', () => ({ verifyHandoverJob: m.verifyHandoverJob }));
vi.mock('@/server/preopen/consume', () => ({ consumePreOpen: m.consumePreOpen }));
vi.mock('@/server/agreementSigning/deliveredGate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/agreementSigning/deliveredGate')>()),
  signingBlocksDelivery: m.blocks,
}));
vi.mock('@/server/preopen/guard', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/preopen/guard')>();
  return {
    ...actual,
    guardMobilePreOpen: vi.fn(actual.guardMobilePreOpen),
    recordPreOpenWarning: vi.fn(async () => {}),
  };
});

import { guardMobilePreOpen, recordPreOpenWarning } from '@/server/preopen/guard';
import { POST } from './route';

const JOB = 'job-7';
const CHECK = '6f1c1d1e-0000-4000-8000-000000000001';
const ME = { id: 'mu1', email: 'ccr@x', fullName: 'Ali Bin Abu' };
const ACTOR = { mobileUserId: 'mu1' };
const pair = (over: Record<string, unknown> = {}) => ({ scope: 'Open Rental', workshop: 'Customer', ccr: 'Ali Bin Abu', ccrEmail: 'ccr@x', ...over });
const jobRow = (pairs: Record<string, unknown>[], plate = 'SBA 1234X') => ({ workshop_scopes: JSON.stringify(pairs), vehicle_number: plate });
const row = (over: Record<string, unknown> = {}) => ({
  id: CHECK, ref: 'POC-2026-00012', status: 'QC_PASSED', consumed_at: null, lapsed_at: null, consumed_ref: null,
  used_since_pass: 0, ...over,
});
const IN_PREP = row({ status: 'IN_PREP' });
const IN_PREP_STATE = { plate: 'SBA1234X', kind: 'NOT_PASSED', checkId: CHECK, ref: 'POC-2026-00012', status: 'IN_PREP' };
const DELIVERED = { success: true, data: { delivered: true, visitCompleted: false, visitCollected: false } };

const post = (body: unknown = {}) =>
  POST(
    new NextRequest(`http://x/api/mobile/assignments/${JOB}/delivered`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: JOB }) },
  );
const jobUpdates = () => m.writes.filter((q) => q.includes('UPDATE fc_detailing_jobs'));

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
  m.job = jobRow([pair()]);
  m.token = null;
  m.latest = [];
  m.writes = [];
  m.mobileUser.mockResolvedValue(ME);
  m.getPool.mockResolvedValue(writePool);
  m.getReadPool.mockResolvedValue(readPool);
  m.mergePhotos.mockResolvedValue(undefined);
  m.hasSchema.mockResolvedValue(true);
  m.verifyHandoverJob.mockResolvedValue(null);
  m.getEnumSetting.mockResolvedValue('block');
  m.consumePreOpen.mockResolvedValue({ consumed: true, checkId: CHECK });
  m.blocks.mockResolvedValue(false);
});
afterEach(() => vi.unstubAllEnvs());

describe('POST delivered — flag off (today\'s behaviour)', () => {
  beforeEach(() => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    m.latest = [IN_PREP];
  });

  it('401 without a mobile user', async () => {
    m.mobileUser.mockResolvedValue(null);
    const res = await post();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ success: false, error: 'Unauthorized' });
  });

  it('404 when the job does not exist', async () => {
    m.job = null;
    const res = await post();
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ success: false, error: 'Job not found' });
  });

  it('400 when no pair is the caller\'s', async () => {
    m.job = jobRow([pair({ ccrEmail: 'other@x' })]);
    const res = await post();
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ success: false, error: 'No workshop scope is assigned to you on this job' });
  });

  it('a re-tap of a completed visit is { delivered:true } with no write', async () => {
    m.job = jobRow([pair({ completed: true })]);
    const res = await post();
    expect(await res.json()).toEqual({ success: true, data: { delivered: true } });
    expect(m.writes).toEqual([]);
  });

  it('a re-tap of an already-delivered visit is { delivered:true } with no write', async () => {
    m.job = jobRow([pair({ deliveredAt: '2026-11-05T01:00:00.000Z' })]);
    const res = await post();
    expect(await res.json()).toEqual({ success: true, data: { delivered: true } });
    expect(m.writes).toEqual([]);
  });

  it('Open Rental: stamps the pair, same body, no pre-open read and no consume', async () => {
    const res = await post({ photoUrls: ['/uploads/a.jpg'] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(DELIVERED);
    expect(jobUpdates()).toHaveLength(1);
    expect(m.mergePhotos).toHaveBeenCalledWith(JOB, ['/uploads/a.jpg']);
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.verifyHandoverJob).not.toHaveBeenCalled();
    expect(m.getEnumSetting).not.toHaveBeenCalled();
    expect(m.consumePreOpen).not.toHaveBeenCalled();
    expect(recordPreOpenWarning).not.toHaveBeenCalled();
  });

  it('Open-Close: the same press collects too (visitCollected), progress event logged', async () => {
    m.job = jobRow([pair({ scope: 'Open-Close Rental' })]);
    m.token = 'tok';
    const res = await post();
    expect(await res.json()).toEqual({ success: true, data: { delivered: true, visitCompleted: false, visitCollected: true } });
    expect(m.writes.some((q) => q.includes('INSERT INTO fc_runner_token_events'))).toBe(true);
    expect(m.getReadPool).not.toHaveBeenCalled();
  });
});

describe('POST delivered — pre-open guard', () => {
  it('a non-rental pair is not guarded: no pre-open read', async () => {
    m.job = jobRow([pair({ scope: 'Detailing', workshop: 'WS1' })]);
    m.latest = [IN_PREP];
    const res = await post();
    expect(await res.json()).toEqual(DELIVERED);
    expect(guardMobilePreOpen).not.toHaveBeenCalled();
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('a pure Close Rental pair is not guarded', async () => {
    m.job = jobRow([pair({ scope: 'Close Rental' })]);
    m.latest = [IN_PREP];
    const res = await post();
    expect(res.status).toBe(200);
    expect(guardMobilePreOpen).not.toHaveBeenCalled();
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('Open Rental: guards the job\'s vehicle, keyed by the job id', async () => {
    m.latest = [row()];
    await post();
    expect(guardMobilePreOpen).toHaveBeenCalledWith('SBA 1234X', { jobId: JOB, assignee: { fullName: ME.fullName, email: ME.email } });
    expect(m.verifyHandoverJob).toHaveBeenCalledWith(JOB, 'SBA1234X', { fullName: ME.fullName, email: ME.email });
  });

  it('Open-Close: guards the job\'s (open-rental) vehicle', async () => {
    m.job = jobRow([pair({ scope: 'OPEN/CLOSE JOB', workshop: '' })]);
    m.latest = [row()];
    await post();
    expect(guardMobilePreOpen).toHaveBeenCalledWith('SBA 1234X', { jobId: JOB, assignee: { fullName: ME.fullName, email: ME.email } });
  });

  it('an already-delivered re-tap returns { delivered:true } with no guard call', async () => {
    m.job = jobRow([pair({ deliveredAt: '2026-11-05T01:00:00.000Z' })]);
    m.latest = [IN_PREP];
    const res = await post();
    expect(await res.json()).toEqual({ success: true, data: { delivered: true } });
    expect(guardMobilePreOpen).not.toHaveBeenCalled();
  });

  it('BLOCK: 409 "ask the office", no job UPDATE, no consume', async () => {
    m.latest = [IN_PREP];
    const res = await post({ photoUrls: ['/uploads/a.jpg'] });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      code: 'PREOPEN_REQUIRED', plate: 'SBA1234X', status: 'IN_PREP', canOverride: false,
      error: 'Ask the office to finish the pre-open QC for SBA1234X before handing it over.',
    });
    expect(jobUpdates()).toEqual([]);
    expect(m.mergePhotos).not.toHaveBeenCalled();
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });

  it('VALID: consumes as DELIVERED on job:<id> after the UPDATE, same body, no settings read', async () => {
    m.latest = [row()];
    m.consumePreOpen.mockImplementation(async () => {
      m.writes.push('CONSUME');
      return { consumed: true, checkId: CHECK };
    });
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(DELIVERED);
    expect(m.getEnumSetting).not.toHaveBeenCalled();
    expect(m.consumePreOpen).toHaveBeenCalledWith({
      plate: 'SBA 1234X', kind: 'DELIVERED', ref: `job:${JOB}`, actor: ACTOR, guardKind: 'VALID',
    });
    const at = (needle: string) => m.writes.findIndex((q) => q.includes(needle));
    expect(at('UPDATE fc_detailing_jobs')).toBeGreaterThanOrEqual(0);
    expect(at('CONSUME')).toBeGreaterThan(at('UPDATE fc_detailing_jobs'));
  });

  it('a verified job: consumes on the guard\'s handoverRef', async () => {
    m.latest = [row()];
    m.verifyHandoverJob.mockResolvedValue(JOB);
    await post();
    expect(m.consumePreOpen).toHaveBeenCalledWith(expect.objectContaining({ kind: 'DELIVERED', ref: `job:${JOB}` }));
  });

  it('SAME_HANDOVER: a check already consumed by job:<id> is clear, no 409, no new consume', async () => {
    m.latest = [row({ status: 'CONSUMED', consumed_at: new Date(), consumed_ref: `job:${JOB}` })];
    m.verifyHandoverJob.mockResolvedValue(JOB);
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(DELIVERED);
    expect(m.getEnumSetting).not.toHaveBeenCalled();
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });

  it('a concurrent double-tap past both early returns consumes on the same ref twice (second is already:true)', async () => {
    m.latest = [row()];
    m.consumePreOpen
      .mockResolvedValueOnce({ consumed: true, checkId: CHECK })
      .mockResolvedValueOnce({ consumed: false, already: true });
    const [a, b] = await Promise.all([post(), post()]);
    expect(await a.json()).toEqual(DELIVERED);
    expect(await b.json()).toEqual(DELIVERED);
    expect(m.consumePreOpen).toHaveBeenCalledTimes(2);
    const refs = m.consumePreOpen.mock.calls.map(([input]) => (input as { ref: string }).ref);
    expect(refs).toEqual([`job:${JOB}`, `job:${JOB}`]);
  });

  it('WARN: 200, preOpenWarning inside data, WARN_HANDOVER event, no consume', async () => {
    m.latest = [IN_PREP];
    m.getEnumSetting.mockResolvedValue('warn');
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { ...DELIVERED.data, preOpenWarning: IN_PREP_STATE } });
    expect(jobUpdates()).toHaveLength(1);
    const guard = await vi.mocked(guardMobilePreOpen).mock.results[0].value;
    expect(recordPreOpenWarning).toHaveBeenCalledWith(guard, ACTOR, { where: 'Mobile Delivered', ref: `job:${JOB}` }, { handedOver: true });
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });

  it('schema absent: CLEAR, same body, no consume', async () => {
    m.hasSchema.mockResolvedValue(false);
    m.latest = [IN_PREP];
    const res = await post();
    expect(await res.json()).toEqual(DELIVERED);
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });
});

describe('POST delivered — rental agreement gate', () => {
  const REQUIRED = { success: false, error: 'Customer must sign the rental agreement.', code: 'AGREEMENT_SIGN_REQUIRED' };

  it('Open Rental with an agreement awaiting: 409, no write, no pre-open guard', async () => {
    m.blocks.mockResolvedValue(true);
    m.token = 'runner-token';
    const res = await post({ photoUrls: ['/uploads/a.jpg'] });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual(REQUIRED);
    expect(jobUpdates()).toHaveLength(0);
    expect(m.writes).toEqual([]);
    expect(m.mergePhotos).not.toHaveBeenCalled();
    expect(m.consumePreOpen).not.toHaveBeenCalled();
    expect(guardMobilePreOpen).not.toHaveBeenCalled();
    expect(m.blocks).toHaveBeenCalledWith(writePool, JOB, expect.objectContaining({ scope: 'Open Rental' }), expect.any(Object), expect.any(Array));
  });

  it('Open-Close with an agreement awaiting: 409', async () => {
    m.job = jobRow([pair({ scope: 'Open-Close Rental' })]);
    m.blocks.mockResolvedValue(true);
    const res = await post();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual(REQUIRED);
    expect(m.blocks).toHaveBeenCalledWith(writePool, JOB, expect.objectContaining({ scope: 'Open-Close Rental' }), expect.any(Object), expect.any(Array));
    expect(jobUpdates()).toHaveLength(0);
  });

  it('signed / unable / no signing (gate answers false): delivers as today', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    m.blocks.mockResolvedValue(false);
    const res = await post();
    expect(res.status).toBe(200);
    expect(jobUpdates()).toHaveLength(1);
  });

  it('a re-tap after delivery stays { delivered:true } even with a new agreement awaiting', async () => {
    m.job = jobRow([pair({ deliveredAt: '2026-12-17T01:00:00Z' })]);
    m.blocks.mockResolvedValue(true);
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { delivered: true } });
    expect(m.blocks).not.toHaveBeenCalled();
  });
});
