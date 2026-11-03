import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const { requireRoleMock, AuthErrorMock, getReadPoolMock, requestFactoryMock } = vi.hoisted(() => {
  class AuthErrorMock extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  const requireRoleMock = vi.fn();
  const requestFactoryMock = vi.fn();
  const getReadPoolMock = vi.fn(async () => ({ request: requestFactoryMock }));
  return { requireRoleMock, AuthErrorMock, getReadPoolMock, requestFactoryMock };
});

vi.mock('@/lib/auth', () => ({ requireRole: requireRoleMock, AuthError: AuthErrorMock }));
vi.mock('@/lib/db', () => ({
  getReadPool: getReadPoolMock,
  sql: { VarChar: () => 'VarChar', Int: 'Int', NVarChar: () => 'NVarChar', DateTime2: 'DateTime2' },
}));

import { GET } from './route';

interface FakeReq {
  inputs: Array<{ name: string; value: unknown }>;
  queries: string[];
  recordset: unknown[];
  total: number;
}

function makeFakeRequest(): FakeReq & { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } {
  const state: FakeReq = { inputs: [], queries: [], recordset: [], total: 0 };
  const fake = state as FakeReq & {
    input: ReturnType<typeof vi.fn>;
    query: ReturnType<typeof vi.fn>;
  };
  fake.input = vi.fn((name: string, _type: unknown, value: unknown) => {
    state.inputs.push({ name, value });
    return fake;
  });
  fake.query = vi.fn(async (sql: string) => {
    state.queries.push(sql);
    if (sql.includes('COUNT(*)')) return { recordset: [{ total: state.total }] };
    return { recordset: state.recordset };
  });
  return fake;
}

function queueRequests(...reqs: Array<ReturnType<typeof makeFakeRequest>>) {
  let i = 0;
  requestFactoryMock.mockImplementation(() => reqs[i++]);
}

beforeEach(() => {
  requireRoleMock.mockReset();
  requestFactoryMock.mockReset();
  requireRoleMock.mockResolvedValue({ userId: 1, email: 'u@x.com', role: 'super_admin' });
});

