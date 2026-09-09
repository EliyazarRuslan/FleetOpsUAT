import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) { super(message); this.status = status; }
  }
  return {
    requireRole: vi.fn(),
    hashPassword: vi.fn(async () => 'hashed'),
    query: vi.fn(),
    inputs: [] as Array<[string, unknown]>,
    logActionAudit: vi.fn(async () => undefined),
    AuthError,
  };
});
const { AuthError } = m;

vi.mock('@/lib/auth', () => ({
  requireRole: m.requireRole,
  hashPassword: m.hashPassword,
  AuthError: m.AuthError,
}));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/lib/db', () => {
  const req = {
    input(name: string, _t: unknown, value: unknown) { m.inputs.push([name, value]); return req; },
    query: m.query,
  };
  return {
    getPool: vi.fn(async () => ({ request: () => req })),
    sql: { Int: 'Int', VarChar: () => 'VarChar', Bit: 'Bit' },
  };
});

import { POST } from './route';

const actor = { userId: 99, email: 'admin@goldbell.com.sg', role: 'super_admin', branchId: null };
const call = (id: string, body: unknown) =>
  POST(
    new NextRequest(`http://localhost/api/settings/users/${id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );

beforeEach(() => {
  m.inputs.length = 0;
  m.requireRole.mockResolvedValue(actor);
  m.query.mockReset().mockResolvedValue({ rowsAffected: [1] });
  m.logActionAudit.mockClear();
});

describe('POST /api/settings/users/[id]/reset-password', () => {
  it('403 when not super_admin', async () => {
    m.requireRole.mockRejectedValueOnce(new AuthError('Insufficient permissions', 403));
    expect((await call('5', { password: 'longenough1' })).status).toBe(403);
    expect(m.query).not.toHaveBeenCalled();
  });

  it('200 resets the password and clears the sign-in lock', async () => {
    const res = await call('5', { password: 'longenough1', requireChange: true });
    expect(res.status).toBe(200);
    const sqlText = String(m.query.mock.calls[0][0]);
    expect(sqlText).toContain('password_hash = @hash, must_change_password = @mcp');
    expect(sqlText).toContain('failed_login_count = 0, locked_until = NULL');
    expect(m.inputs).toEqual([['id', 5], ['hash', 'hashed'], ['mcp', 1]]);
    expect(m.logActionAudit).toHaveBeenCalledWith(
      actor,
      expect.objectContaining({
        recordId: '5',
        fieldName: 'password_hash',
        summary: expect.stringContaining('sign-in lock cleared'),
      }),
    );
  });
});
