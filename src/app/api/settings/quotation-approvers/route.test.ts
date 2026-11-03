import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const { requireRoleMock, queryMock } = vi.hoisted(() => ({ requireRoleMock: vi.fn(), queryMock: vi.fn() }));

vi.mock('@/lib/auth', () => ({
  requireRole: requireRoleMock,
  getUserFromRequest: vi.fn(),
  AuthError: class extends Error { status = 401; },
}));
vi.mock('@/lib/db', () => {
  const request = () => { const r = { input: () => r, query: queryMock }; return r; };
  return { getPool: async () => ({ request }), getReadPool: async () => ({ request }), sql: { Int: 'Int' } };
});

import { POST } from './route';

const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/settings/quotation-approvers', { method: 'POST', body: JSON.stringify(body) }));

beforeEach(() => {
  requireRoleMock.mockReset().mockResolvedValue({ userId: 1, email: 'a@x.com', role: 'super_admin' });
  queryMock.mockReset();
});

describe('POST /api/settings/quotation-approvers', () => {
  it('refuses a service or test login as an approver, without writing', async () => {
    queryMock.mockResolvedValueOnce({ recordset: [{ email: 'appadmin@goldbell.com.sg', full_name: 'App Admin', status: 'active' }] });
    const res = await post({ userId: 5 });
    expect(res.status).toBe(400);
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it('refuses an unknown user', async () => {
    queryMock.mockResolvedValueOnce({ recordset: [] });
    const res = await post({ userId: 99 });
    expect(res.status).toBe(404);
  });

  it('adds a real person', async () => {
    queryMock
      .mockResolvedValueOnce({ recordset: [{ email: 'ana.tan@goldbellcorp.com', full_name: 'Ana Tan', status: 'active' }] })
      .mockResolvedValueOnce({ recordset: [] })
      .mockResolvedValueOnce({ recordset: [] });
    const res = await post({ userId: 7 });
    expect(res.status).toBe(201);
    expect(String(queryMock.mock.calls[2][0])).toContain('INSERT INTO fc_quotation_approvers');
  });
});
