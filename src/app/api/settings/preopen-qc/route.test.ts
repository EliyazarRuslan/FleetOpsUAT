import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(),
  getEnum: vi.fn(),
  setEnum: vi.fn(),
  getNumber: vi.fn(),
  setNumber: vi.fn(),
  audit: vi.fn(async () => {}),
}));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(), getPool: vi.fn(), sql: {} }));
vi.mock('@/lib/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth')>();
  return {
    ...actual,
    // Same union check as the real requireRole, over the stubbed session.
    requireRole: async (_req: unknown, allowed: string[]) => {
      const u = await m.user();
      if (!u) throw new actual.AuthError('Not authenticated', 401);
      if (!u.roles.some((r: string) => allowed.includes(r))) throw new actual.AuthError('Insufficient permissions', 403);
      return u;
    },
  };
});
vi.mock('@/server/appSettings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/appSettings')>()),
  getEnumSetting: m.getEnum,
  setEnumSetting: m.setEnum,
  getNumberSetting: m.getNumber,
  setNumberSetting: m.setNumber,
}));
vi.mock('@/server/audit', () => ({ logActionAudit: m.audit }));

import { GET, PATCH } from './route';
import { AppSettingsUnavailable } from '@/server/appSettings';

const URL = 'http://localhost/api/settings/preopen-qc';
const patch = (body: unknown, origin = 'http://localhost') =>
  new NextRequest(URL, { method: 'PATCH', headers: { 'content-type': 'application/json', origin, host: 'localhost' }, body: JSON.stringify(body) });
const as = (role: string) => m.user.mockResolvedValue({ userId: 7, email: 'a@gb.com', role, roles: [role], branchId: null });

const STORED: Record<string, number> = { 'preopen.tyre_max_age_years': 5, 'preopen.tread_replace_mm': 3 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
  m.getEnum.mockResolvedValue('warn');
  m.getNumber.mockImplementation(async (key: string) => STORED[key]);
  m.setEnum.mockResolvedValue(undefined);
  m.setNumber.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('settings/preopen-qc — flag off', () => {
  it.each([['false'], ['']])('PREOPEN_QC_ENABLED=%j → 404 on GET and PATCH with no settings read', async (v) => {
    vi.stubEnv('PREOPEN_QC_ENABLED', v);
    as('super_admin');
    const get = await GET(new NextRequest(URL));
    expect(get.status).toBe(404);
    expect(await get.json()).toEqual({ success: false, error: 'Not found' });
    expect((await PATCH(patch({ enforcement: 'block' }))).status).toBe(404);
    expect(m.user).not.toHaveBeenCalled();
    expect(m.getEnum).not.toHaveBeenCalled();
    expect(m.getNumber).not.toHaveBeenCalled();
    expect(m.setEnum).not.toHaveBeenCalled();
    expect(m.setNumber).not.toHaveBeenCalled();
  });
});

describe('settings/preopen-qc — GET', () => {
  it('super_admin gets enforcement, thresholds and the fixed legal tread (no-store)', async () => {
    as('super_admin');
    const res = await GET(new NextRequest(URL));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({
      success: true,
      data: { enforcement: 'warn', tyreMaxAgeYears: 5, treadReplaceMm: 3, legalTreadMm: 1.6 },
    });
    expect(m.getEnum).toHaveBeenCalledWith('preopen.enforcement');
  });
  it.each([['cce'], ['manager'], ['qc_lead']])('%s → 403 on GET and PATCH', async (role) => {
    as(role);
    expect((await GET(new NextRequest(URL))).status).toBe(403);
    expect((await PATCH(patch({ enforcement: 'block' }))).status).toBe(403);
    expect(m.setEnum).not.toHaveBeenCalled();
    expect(m.setNumber).not.toHaveBeenCalled();
  });
  it('DB failure → 503 with a clear message', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    as('super_admin');
    m.getEnum.mockRejectedValue(new Error('db down'));
    const res = await GET(new NextRequest(URL));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ success: false, error: 'Settings are unavailable right now — try again shortly' });
    spy.mockRestore();
  });
});

