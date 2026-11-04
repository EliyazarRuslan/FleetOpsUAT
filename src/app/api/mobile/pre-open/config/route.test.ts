import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getReadPool: vi.fn(),
  getNumber: vi.fn(),
  hasSchema: vi.fn(),
}));

vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool, getPool: vi.fn(), sql: {} }));
vi.mock('@/server/appSettings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/appSettings')>()),
  getNumberSetting: m.getNumber,
}));
vi.mock('@/server/preopen/schema', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/preopen/schema')>()),
  hasPreopenQcSchema: m.hasSchema,
}));

import { GET } from './route';

const req = () => new NextRequest('http://localhost/api/mobile/pre-open/config', {
  headers: { authorization: 'Bearer t' },
});

const STORED: Record<string, number> = { 'preopen.tyre_max_age_years': 6, 'preopen.tread_replace_mm': 2.5 };

function stubFlags(preopen: boolean, condition: boolean): void {
  vi.stubEnv('PREOPEN_QC_ENABLED', preopen ? 'true' : '');
  vi.stubEnv('VEHICLE_CONDITION_ENABLED', condition ? 'true' : '');
}

beforeEach(() => {
  vi.clearAllMocks();
  stubFlags(true, true);
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', email: 'ccr@gbcr.com.sg' });
  m.getReadPool.mockResolvedValue({ read: true });
  m.getNumber.mockImplementation(async (key: string) => STORED[key]);
  m.hasSchema.mockResolvedValue(true);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('GET /api/mobile/pre-open/config', () => {
  it('404 with the pre-open flag off: no auth, no settings, no schema read', async () => {
    stubFlags(false, true);
    const res = await GET(req());
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(m.getMobileUserFromRequest).not.toHaveBeenCalled();
    expect(m.getNumber).not.toHaveBeenCalled();
    expect(m.hasSchema).not.toHaveBeenCalled();
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('401 without a mobile JWT; nothing read', async () => {
    m.getMobileUserFromRequest.mockResolvedValue(null);
    const res = await GET(req());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ success: false, error: 'Unauthorized' });
    expect(m.getNumber).not.toHaveBeenCalled();
    expect(m.hasSchema).not.toHaveBeenCalled();
  });

  it('200 with the thresholds from settings, the legal tread and schemaReady (no-store)', async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      success: true,
      data: { tyreMaxAgeYears: 6, treadReplaceMm: 2.5, legalTreadMm: 1.6, schemaReady: true },
    });
    expect(m.getNumber).toHaveBeenCalledWith('preopen.tyre_max_age_years');
    expect(m.getNumber).toHaveBeenCalledWith('preopen.tread_replace_mm');
    expect(m.hasSchema).toHaveBeenCalledWith({ read: true });
  });

  it('schema absent: schemaReady false, thresholds still served', async () => {
    m.hasSchema.mockResolvedValue(false);
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      tyreMaxAgeYears: 6, treadReplaceMm: 2.5, legalTreadMm: 1.6, schemaReady: false,
    });
  });

  it('vehicle condition off: schemaReady false without probing the schema', async () => {
    stubFlags(true, false);
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect((await res.json()).data.schemaReady).toBe(false);
    expect(m.hasSchema).not.toHaveBeenCalled();
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('503 when the settings read fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.getNumber.mockRejectedValue(new Error('db down'));
    const res = await GET(req());
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await res.json()).success).toBe(false);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
