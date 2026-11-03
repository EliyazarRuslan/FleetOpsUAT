import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ requireModuleView: vi.fn(), hasSchema: vi.fn(), load: vi.fn() }));
vi.mock('@/lib/auth', () => ({ AuthError: class AuthError extends Error { constructor(msg: string, public status = 403) { super(msg); } } }));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({})) }));
vi.mock('@/server/accessControl', () => ({ requireModuleView: m.requireModuleView }));
vi.mock('@/server/accidents/lifecyclePermissions', () => ({ ACCIDENT_ROLES: ['super_admin', 'cce'] }));
vi.mock('@/server/accidents/schema', () => ({ hasAccidentManagementSchema: m.hasSchema }));
vi.mock('@/server/managementDashboard/accidents', () => ({ loadAccidents: m.load }));
vi.mock('@/server/managementDashboard/cache', () => ({ cached: (_k: string, fn: () => unknown) => fn() }));

import { AuthError } from '@/lib/auth';
import { GET } from './route';

const req = (q = '?month=2026-10') => new NextRequest(`http://x/api/management-dashboard/accidents${q}`);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('ACCIDENT_SAS_ENABLED', 'true');
  m.requireModuleView.mockResolvedValue({ userId: 1, roles: ['manager'] });
  m.hasSchema.mockResolvedValue(true);
  m.load.mockResolvedValue({ kpis: { incidents: 1 } });
});
afterEach(() => vi.unstubAllEnvs());

describe('GET /api/management-dashboard/accidents', () => {
  it('gates on the accidents module view, with dashboard + accident roles as the legacy fallback', async () => {
    await GET(req());
    expect(m.requireModuleView).toHaveBeenCalledWith(expect.anything(), 'accidents', { legacyRoles: ['super_admin', 'branch_manager', 'finance', 'cce'] });
  });

  it('403 passes through', async () => {
    m.requireModuleView.mockRejectedValue(new AuthError('Insufficient permissions', 403));
    expect((await GET(req())).status).toBe(403);
  });

  it('404 while the flag is off — no load', async () => {
    vi.stubEnv('ACCIDENT_SAS_ENABLED', '');
    expect((await GET(req())).status).toBe(404);
    expect(m.load).not.toHaveBeenCalled();
  });

  it('404 without the schema', async () => {
    m.hasSchema.mockResolvedValue(false);
    expect((await GET(req())).status).toBe(404);
  });

  it('loads the parsed window', async () => {
    const res = await GET(req('?month=2026-09'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { kpis: { incidents: 1 } } });
    expect(m.load).toHaveBeenCalledWith(expect.objectContaining({ from: '2026-09-01', to: '2026-09-30' }));
  });
});
