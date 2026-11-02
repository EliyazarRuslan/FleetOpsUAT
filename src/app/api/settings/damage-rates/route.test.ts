import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ user: vi.fn(), list: vi.fn(), update: vi.fn(), gst: vi.fn(), flag: vi.fn() }));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({})), getPool: vi.fn(async () => ({})), sql: {} }));
vi.mock('@/lib/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth')>();
  return {
    ...actual,
    requireRole: async (_req: unknown, allowed: string[]) => {
      const u = await m.user();
      if (!u) throw new actual.AuthError('Not authenticated', 401);
      if (!u.roles.some((r: string) => allowed.includes(r))) throw new actual.AuthError('Insufficient permissions', 403);
      return u;
    },
  };
});
vi.mock('@/lib/damageBilling/flag', () => ({ damageBillingEnabled: m.flag }));
vi.mock('@/server/damageBilling/rates', () => ({ listRates: m.list, updateRate: m.update }));
vi.mock('@/server/appSettings', () => ({ getNumberSetting: m.gst }));

import { GET } from './route';
import { PATCH } from './[code]/route';

const URL = 'http://localhost/api/settings/damage-rates';
const ROW = { code: 'CLEANING', category: 'CLEANING', priceTable: 'ANY', label: 'Cleaning', unit: 'FLAT', rate: null, sort: 170, active: true };
const as = (role: string) => m.user.mockResolvedValue({ userId: 1, email: 'a@gb.com', role, roles: [role], branchId: null });
const patch = (body: unknown, code = 'CLEANING', headers: Record<string, string> = {}) => PATCH(
  new NextRequest(`${URL}/${code}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: 'http://localhost', host: 'localhost', ...headers },
    body: JSON.stringify(body),
  }),
  { params: Promise.resolve({ code }) },
);

beforeEach(() => {
  vi.clearAllMocks();
  m.flag.mockReturnValue(true);
  m.gst.mockImplementation(async (key: string) => (key === 'damage_billing.price_needed_manager_threshold' ? 300 : 0.09));
  m.list.mockResolvedValue({ ready: true, rates: [ROW] });
  m.update.mockResolvedValue({ status: 'ok', rate: { ...ROW, rate: 40 } });
});

describe('GET /api/settings/damage-rates', () => {
  it('returns the rate card, GST rate and the "price needed" manager threshold (super_admin, no-store)', async () => {
    as('super_admin');
    const res = await GET(new NextRequest(URL));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: { rates: [ROW], gstRate: 0.09, priceNeededManagerThreshold: 300 } });
  });
  it.each([['cce'], ['manager']])('%s → 403', async (role) => {
    as(role);
    expect((await GET(new NextRequest(URL))).status).toBe(403);
    expect(m.list).not.toHaveBeenCalled();
  });
  it('404 when the flag is off', async () => {
    as('super_admin');
    m.flag.mockReturnValue(false);
    expect((await GET(new NextRequest(URL))).status).toBe(404);
    expect(m.list).not.toHaveBeenCalled();
  });
  it('404 while the schema is missing', async () => {
    as('super_admin');
    m.list.mockResolvedValue({ ready: false });
    expect((await GET(new NextRequest(URL))).status).toBe(404);
  });
  it('DB failure → 503', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    as('super_admin');
    m.list.mockRejectedValue(new Error('db down'));
    expect((await GET(new NextRequest(URL))).status).toBe(503);
    spy.mockRestore();
  });
});

describe('PATCH /api/settings/damage-rates/[code]', () => {
  it('updates and returns the new row; passes the actor through', async () => {
    as('super_admin');
    const res = await patch({ rate: 40, active: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { ...ROW, rate: 40 } });
    expect(m.update).toHaveBeenCalledWith(expect.anything(), 'CLEANING', { rate: 40, active: true }, expect.objectContaining({ userId: 1 }));
  });
  it('null rate (price needed) and a trimmed label are accepted', async () => {
    as('super_admin');
    expect((await patch({ rate: null, active: false, label: '  Valet  ' })).status).toBe(200);
    expect(m.update.mock.calls[0][2]).toEqual({ rate: null, active: false, label: 'Valet' });
  });
  it.each([
    [{ rate: -1, active: true }], [{ rate: 1.234, active: true }], [{ rate: 100000.01, active: true }],
    [{ rate: '40', active: true }], [{ rate: 40 }], [{ rate: 40, active: true, extra: 1 }], [{ rate: 40, active: true, label: '' }],
  ])('bad body %j → 400', async (body) => {
    as('super_admin');
    expect((await patch(body)).status).toBe(400);
    expect(m.update).not.toHaveBeenCalled();
  });
  it('malformed code → 400', async () => {
    as('super_admin');
    expect((await patch({ rate: 1, active: true }, 'bad code;')).status).toBe(400);
  });
  it('unknown code → 409', async () => {
    as('super_admin');
    m.update.mockResolvedValue({ status: 'not_found' });
    expect((await patch({ rate: 1, active: true }, 'NOPE')).status).toBe(409);
  });
  it('404 when the flag is off or the schema is missing', async () => {
    as('super_admin');
    m.flag.mockReturnValue(false);
    expect((await patch({ rate: 1, active: true })).status).toBe(404);
    m.flag.mockReturnValue(true);
    m.update.mockResolvedValue({ status: 'not_ready' });
    expect((await patch({ rate: 1, active: true })).status).toBe(404);
  });
  it('non-super_admin → 403', async () => {
    as('cce');
    expect((await patch({ rate: 1, active: true })).status).toBe(403);
    expect(m.update).not.toHaveBeenCalled();
  });
  it('cross-origin → 403; non-JSON → 415', async () => {
    as('super_admin');
    expect((await patch({ rate: 1, active: true }, 'CLEANING', { origin: 'https://evil.example' })).status).toBe(403);
    expect((await patch({ rate: 1, active: true }, 'CLEANING', { 'content-type': 'text/plain' })).status).toBe(415);
    expect(m.update).not.toHaveBeenCalled();
  });
  it('DB failure → 503', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    as('super_admin');
    m.update.mockRejectedValue(new Error('db down'));
    expect((await patch({ rate: 1, active: true })).status).toBe(503);
    spy.mockRestore();
  });
});
