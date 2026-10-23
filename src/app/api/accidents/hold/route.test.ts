import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  hasSchema: vi.fn(),
  hold: vi.fn(),
  canCreateInModule: vi.fn(),
  canViewModule: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({})) }));
vi.mock('@/server/accidents/schema', () => ({ hasAccidentManagementSchema: m.hasSchema }));
vi.mock('@/server/accidents/bookingHold', () => ({ vehicleAccidentHold: m.hold }));
vi.mock('@/server/fieldPermissions', () => ({ canCreateInModule: m.canCreateInModule, canViewModule: m.canViewModule }));

import { GET } from './route';

const req = (plate?: string) =>
  new NextRequest(`http://x/api/accidents/hold${plate === undefined ? '' : `?plate=${encodeURIComponent(plate)}`}`);
const HOLD = { level: 'BLOCK', plate: 'SBA1234A', caseId: 'c1', incidentNo: 'ACC-2026-00001', status: 'TOWED', severity: 'MAJOR' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('ACCIDENT_SAS_ENABLED', 'true');
  m.getUserFromRequest.mockResolvedValue({ userId: 3, email: 'cce@x', role: 'cce', roles: ['cce'] });
  m.hasSchema.mockResolvedValue(true);
  m.canCreateInModule.mockResolvedValue(true);
  m.canViewModule.mockResolvedValue(false);
  m.hold.mockResolvedValue(HOLD);
});
afterEach(() => vi.unstubAllEnvs());

describe('GET /api/accidents/hold', () => {
  it('401 without a session', async () => {
    m.getUserFromRequest.mockResolvedValue(null);
    expect((await GET(req('SBA1234A'))).status).toBe(401);
  });

  it('404 while the flag is off (no lookup)', async () => {
    vi.stubEnv('ACCIDENT_SAS_ENABLED', '');
    expect((await GET(req('SBA1234A'))).status).toBe(404);
    expect(m.hold).not.toHaveBeenCalled();
  });

  it('404 when the schema is missing', async () => {
    m.hasSchema.mockResolvedValue(false);
    expect((await GET(req('SBA1234A'))).status).toBe(404);
  });

  it('403 for staff who cannot book any vehicle out', async () => {
    m.canCreateInModule.mockResolvedValue(false);
    expect((await GET(req('SBA1234A'))).status).toBe(403);
  });

  it('admits rental / availability staff without Command Center create', async () => {
    m.canCreateInModule.mockResolvedValue(false);
    m.canViewModule.mockImplementation(async (_r: unknown, mod: string) => mod === 'open-rentals');
    expect((await GET(req('SBA1234A'))).status).toBe(200);
  });

  it('400 for a missing or malformed plate', async () => {
    expect((await GET(req())).status).toBe(400);
    expect((await GET(req('not a plate!'))).status).toBe(400);
  });

  it('returns the hold for the normalised plate — level, case, incident, stage only', async () => {
    const res = await GET(req(' sba 1234a '));
    expect(res.status).toBe(200);
    expect(m.hold).toHaveBeenCalledWith('SBA1234A');
    expect(await res.json()).toEqual({ success: true, data: HOLD });
  });

  it('500 without echoing the error', async () => {
    m.hold.mockRejectedValue(new Error('secret sql'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await GET(req('SBA1234A'));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('secret');
    spy.mockRestore();
  });
});
