import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getPool: vi.fn(),
  autoClaimScopeVisit: vi.fn(),
  pushRunnerUpdate: vi.fn(),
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
vi.mock('@/server/events', () => ({ pushRunnerUpdate: m.pushRunnerUpdate }));

import { POST } from './route';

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

/** users lookup → job → (UPDATE) → runner token → (INSERT event). */
const poolFor = () => makePool([
  [{ full_name: 'Ravi Kumar' }],
  [{ workshop_scopes: JSON.stringify(SCOPES) }],
  [],
  [{ token: 'tok-1' }],
  [],
]);

function req(body?: unknown) {
  return new NextRequest('http://localhost/api/mobile/assignments/job-1/return', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const params = Promise.resolve({ id: 'job-1' });
const savedPairs = (calls: Call[]) => {
  const upd = calls.find((c) => /SET workshop_scopes = @scopes/.test(c.sql));
  return JSON.parse(String(upd?.inputs.scopes)) as Record<string, unknown>[];
};
const eventRemarks = (calls: Call[]) => calls.find((c) => /INSERT INTO fc_runner_token_events/.test(c.sql))?.inputs.remarks;

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', email: 'ravi@goldbellcorp.com', fullName: 'Ravi Kumar' });
  m.autoClaimScopeVisit.mockResolvedValue(undefined);
});

describe('POST /api/mobile/assignments/[id]/return — replacement stays with customer', () => {
  it('stamps replacementKeptAt/By on the returned visit and notes it on the progress event', async () => {
    const { pool, calls } = poolFor();
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req({ replacementStaysOut: true }), { params });
    expect(res.status).toBe(200);
    const pairs = savedPairs(calls);
    expect(pairs[1]).toMatchObject({ returnedBy: 'Ravi Kumar', replacementKeptBy: 'Ravi Kumar' });
    expect(String(pairs[1].replacementKeptAt)).toMatch(/Z$/);
    expect(pairs[0]).not.toHaveProperty('replacementKeptAt');
    expect(eventRemarks(calls)).toMatch(/Replacement stays with customer/);
  });

  it('leaves the pair untouched without the flag (and with no body at all)', async () => {
    for (const body of [{}, undefined]) {
      const { pool, calls } = poolFor();
      m.getPool.mockResolvedValue(pool);
      const res = await POST(req(body), { params });
      expect(res.status).toBe(200);
      const pairs = savedPairs(calls);
      expect(pairs[1].returnedAt).toBeDefined();
      expect(pairs[1]).not.toHaveProperty('replacementKeptAt');
      expect(pairs[1]).not.toHaveProperty('replacementKeptBy');
      expect(eventRemarks(calls)).not.toMatch(/Replacement stays/);
    }
  });

  it('400 when the flag is not a boolean', async () => {
    const { pool } = poolFor();
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req({ replacementStaysOut: 'yes' }), { params });
    expect(res.status).toBe(400);
  });
});
