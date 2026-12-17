import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ getUserFromRequest: vi.fn(), query: vi.fn() }));

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => {
  const req = { input: () => req, query: m.query };
  return {
    getPool: vi.fn(async () => ({ request: () => req })),
    getReadPool: vi.fn(async () => ({ request: () => req })),
    sql: { Int: 'Int', NVarChar: () => 'NVarChar', MAX: 'MAX' },
  };
});

import { PUT } from './route';

const put = (body: unknown) =>
  PUT(new NextRequest('http://localhost/api/user-preferences', { method: 'PUT', body: JSON.stringify(body) }));

beforeEach(() => {
  m.getUserFromRequest.mockReset().mockResolvedValue({ userId: 2 });
  m.query.mockReset().mockResolvedValue({ rowsAffected: [1] });
});

describe('PUT /api/user-preferences — ui:theme', () => {
  it('saves a valid theme', async () => {
    const res = await put({ key: 'ui:theme', value: { theme: 'mineral', mode: 'light' } });
    expect(res.status).toBe(200);
    expect(m.query).toHaveBeenCalledTimes(1);
  });
  it('rejects a legacy preference without writing', async () => {
    const res = await put({ key: 'ui:theme', value: { palette: 'teal-slate', mode: 'light' } });
    expect(res.status).toBe(400);
    expect(m.query).not.toHaveBeenCalled();
  });
  it('accepts the optional festive flag', async () => {
    const res = await put({ key: 'ui:theme', value: { theme: 'vault', mode: 'dark', festive: 'on' } });
    expect(res.status).toBe(200);
  });
  it('rejects an unknown theme without touching the DB', async () => {
    const res = await put({ key: 'ui:theme', value: { theme: 'neon', mode: 'light' } });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Invalid theme');
    expect(m.query).not.toHaveBeenCalled();
  });
  it('validates the theme key case-insensitively', async () => {
    const res = await put({ key: 'UI:THEME', value: { theme: 'neon', mode: 'light' } });
    expect(res.status).toBe(400);
    expect(m.query).not.toHaveBeenCalled();
  });
  it.each(['dark', 'system'])('saves %s mode', async (mode) => {
    expect((await put({ key: 'ui:theme', value: { theme: 'mineral', mode } })).status).toBe(200);
  });
  it('rejects an unknown mode without touching the DB', async () => {
    const res = await put({ key: 'ui:theme', value: { theme: 'mineral', mode: 'sepia' } });
    expect(res.status).toBe(400);
    expect(m.query).not.toHaveBeenCalled();
  });
  it('leaves other keys unvalidated', async () => {
    expect((await put({ key: 'replacements:collapsed', value: ['a'] })).status).toBe(200);
  });
  it('returns 401 when there is no session', async () => {
    m.getUserFromRequest.mockResolvedValue(null);
    const res = await put({ key: 'ui:theme', value: { theme: 'mineral', mode: 'light' } });
    expect(res.status).toBe(401);
    expect(m.query).not.toHaveBeenCalled();
  });
  it('rejects an extra key in the theme without touching the DB', async () => {
    const res = await put({ key: 'ui:theme', value: { theme: 'mineral', mode: 'light', x: 1 } });
    expect(res.status).toBe(400);
    expect(m.query).not.toHaveBeenCalled();
  });
});