describe('settings/preopen-qc — PATCH', () => {
  it('cross-origin PATCH → 403 with no write', async () => {
    as('super_admin');
    expect((await PATCH(patch({ enforcement: 'block' }, 'https://evil.example'))).status).toBe(403);
    expect(m.setEnum).not.toHaveBeenCalled();
  });

  it.each([
    [{}],
    [null],
    [{ enforcement: 'strict' }],
    [{ enforcement: 'block', extra: 1 }],
    [{ tyreMaxAgeYears: 0 }],
    [{ tyreMaxAgeYears: 21 }],
    [{ treadReplaceMm: 1.5 }],
    [{ treadReplaceMm: 10.5 }],
    [{ treadReplaceMm: '2.5' }],
    [{ legalTreadMm: 2 }],
  ])('bad body %j → 400 with no write', async (body) => {
    as('super_admin');
    expect((await PATCH(patch(body))).status).toBe(400);
    expect(m.setEnum).not.toHaveBeenCalled();
    expect(m.setNumber).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });

  it('writes each changed key and audits old → new per key', async () => {
    as('super_admin');
    const res = await PATCH(patch({ enforcement: 'block', tyreMaxAgeYears: 6, treadReplaceMm: 2.5 }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: { enforcement: 'block', tyreMaxAgeYears: 6, treadReplaceMm: 2.5, legalTreadMm: 1.6 },
    });
    expect(m.setEnum).toHaveBeenCalledWith('preopen.enforcement', 'block', 7);
    expect(m.setNumber).toHaveBeenCalledWith('preopen.tyre_max_age_years', 6, 7);
    expect(m.setNumber).toHaveBeenCalledWith('preopen.tread_replace_mm', 2.5, 7);
    expect(m.audit).toHaveBeenCalledTimes(3);
    for (const [recordId, oldValue, newValue] of [
      ['preopen.enforcement', 'warn', 'block'],
      ['preopen.tyre_max_age_years', '5', '6'],
      ['preopen.tread_replace_mm', '3', '2.5'],
    ]) {
      expect(m.audit).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 7 }),
        expect.objectContaining({ action: 'UPDATE', module: 'settings', recordTable: 'fc_app_settings', recordId, oldValue, newValue }),
      );
    }
  });

  it('only the sent keys are written; an unchanged value is neither written nor audited', async () => {
    as('super_admin');
    const res = await PATCH(patch({ enforcement: 'warn', treadReplaceMm: 4 }));
    expect(res.status).toBe(200);
    expect(m.setEnum).not.toHaveBeenCalled();
    expect(m.setNumber).toHaveBeenCalledTimes(1);
    expect(m.setNumber).toHaveBeenCalledWith('preopen.tread_replace_mm', 4, 7);
    expect(m.audit).toHaveBeenCalledTimes(1);
    expect((await res.json()).data).toEqual({ enforcement: 'warn', tyreMaxAgeYears: 5, treadReplaceMm: 4, legalTreadMm: 1.6 });
  });

  it('a failed audit is logged, not surfaced', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    as('super_admin');
    m.audit.mockRejectedValueOnce(new Error('audit down'));
    expect((await PATCH(patch({ enforcement: 'block' }))).status).toBe(200);
    await new Promise((r) => setTimeout(r, 0));
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('[preopen]'), expect.any(Error));
    spy.mockRestore();
  });

  it('AppSettingsUnavailable → 503', async () => {
    as('super_admin');
    m.setEnum.mockRejectedValue(new AppSettingsUnavailable());
    const res = await PATCH(patch({ enforcement: 'block' }));
    expect(res.status).toBe(503);
    expect(m.audit).not.toHaveBeenCalled();
  });

  it('a RangeError from the setter → 400', async () => {
    as('super_admin');
    m.setNumber.mockRejectedValue(new RangeError('preopen.tread_replace_mm must be between 1.6 and 10'));
    expect((await PATCH(patch({ treadReplaceMm: 2 }))).status).toBe(400);
  });

  it('DB failure → 503', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    as('super_admin');
    m.setNumber.mockRejectedValue(new Error('db down'));
    expect((await PATCH(patch({ tyreMaxAgeYears: 7 }))).status).toBe(503);
    spy.mockRestore();
  });
});
