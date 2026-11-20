import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(), flag: vi.fn(), schema: vi.fn(), limit: vi.fn(), readPool: vi.fn(),
  status: vi.fn(), canCreateInModule: vi.fn(), canViewModule: vi.fn(), canViewModuleFor: vi.fn(),
}));
vi.mock('@/lib/db', () => ({ getReadPool: m.readPool, getPool: vi.fn(), sql: {} }));
vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth')>()),
  getUserFromRequest: () => m.user(),
}));
vi.mock('@/server/accessControl', () => ({
  canViewModuleFor: m.canViewModuleFor,
  requirePrincipalAction: vi.fn(),
}));
vi.mock('@/server/fieldPermissions', () => ({
  canCreateInModule: m.canCreateInModule,
  canViewModule: m.canViewModule,
}));
vi.mock('@/lib/preopen/flag', () => ({ preopenQcEnabled: m.flag }));
vi.mock('@/server/preopen/schema', () => ({ hasPreopenQcSchema: m.schema }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.limit }));
vi.mock('@/server/preopen/guard', () => ({ preOpenStatus: m.status }));

import { GET } from './route';

const req = (plate?: string) =>
  new NextRequest(`http://localhost/api/pre-open/status${plate === undefined ? '' : `?plate=${encodeURIComponent(plate)}`}`);
const STATE = {
  plate: 'SBA1234A', kind: 'NOT_PASSED', checkId: 'c1', ref: 'POC-2026-00012', status: 'IN_PREP', mode: 'warn',
};

beforeEach(() => {
  vi.clearAllMocks();
  m.user.mockResolvedValue({ userId: 3, email: 'cce@x', role: 'cce', roles: ['cce'], branchId: null });
  m.flag.mockReturnValue(true);
  m.schema.mockResolvedValue(true);
  m.readPool.mockResolvedValue({ tag: 'read' });
  m.limit.mockResolvedValue({ allowed: true, resetIn: 0 });
  m.canCreateInModule.mockResolvedValue(true);
  m.canViewModule.mockResolvedValue(false);
  m.canViewModuleFor.mockResolvedValue(false);
  m.status.mockResolvedValue(STATE);
});

describe('GET /api/pre-open/status', () => {
  it('401 without a session', async () => {
    m.user.mockResolvedValue(null);
    expect((await GET(req('SBA1234A'))).status).toBe(401);
    expect(m.status).not.toHaveBeenCalled();
  });

  it('404 while the flag is off — no pool, no probe, no lookup', async () => {
    m.flag.mockReturnValue(false);
    expect((await GET(req('SBA1234A'))).status).toBe(404);
    expect(m.readPool).not.toHaveBeenCalled();
    expect(m.schema).not.toHaveBeenCalled();
    expect(m.status).not.toHaveBeenCalled();
  });

  it('404 when the schema is missing', async () => {
    m.schema.mockResolvedValue(false);
    expect((await GET(req('SBA1234A'))).status).toBe(404);
    expect(m.status).not.toHaveBeenCalled();
  });

  it('403 for staff who can neither book a vehicle out nor view pre-open', async () => {
    m.canCreateInModule.mockResolvedValue(false);
    const res = await GET(req('SBA1234A'));
    expect(res.status).toBe(403);
    expect(m.status).not.toHaveBeenCalled();
    expect(m.limit).not.toHaveBeenCalled();
  });

  it('admits rental staff without Command Center create', async () => {
    m.canCreateInModule.mockResolvedValue(false);
    m.canViewModule.mockImplementation(async (_r: unknown, mod: string) => mod === 'open-rentals');
    expect((await GET(req('SBA1234A'))).status).toBe(200);
  });

  it('admits pre-open viewers (module view) who cannot book', async () => {
    m.canCreateInModule.mockResolvedValue(false);
    m.canViewModuleFor.mockResolvedValue(true);
    expect((await GET(req('SBA1234A'))).status).toBe(200);
    expect(m.canViewModuleFor).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 3 }), 'pre-open', expect.objectContaining({ legacyRoles: expect.any(Array) }),
    );
  });

  it('rate limits per user at 120 per minute', async () => {
    m.limit.mockResolvedValue({ allowed: false, resetIn: 5_000 });
    const res = await GET(req('SBA1234A'));
    expect(res.status).toBe(429);
    expect(m.limit).toHaveBeenCalledWith('preopen-status:3', { max: 120, windowMs: 60_000 });
    expect(m.status).not.toHaveBeenCalled();
  });

  it('400 for a missing or malformed plate', async () => {
    expect((await GET(req())).status).toBe(400);
    expect((await GET(req('not a plate!'))).status).toBe(400);
    expect(m.status).not.toHaveBeenCalled();
  });

  it('returns the state and mode for the normalised plate, no-store', async () => {
    const res = await GET(req(' sba 1234a '));
    expect(res.status).toBe(200);
    expect(m.status).toHaveBeenCalledWith('SBA1234A', null);
    expect(await res.json()).toEqual({ success: true, data: STATE });
    expect(res.headers.get('cache-control')).toContain('no-store');
  });

  it('passes the Open Rentals job the hint sits on; a malformed one is 400 with no lookup', async () => {
    const withJob = (jobId: string) => new NextRequest(`http://localhost/api/pre-open/status?plate=SBA1234A&jobId=${encodeURIComponent(jobId)}`);
    expect((await GET(withJob(' jab12 '))).status).toBe(200);
    expect(m.status).toHaveBeenCalledWith('SBA1234A', 'jab12');
    m.status.mockClear();
    expect((await GET(withJob(''))).status).toBe(400);
    expect((await GET(withJob('x'.repeat(101)))).status).toBe(400);
    expect(m.status).not.toHaveBeenCalled();
  });

  it('404 when nothing applies any more (flag or schema flipped mid-request)', async () => {
    m.status.mockResolvedValue(null);
    expect((await GET(req('SBA1234A'))).status).toBe(404);
  });

  it('500 without echoing the error', async () => {
    m.status.mockRejectedValue(new Error('secret sql'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await GET(req('SBA1234A'));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('secret');
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('[preopen]'), expect.any(Error));
    spy.mockRestore();
  });
});
