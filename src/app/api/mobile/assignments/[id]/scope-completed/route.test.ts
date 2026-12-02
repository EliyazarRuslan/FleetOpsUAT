import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getPool: vi.fn(),
  autoClaimScopeVisit: vi.fn(),
  checkSubmitSignatures: vi.fn(),
}));

vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  getReadPool: m.getPool,
  sql: {
    NVarChar: Object.assign((n: number) => `NVarChar(${n})`, { MAX: 'MAX' }),
    VarChar: (n: number) => `VarChar(${n})`,
    Int: 'Int',
  },
}));
vi.mock('@/server/detailing/autoClaim', () => ({ autoClaimScopeVisit: m.autoClaimScopeVisit }));
vi.mock('@/server/jobMarking/signatureCheck', () => ({ checkSubmitSignatures: m.checkSubmitSignatures }));
vi.mock('@/server/detailingPhotos', () => ({
  mergeChecklistPhotos: vi.fn(),
  mergeDetailingJobPhotoUrls: vi.fn(),
}));

import { POST } from './route';
import { backToBackBPair } from '@/server/backToBack/bJob';

interface Call { sql: string; inputs: Record<string, unknown> }

/** Pool answering each query from `rows` in order and recording SQL + inputs. */
function makePool(rows: unknown[][]) {
  const calls: Call[] = [];
  let i = 0;
  const pool = {
    request: vi.fn(() => {
      const inputs: Record<string, unknown> = {};
      const c: Record<string, unknown> = {};
      c.input = vi.fn((name: string, _t: unknown, v: unknown) => { inputs[name] = v; return c; });
      c.query = vi.fn(async (q: string) => {
        calls.push({ sql: q, inputs });
        return { recordset: rows[i++] ?? [], rowsAffected: [1] };
      });
      return c;
    }),
  };
  return { pool, calls };
}

const SCOPES = [
  { workshop: 'GBS', scope: 'Servicing', seq: 1, ccrEmail: 'ravi@goldbellcorp.com', completed: true },
  { workshop: 'GBS', scope: 'Returning of Vehicle', seq: 2, ccrEmail: 'ravi@goldbellcorp.com', collectedAt: '2026-10-07T01:00:00.000Z' },
];

function req(body?: unknown) {
  return new NextRequest('http://localhost/api/mobile/assignments/job-1/scope-completed', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const params = Promise.resolve({ id: 'job-1' });
const savedPairs = (calls: Call[]) => {
  const upd = calls.find((c) => /SET workshop_scopes = @ws/.test(c.sql));
  return JSON.parse(String(upd?.inputs.ws)) as Record<string, unknown>[];
};

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', email: 'ravi@goldbellcorp.com', fullName: 'Ravi Kumar' });
  m.autoClaimScopeVisit.mockResolvedValue(undefined);
  m.checkSubmitSignatures.mockResolvedValue({ ok: true });
});

