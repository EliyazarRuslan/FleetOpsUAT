import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  userQuery: vi.fn(),
  prefQuery: vi.fn(),
  prefInputs: [] as Array<[string, unknown]>,
}));

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => {
  const chain = (query: typeof m.userQuery, capture = false) => {
    const req = {
      input: (name: string, _type: unknown, value: unknown) => {
        if (capture) m.prefInputs.push([name, value]);
        return req;
      },
      query,
    };
    return req;
  };
  return {
    getPool: vi.fn(async () => ({ request: () => chain(m.userQuery) })),
    getReadPool: vi.fn(async () => ({ request: () => chain(m.prefQuery, true) })),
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
  m.prefInputs.length = 0;
});

describe('GET /api/auth/me theme', () => {
  it('returns the default theme when no preference is stored', async () => {
    const body = await (await call()).json();
    expect(body.data.theme).toEqual({ theme: 'charcoal', mode: 'light' });
  });
  it('maps a legacy theme without rewriting the row', async () => {
    m.prefQuery.mockResolvedValue({ recordset: [{ value: '{"palette":"teal-slate","mode":"light"}' }] });
    const body = await (await call()).json();
    expect(body.data.theme).toEqual({ theme: 'mineral', mode: 'light' });
    expect(m.prefQuery).toHaveBeenCalledTimes(1);
    expect(m.prefQuery).toHaveBeenCalledWith(expect.stringMatching(/^SELECT /));
    expect(m.userQuery).toHaveBeenCalledTimes(1);
  });
  it('returns the default for an unknown stored palette', async () => {
    m.prefQuery.mockResolvedValue({ recordset: [{ value: '{"palette":"neon","mode":"light"}' }] });
    const body = await (await call()).json();
    expect(body.data.theme.theme).toBe('charcoal');
  });
  it('still returns the user when the theme read fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.prefQuery.mockRejectedValue(new Error('db down'));
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).data.theme.theme).toBe('charcoal');
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
  it.each([
    ['an extra key', '{"palette":"teal-slate","mode":"light","x":1}'],
    ['an unknown mode', '{"palette":"teal-slate","mode":"sepia"}'],
    ['malformed JSON', '{oops'],
  ])('returns the default for a stored value with %s', async (_label, value) => {
    m.prefQuery.mockResolvedValue({ recordset: [{ value }] });
    const body = await (await call()).json();
    expect(body.data.theme).toEqual({ theme: 'charcoal', mode: 'light' });
  });
  it.each(['dark', 'system'])('returns a stored %s mode', async (mode) => {
    m.prefQuery.mockResolvedValue({ recordset: [{ value: JSON.stringify({ theme: 'mineral', mode }) }] });
    const body = await (await call()).json();
    expect(body.data.theme).toEqual({ theme: 'mineral', mode });
  });
  it('falls back to the default when the theme read times out', async () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      m.prefQuery.mockReturnValue(new Promise(() => {}));
      const pending = call();
      await vi.advanceTimersByTimeAsync(1500);
      const res = await pending;
      expect(res.status).toBe(200);
      expect((await res.json()).data.theme).toEqual({ theme: 'charcoal', mode: 'light' });
      expect(spy).toHaveBeenCalledWith('[auth/me] theme read timed out');
    } finally {
      spy.mockRestore();
      vi.useRealTimers();
    }
  });
  it('queries the theme with the session user id', async () => {
    await call();
    expect(m.prefInputs).toContainEqual(['uid', 2]);
    expect(m.prefInputs).toContainEqual(['key', 'ui:theme']);
  });
});
