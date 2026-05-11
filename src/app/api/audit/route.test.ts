import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const { getUserFromRequestMock, getReadPoolMock, requestFactoryMock } = vi.hoisted(() => {
  const getUserFromRequestMock = vi.fn();
  const requestFactoryMock = vi.fn();
  const getReadPoolMock = vi.fn(async () => ({ request: requestFactoryMock }));
  return { getUserFromRequestMock, getReadPoolMock, requestFactoryMock };
});

vi.mock('@/lib/auth', () => ({ getUserFromRequest: getUserFromRequestMock }));
vi.mock('@/lib/db', () => ({
  getReadPool: getReadPoolMock,
  sql: { VarChar: (_n: number) => 'VarChar', Int: 'Int', NVarChar: 'NVarChar' },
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
  getUserFromRequestMock.mockReset();
  requestFactoryMock.mockReset();
  getUserFromRequestMock.mockResolvedValue({ id: 1, email: 'u@x.com' });
});

describe('GET /api/audit', () => {
  it('401 when unauthenticated', async () => {
    getUserFromRequestMock.mockResolvedValueOnce(null);
    const res = await GET(new NextRequest('http://localhost/api/audit'));
    expect(res.status).toBe(401);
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
    expect(dataReq.queries[0]).not.toMatch(/WHERE/);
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
    expect(body.data).toEqual([{ id: 1 }, { id: 2 }]);
    expect(body.meta.total).toBe(7);
    expect(body.meta.totalPages).toBe(1);
  });
});
