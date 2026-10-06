import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ getUserFromRequest: vi.fn(), getPool: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => ({ getPool: m.getPool, sql: { Int: 'int', VarChar: () => 'varchar' } }));

import { GET } from './route';

type Call = { q: string; inputs: Record<string, unknown> };

function poolWith(rows: unknown[]) {
  const calls: Call[] = [];
  const pool = {
    request: () => {
      const inputs: Record<string, unknown> = {};
      const r = {
        input(n: string, _t: unknown, v?: unknown) {
          inputs[n] = v === undefined ? _t : v;
          return r;
        },
        query: async (q: string) => {
          calls.push({ q, inputs });
          return { recordset: /COUNT\(\*\) AS cnt/.test(q) ? [{ cnt: rows.length }] : rows, rowsAffected: [1] };
        },
      };
      return r;
    },
  };
  return { pool, calls };
}

const req = (qs = '') => new NextRequest(`http://localhost/api/runner/submissions${qs}`);
const listOf = (calls: Call[]) => calls.find((c) => /FROM fc_runner_submissions s\s+LEFT JOIN/.test(c.q))!;
const countOf = (calls: Call[]) => calls.find((c) => /COUNT\(\*\) AS cnt/.test(c.q))!;

const ROW = {
  id: 1, job_id: 'J1', submitted_at: '2026-10-01T00:00:00.000Z', approval_status: 'PENDING',
  trip_allowance_total: 4, num_details: 2, major_claim_tier: null, ccr_email: 'c@gb.com', token: null,
  source: 'MOBILE', mobile_user_name: 'Ali', vehicle_number: 'SMR1', company: 'Acme', job_date: '2026-10-01',
  detail_id: 'CRSVC1', job_pic: null, runner_name: null, photo_count: 0, veh_expense_amount: null,
  rpl_expense_amount: null, amendment_count: 2,
};

describe('GET /api/runner/submissions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.getUserFromRequest.mockResolvedValue({ id: 1, role: 'finance' });
  });

  it('selects and maps amendment_count', async () => {
    const { pool, calls } = poolWith([ROW]);
    m.getPool.mockResolvedValue(pool);
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(listOf(calls).q).toMatch(/s\.amendment_count/);
    expect(listOf(calls).q).not.toMatch(/amendment_count > 0/);
    const json = await res.json();
    expect(json.data[0]).toMatchObject({ id: 1, numDetails: 2, amendmentCount: 2 });
  });

  it('maps a NULL amendment_count to 0', async () => {
    const { pool } = poolWith([{ ...ROW, amendment_count: null }]);
    m.getPool.mockResolvedValue(pool);
    const json = await (await GET(req())).json();
    expect(json.data[0].amendmentCount).toBe(0);
  });

  it('amended=1 filters to claims with at least one amendment, in both list and count', async () => {
    const { pool, calls } = poolWith([ROW]);
    m.getPool.mockResolvedValue(pool);
    await GET(req('?amended=1&status=PENDING'));
    expect(listOf(calls).q).toMatch(/WHERE s\.approval_status = @status AND s\.amendment_count > 0/);
    expect(countOf(calls).q).toMatch(/s\.amendment_count > 0/);
  });

  it('403 for a role outside the allow-list', async () => {
    m.getUserFromRequest.mockResolvedValue({ id: 1, role: 'driver' });
    expect((await GET(req())).status).toBe(403);
  });
});