describe('POST /api/mobile/assignments/[id]/scope-completed — replacement stays with customer', () => {
  it('stamps replacementKeptAt/By on the visit being completed when the CCR declares it', async () => {
    const { pool, calls } = makePool([[{ workshop_scopes: JSON.stringify(SCOPES) }]]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req({ replacementStaysOut: true, actionTaken: 'Returned customer vehicle' }), { params });
    expect(res.status).toBe(200);
    const pairs = savedPairs(calls);
    expect(pairs[1]).toMatchObject({ completed: true, replacementKeptBy: 'Ravi Kumar' });
    expect(String(pairs[1].replacementKeptAt)).toMatch(/Z$/);
    expect(pairs[0]).not.toHaveProperty('replacementKeptAt');
  });

  it('leaves the pair untouched without the flag', async () => {
    const { pool, calls } = makePool([[{ workshop_scopes: JSON.stringify(SCOPES) }]]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req({ actionTaken: 'Returned customer vehicle' }), { params });
    expect(res.status).toBe(200);
    const pairs = savedPairs(calls);
    expect(pairs[1].completed).toBe(true);
    expect(pairs[1]).not.toHaveProperty('replacementKeptAt');
    expect(pairs[1]).not.toHaveProperty('replacementKeptBy');
  });

  it('400 when the flag is not a boolean', async () => {
    const { pool } = makePool([[{ workshop_scopes: JSON.stringify(SCOPES) }]]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req({ replacementStaysOut: 'yes' }), { params });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/mobile/assignments/[id]/scope-completed — Action Taken is recovery work only', () => {
  const OPEN = [{ workshop: 'GBS', scope: 'Servicing', seq: 1, ccrEmail: 'ravi@goldbellcorp.com' }];

  it('a detailing visit completes without Action Taken', async () => {
    const { pool } = makePool([[{ workshop_scopes: JSON.stringify(OPEN), time_slot: '0930', detail_id: 'CRSVC0000001' }]]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req({}), { params });
    expect(res.status).toBe(200);
  });

  it('a recovery visit is still refused without it', async () => {
    const { pool } = makePool([[{ workshop_scopes: JSON.stringify(OPEN), time_slot: 'BREAKDOWN', detail_id: 'CRSR0000001' }]]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req({}), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Action Taken is required/);
  });
});

// I2: the Back-To-Back visit pays like ONE return trip (the confirm claimed
// R's). Finishing B's first visit must not auto-claim a second trip.
describe('POST /api/mobile/assignments/[id]/scope-completed — Back-To-Back B job', () => {
  it('completing B’s first visit makes no trip claim', async () => {
    const bPair = { ...backToBackBPair({
      sourcePairs: [{ workshop: 'GBS', scope: 'Servicing' }],
      ccrName: 'Ravi Kumar', ccrEmail: 'ravi@goldbellcorp.com', nowIso: '2026-12-02T02:00:00.000Z',
    }), seq: 1 };
    const { pool, calls } = makePool([[{ workshop_scopes: JSON.stringify([bPair]) }]]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req({}), { params });
    expect(res.status).toBe(200);
    expect(savedPairs(calls)[0]).toMatchObject({ completed: true, incentiveClaimedAt: '2026-12-02T02:00:00.000Z' });
    expect(m.autoClaimScopeVisit).not.toHaveBeenCalled();
  });

  it('a normal visit still auto-claims its trip (unchanged)', async () => {
    const { pool } = makePool([[{ workshop_scopes: JSON.stringify(SCOPES) }]]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req({ actionTaken: 'Returned customer vehicle' }), { params });
    expect(res.status).toBe(200);
    expect(m.autoClaimScopeVisit).toHaveBeenCalledTimes(1);
  });
});

describe('POST /api/mobile/assignments/[id]/scope-completed — rental leg sign gates', () => {
  const rental = (scope: string) => [
    { workshop: '', scope, seq: 1, ccrEmail: 'ravi@goldbellcorp.com', collectedAt: '2026-12-03T01:00:00.000Z', deliveredAt: '2026-12-03T02:00:00.000Z' },
  ];

  it('409 SIGNATURES_MISSING on an Open-Close trip with the Close stage unsigned; nothing written', async () => {
    const { pool, calls } = makePool([[{ workshop_scopes: JSON.stringify(rental('Open-Close Rental')) }]]);
    m.getPool.mockResolvedValue(pool);
    m.checkSubmitSignatures.mockResolvedValue({ ok: false, reason: 'Close rental not signed', missing: ['Close rental'] });
    const res = await POST(req({ actionTaken: 'Delivered' }), { params });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'SIGNATURES_MISSING', error: 'Close rental not signed', missing: ['Close rental'] });
    expect(m.checkSubmitSignatures).toHaveBeenCalledWith('job-1', { email: 'ravi@goldbellcorp.com', fullName: 'Ravi Kumar' }, null, false);
    expect(calls.some((c) => /UPDATE fc_detailing_jobs/.test(c.sql))).toBe(false);
    expect(m.autoClaimScopeVisit).not.toHaveBeenCalled();
  });

  it('an Open Rental visit completes once its stage is signed', async () => {
    const { pool, calls } = makePool([[{ workshop_scopes: JSON.stringify(rental('Open Rental')) }]]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req({ actionTaken: 'Delivered' }), { params });
    expect(res.status).toBe(200);
    expect(m.checkSubmitSignatures).toHaveBeenCalledTimes(1);
    expect(savedPairs(calls)[0].completed).toBe(true);
  });

  it('a non-rental visit is not checked here (unchanged)', async () => {
    const { pool } = makePool([[{ workshop_scopes: JSON.stringify(SCOPES) }]]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req({ actionTaken: 'Returned customer vehicle' }), { params });
    expect(res.status).toBe(200);
    expect(m.checkSubmitSignatures).not.toHaveBeenCalled();
  });
});