describe('GET /api/audit', () => {
  it('401 when unauthenticated', async () => {
    requireRoleMock.mockRejectedValueOnce(new AuthErrorMock('Not authenticated', 401));
    const res = await GET(new NextRequest('http://localhost/api/audit'));
    expect(res.status).toBe(401);
  });

  it('403 when the caller is not super_admin', async () => {
    requireRoleMock.mockRejectedValueOnce(new AuthErrorMock('Insufficient permissions', 403));
    const res = await GET(new NextRequest('http://localhost/api/audit'));
    expect(res.status).toBe(403);
  });

  it('gates on super_admin only', async () => {
    queueRequests(makeFakeRequest(), makeFakeRequest());
    await GET(new NextRequest('http://localhost/api/audit'));
    expect(requireRoleMock).toHaveBeenCalledWith(expect.anything(), ['super_admin']);
  });

  it('no filters → no WHERE, no input bindings, default page 1 OFFSET 0', async () => {
    const dataReq = makeFakeRequest();
    const countReq = makeFakeRequest();
    queueRequests(dataReq, countReq);

    const res = await GET(new NextRequest('http://localhost/api/audit'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.meta.page).toBe(1);
    expect(body.meta.limit).toBe(50);

    expect(dataReq.queries[0]).toMatch(/OFFSET 0 ROWS FETCH NEXT 50 ROWS ONLY/);
    expect(dataReq.queries[0]).toMatch(/FROM fc_audit_log\s+ORDER BY/);
    expect(countReq.queries[0]).toMatch(/COUNT\(\*\)/);
    expect(dataReq.inputs).toEqual([]);
    expect(countReq.inputs).toEqual([]);
  });

  it('userId filter → bind names match between data and count queries', async () => {
    const dataReq = makeFakeRequest();
    const countReq = makeFakeRequest();
    queueRequests(dataReq, countReq);

    await GET(new NextRequest('http://localhost/api/audit?userId=42'));

    const dataNames = dataReq.inputs.map((i) => i.name);
    const countNames = countReq.inputs.map((i) => i.name);
    expect(dataNames).toEqual(countNames);
    expect(dataNames).toContain('u0');
    expect(dataReq.queries[0]).toMatch(/WHERE user_id = @u0/);
    expect(countReq.queries[0]).toMatch(/WHERE user_id = @u0/);
  });

  it('q filter only → uses q0 (regression: count query previously hardcoded q2)', async () => {
    const dataReq = makeFakeRequest();
    const countReq = makeFakeRequest();
    queueRequests(dataReq, countReq);

    await GET(new NextRequest('http://localhost/api/audit?q=foo'));

    expect(dataReq.inputs.map((i) => i.name)).toEqual(['q0']);
    expect(countReq.inputs.map((i) => i.name)).toEqual(['q0']);
    expect(dataReq.inputs[0].value).toBe('%foo%');
  });

  it('all filters → contiguous m0/u1/q2, identical between data + count', async () => {
    const dataReq = makeFakeRequest();
    const countReq = makeFakeRequest();
    queueRequests(dataReq, countReq);

    await GET(new NextRequest('http://localhost/api/audit?module=jobs&userId=5&q=x'));

    expect(dataReq.inputs.map((i) => i.name)).toEqual(['m0', 'u1', 'q2']);
    expect(countReq.inputs.map((i) => i.name)).toEqual(['m0', 'u1', 'q2']);
  });

  it('page=3 → OFFSET 100', async () => {
    const dataReq = makeFakeRequest();
    const countReq = makeFakeRequest();
    queueRequests(dataReq, countReq);

    await GET(new NextRequest('http://localhost/api/audit?page=3'));
    expect(dataReq.queries[0]).toMatch(/OFFSET 100 ROWS FETCH NEXT 50 ROWS ONLY/);
  });

  it('returns rows and total in meta', async () => {
    const dataReq = makeFakeRequest();
    const countReq = makeFakeRequest();
    dataReq.recordset = [{ id: 1 }, { id: 2 }];
    countReq.total = 7;
    queueRequests(dataReq, countReq);

    const res = await GET(new NextRequest('http://localhost/api/audit'));
    const body = await res.json();
    expect(body.data).toEqual([
      { id: 1, record_label: null, record_href: null },
      { id: 2, record_label: null, record_href: null },
    ]);
    expect(body.meta.total).toBe(7);
    expect(body.meta.totalPages).toBe(1);
  });

  it('adds the actor display name, record label and link without dropping stored columns', async () => {
    const dataReq = makeFakeRequest();
    const countReq = makeFakeRequest();
    const lookupReq = makeFakeRequest();
    dataReq.recordset = [{ id: 1, user_name: 'ana@x.com', user_display_name: 'Ana Tan', record_table: 'fc_detailing_jobs', record_id: 'cm1' }];
    lookupReq.recordset = [{ rid: 'cm1', plate: 'SGX1A', ref: null }];
    countReq.total = 1;
    queueRequests(dataReq, countReq, lookupReq);

    const body = await (await GET(new NextRequest('http://localhost/api/audit'))).json();
    expect(dataReq.queries[0]).toMatch(/LEFT JOIN users u ON u.id = a.user_id/);
    expect(body.data[0]).toMatchObject({
      user_name: 'ana@x.com',
      user_display_name: 'Ana Tan',
      record_label: 'SGX1A',
      record_href: '/vehicle-history?vehicle=SGX1A',
    });
  });

  it('action filter binds and reaches both queries', async () => {
    const dataReq = makeFakeRequest();
    const countReq = makeFakeRequest();
    queueRequests(dataReq, countReq);

    await GET(new NextRequest('http://localhost/api/audit?action=DELETE'));

    expect(dataReq.inputs).toEqual([{ name: 'a0', value: 'DELETE' }]);
    expect(dataReq.queries[0]).toMatch(/WHERE action = @a0/);
    expect(countReq.queries[0]).toMatch(/WHERE action = @a0/);
  });

  it('rejects an action outside CREATE/UPDATE/DELETE', async () => {
    const res = await GET(new NextRequest('http://localhost/api/audit?action=DROP'));
    expect(res.status).toBe(400);
  });

  it('rejects a non-numeric userId instead of binding NaN', async () => {
    const res = await GET(new NextRequest('http://localhost/api/audit?userId=abc'));
    expect(res.status).toBe(400);
  });

  it('user filter matches name or email', async () => {
    const dataReq = makeFakeRequest();
    queueRequests(dataReq, makeFakeRequest());
    await GET(new NextRequest('http://localhost/api/audit?user=siti'));
    expect(dataReq.inputs).toEqual([{ name: 'n0', value: '%siti%' }]);
  });

  it('widens a date-only range so the "to" day is included', async () => {
    const dataReq = makeFakeRequest();
    queueRequests(dataReq, makeFakeRequest());

    await GET(new NextRequest('http://localhost/api/audit?from=2026-07-28&to=2026-07-28'));

    const [from, to] = dataReq.inputs.map((i) => (i.value as Date).toISOString());
    expect(from).toBe('2026-07-28T00:00:00.000Z');
    // Exclusive upper bound → the whole of the 28th falls inside the range.
    expect(to).toBe('2026-07-29T00:00:00.000Z');
    expect(dataReq.queries[0]).toMatch(/created_at >= @f0 AND created_at < @t1/);
  });

  it('accepts a full ISO timestamp as a boundary', async () => {
    const dataReq = makeFakeRequest();
    queueRequests(dataReq, makeFakeRequest());
    await GET(new NextRequest('http://localhost/api/audit?from=2026-07-28T09:30:00.000Z'));
    expect((dataReq.inputs[0].value as Date).toISOString()).toBe('2026-07-28T09:30:00.000Z');
  });

  it('rejects an unparseable date boundary', async () => {
    const res = await GET(new NextRequest('http://localhost/api/audit?from=last-tuesday'));
    expect(res.status).toBe(400);
  });
});
