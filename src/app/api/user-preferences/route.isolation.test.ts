import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * Saved table views rely on this route for per-user isolation: the user id
 * comes from the session only, so two users writing the same key keep
 * separate values. Simulates fc_user_preferences in memory.
 */

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  rows: new Map<string, string>(),
}));

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => {
  const request = () => {
    const inputs: Record<string, unknown> = {};
    const req = {
      input: (name: string, _type: unknown, value: unknown) => { inputs[name] = value; return req; },
      query: async (text: string) => {
        const id = `${inputs.uid}|${inputs.key}`;
        if (text.trim().startsWith('SELECT')) {
          const value = m.rows.get(id);
          return { recordset: value === undefined ? [] : [{ value }] };
        }
        m.rows.set(id, String(inputs.value));
        return { rowsAffected: [1] };
      },
    };
    return req;
  };
  return {
    getPool: vi.fn(async () => ({ request })),
    getReadPool: vi.fn(async () => ({ request })),
    sql: { Int: 'Int', NVarChar: () => 'NVarChar', MAX: 'MAX' },
  };
});

import { GET, PUT } from './route';

const KEY = 'table-views:fleet-cce-listing';
const as = (userId: number) => m.getUserFromRequest.mockResolvedValue({ userId });
const put = (body: unknown) => PUT(new NextRequest('http://localhost/api/user-preferences', { method: 'PUT', body: JSON.stringify(body) }));
const get = async (key: string) => (await (await GET(new NextRequest(`http://localhost/api/user-preferences?key=${encodeURIComponent(key)}`))).json()).data.value;

beforeEach(() => { m.rows.clear(); m.getUserFromRequest.mockReset(); });

describe('/api/user-preferences — per-user isolation for table views', () => {
  it('keeps two users\' docs for the same key apart', async () => {
    as(1);
    expect((await put({ key: KEY, value: { v: 1, views: [{ name: 'One' }], activeViewId: null } })).status).toBe(200);
    as(2);
    expect((await put({ key: KEY, value: { v: 1, views: [{ name: 'Two' }], activeViewId: null } })).status).toBe(200);
    expect((await get(KEY)).views[0].name).toBe('Two');
    as(1);
    expect((await get(KEY)).views[0].name).toBe('One');
  });

  it('ignores any user id supplied in the body', async () => {
    as(1);
    await put({ key: KEY, value: { v: 1, views: [], activeViewId: null }, userId: 2, uid: 2 });
    expect([...m.rows.keys()]).toEqual([`1|${KEY}`]);
  });

  it('rejects a value over the 64,000-character cap', async () => {
    as(1);
    const res = await put({ key: KEY, value: 'x'.repeat(64_001) });
    expect(res.status).toBe(400);
    expect(m.rows.size).toBe(0);
  });
});
