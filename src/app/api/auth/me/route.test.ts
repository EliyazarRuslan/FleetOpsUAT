import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  userQuery: vi.fn(),
  prefQuery: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => {
  const chain = (query: typeof m.userQuery) => {
    const req = { input: () => req, query };
    return req;
  };
  return {
    getPool: vi.fn(async () => ({ request: () => chain(m.userQuery) })),
    getReadPool: vi.fn(async () => ({ request: () => chain(m.prefQuery) })),
    sql: { Int: 'Int', NVarChar: () => 'NVarChar' },
  };
});

import { GET } from './route';

const row = {
  id: 2, email: 'e@x.sg', full_name: 'E', role: 'cce', roles: 'cce', branch_id: null,
  status: 'active', must_change_password: false, last_login_at: null,
};
const call = () => GET(new NextRequest('http://localhost/api/auth/me'));

beforeEach(() => {
  m.getUserFromRequest.mockReset().mockResolvedValue({ userId: 2 });
  m.userQuery.mockReset().mockResolvedValue({ recordset: [row] });
  m.prefQuery.mockReset().mockResolvedValue({ recordset: [] });
});

describe('GET /api/auth/me theme', () => {
  it('returns the default theme when no preference is stored', async () => {
    const body = await (await call()).json();
    expect(body.data.theme).toEqual({ palette: 'paper-gold', mode: 'light' });
  });
  it('returns the stored theme', async () => {
    m.prefQuery.mockResolvedValue({ recordset: [{ value: '{"palette":"teal-slate","mode":"light"}' }] });
    const body = await (await call()).json();
    expect(body.data.theme).toEqual({ palette: 'teal-slate', mode: 'light' });
  });
  it('returns the default for an unknown stored palette', async () => {
    m.prefQuery.mockResolvedValue({ recordset: [{ value: '{"palette":"neon","mode":"light"}' }] });
    const body = await (await call()).json();
    expect(body.data.theme.palette).toBe('paper-gold');
  });
  it('still returns the user when the theme read fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.prefQuery.mockRejectedValue(new Error('db down'));
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).data.theme.palette).toBe('paper-gold');
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
