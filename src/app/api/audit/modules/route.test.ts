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
vi.mock('@/lib/db', () => ({ getReadPool: getReadPoolMock, sql: {} }));

import { GET } from './route';

function fakeRequest(recordset: unknown[]) {
  const queries: string[] = [];
  return {
    queries,
    query: vi.fn(async (text: string) => {
      queries.push(text);
      return { recordset };
    }),
  };
}

beforeEach(() => {
  requireRoleMock.mockReset();
  requestFactoryMock.mockReset();
  requireRoleMock.mockResolvedValue({ userId: 1, email: 'u@x.com', role: 'super_admin' });
});

describe('GET /api/audit/modules', () => {
  it('gates on super_admin only', async () => {
    requestFactoryMock.mockReturnValue(fakeRequest([]));
    await GET(new NextRequest('http://localhost/api/audit/modules'));
    expect(requireRoleMock).toHaveBeenCalledWith(expect.anything(), ['super_admin']);
  });

  it('403 when the caller is not super_admin', async () => {
    requireRoleMock.mockRejectedValueOnce(new AuthErrorMock('Insufficient permissions', 403));
    const res = await GET(new NextRequest('http://localhost/api/audit/modules'));
    expect(res.status).toBe(403);
  });

  it('returns module counts busiest first', async () => {
    const rows = [{ module: 'detailing', count: 120 }, { module: 'fleet-listing', count: 8 }];
    requestFactoryMock.mockReturnValue(fakeRequest(rows));

    const res = await GET(new NextRequest('http://localhost/api/audit/modules'));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({ success: true, data: rows });
  });

  it('excludes blank modules and groups by module', async () => {
    const req = fakeRequest([]);
    requestFactoryMock.mockReturnValue(req);
    await GET(new NextRequest('http://localhost/api/audit/modules'));

    expect(req.queries[0]).toMatch(/WHERE module IS NOT NULL AND module <> ''/);
    expect(req.queries[0]).toMatch(/GROUP BY module/);
    expect(req.queries[0]).toMatch(/ORDER BY COUNT\(\*\) DESC/);
  });

  it('500s with the failure message when the query blows up', async () => {
    requestFactoryMock.mockReturnValue({
      query: vi.fn(async () => { throw new Error('read pool down'); }),
    });
    const res = await GET(new NextRequest('http://localhost/api/audit/modules'));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('read pool down');
  });
});
