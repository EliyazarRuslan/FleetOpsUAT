import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) { super(message); this.status = status; }
  }
  return {
    requireRole: vi.fn(),
    query: vi.fn(),
    inputs: [] as Array<[string, unknown]>,
    logActionAudit: vi.fn(async () => undefined),
    AuthError,
  };
});
const { AuthError } = m;

vi.mock('@/lib/auth', () => ({ requireRole: m.requireRole, AuthError: m.AuthError }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/lib/db', () => {
  const req = {
    input(name: string, _t: unknown, value: unknown) { m.inputs.push([name, value]); return req; },
    query: m.query,
  };
  return { getPool: vi.fn(async () => ({ request: () => req })), sql: { Int: 'Int' } };
});

import { POST } from './route';

const actor = { userId: 99, email: 'admin@goldbell.com.sg', role: 'super_admin', branchId: null };
const call = (id: string) =>
  POST(new NextRequest(`http://localhost/api/settings/users/${id}/unlock`, { method: 'POST' }), { params: Promise.resolve({ id }) });

beforeEach(() => {
  m.inputs.length = 0;
  m.requireRole.mockResolvedValue(actor);
  m.query.mockReset().mockResolvedValue({ rowsAffected: [1] });
  m.logActionAudit.mockClear();
});

describe('POST /api/settings/users/[id]/unlock', () => {
  it('403 when not super_admin', async () => {
    m.requireRole.mockRejectedValueOnce(new AuthError('Insufficient permissions', 403));
    expect((await call('5')).status).toBe(403);
    expect(m.query).not.toHaveBeenCalled();
  });

  it('400 on a non-numeric id', async () => {
    expect((await call('abc')).status).toBe(400);
  });

  it('404 when no row matched', async () => {
    m.query.mockResolvedValueOnce({ rowsAffected: [0] });
    expect((await call('5')).status).toBe(404);
  });

  it('200 clears counter + lock and writes an audit entry', async () => {
    const res = await call('5');
    expect(res.status).toBe(200);
    expect(String(m.query.mock.calls[0][0])).toContain('failed_login_count = 0, locked_until = NULL');
    expect(m.inputs).toEqual([['id', 5]]);
    expect(m.logActionAudit).toHaveBeenCalledWith(actor, expect.objectContaining({ recordId: '5', fieldName: 'locked_until' }));
  });
});
