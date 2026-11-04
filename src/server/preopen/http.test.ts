import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(), flag: vi.fn(), schema: vi.fn(), limit: vi.fn(), readPool: vi.fn(), pool: vi.fn(),
  view: vi.fn(), action: vi.fn(),
}));
vi.mock('@/lib/db', () => ({ getReadPool: m.readPool, getPool: m.pool, sql: {} }));
vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth')>()),
  getUserFromRequest: () => m.user(),
}));
vi.mock('@/server/accessControl', () => ({ canViewModuleFor: m.view, requirePrincipalAction: m.action }));
vi.mock('@/lib/preopen/flag', () => ({ preopenQcEnabled: m.flag }));
vi.mock('./schema', () => ({ hasPreopenQcSchema: m.schema }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.limit }));

import { AuthError } from '@/lib/auth';
import { PREOPEN_VIEW_ROLES } from '@/lib/preopen/permissions';
import { PreopenError } from './errors';
import { actorOf, errorResponse, fail, invalid, jsonBody, ok, preopenRoute, preopenSurfaceOn } from './http';

const URL_ = 'http://localhost/api/pre-open';
const USER = { userId: 7, email: 'cce@gb.com', fullName: 'Cee Cee', role: 'cce', roles: ['cce'], branchId: null };
const READ_POOL = { tag: 'read' };

const get = () => new NextRequest(URL_);
const post = (headers: Record<string, string> = {}) => new NextRequest(URL_, {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: 'http://localhost', host: 'localhost', ...headers },
  body: JSON.stringify({ a: 1 }),
});
const handler = vi.fn(async () => ok({ done: true }));
const body = async (res: Response) => res.json();

beforeEach(() => {
  vi.clearAllMocks();
  m.user.mockResolvedValue(USER);
  m.flag.mockReturnValue(true);
  m.readPool.mockResolvedValue(READ_POOL);
  m.schema.mockResolvedValue(true);
  m.view.mockResolvedValue(true);
  m.action.mockResolvedValue(USER);
  m.limit.mockResolvedValue({ allowed: true, resetIn: 0 });
});

describe('preopenSurfaceOn', () => {
  it('flag off → false without touching any pool or the schema probe', async () => {
    m.flag.mockReturnValue(false);
    expect(await preopenSurfaceOn()).toBe(false);
    expect(m.readPool).not.toHaveBeenCalled();
    expect(m.pool).not.toHaveBeenCalled();
    expect(m.schema).not.toHaveBeenCalled();
  });

  it('flag on → the schema probe on the read pool decides', async () => {
    expect(await preopenSurfaceOn()).toBe(true);
    expect(m.schema).toHaveBeenCalledWith(READ_POOL);
    m.schema.mockResolvedValue(false);
    expect(await preopenSurfaceOn()).toBe(false);
    expect(m.pool).not.toHaveBeenCalled();
  });
});

describe('preopenRoute guard order', () => {
  it('write: cross-origin → 403 before the session is read', async () => {
    const res = await preopenRoute(post({ origin: 'http://evil.example' }), 'x', { actions: [], write: true }, handler);
    expect(res.status).toBe(403);
    expect(m.user).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });

  it('write: non-JSON body → 415', async () => {
    const res = await preopenRoute(post({ 'content-type': 'text/plain' }), 'x', { actions: [], write: true }, handler);
    expect(res.status).toBe(415);
    expect(m.user).not.toHaveBeenCalled();
  });

  it('no session → 401 before the flag or any pool', async () => {
    m.user.mockResolvedValue(null);
    const res = await preopenRoute(get(), 'x', { actions: [] }, handler);
    expect(res.status).toBe(401);
    expect(m.flag).not.toHaveBeenCalled();
    expect(m.readPool).not.toHaveBeenCalled();
  });

  it('flag off → 404 Not found, no pool touched, no permission lookup', async () => {
    m.flag.mockReturnValue(false);
    const res = await preopenRoute(post(), 'x', { actions: ['preopen:manage-actions'], write: true }, handler);
    expect(res.status).toBe(404);
    expect(await body(res)).toEqual({ success: false, error: 'Not found' });
    expect(m.readPool).not.toHaveBeenCalled();
    expect(m.pool).not.toHaveBeenCalled();
    expect(m.view).not.toHaveBeenCalled();
    expect(m.action).not.toHaveBeenCalled();
    expect(m.limit).not.toHaveBeenCalled();
  });

  it('schema absent → 404', async () => {
    m.schema.mockResolvedValue(false);
    const res = await preopenRoute(get(), 'x', { actions: [] }, handler);
    expect(res.status).toBe(404);
    expect(m.view).not.toHaveBeenCalled();
  });

  it('no actions → module view on pre-open with the view roles as legacy fallback', async () => {
    const res = await preopenRoute(get(), 'x', { actions: [] }, handler);
    expect(res.status).toBe(200);
    expect(m.view).toHaveBeenCalledWith(USER, 'pre-open', { legacyRoles: ['super_admin', ...PREOPEN_VIEW_ROLES] });
    expect(m.action).not.toHaveBeenCalled();
    expect(handler).toHaveBeenCalledWith(USER);
  });

  it('no actions and no module view → 403', async () => {
    m.view.mockResolvedValue(false);
    const res = await preopenRoute(get(), 'x', { actions: [] }, handler);
    expect(res.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it('actions → passes on any one, with the per-action legacy roles', async () => {
    m.action
      .mockRejectedValueOnce(new AuthError('Insufficient permissions', 403))
      .mockResolvedValueOnce(USER);
    const res = await preopenRoute(get(), 'x', { actions: ['preopen:qc-sign', 'preopen:manage-actions'] }, handler);
    expect(res.status).toBe(200);
    expect(m.action).toHaveBeenNthCalledWith(1, USER, 'pre-open', 'preopen:qc-sign', { legacyRoles: ['super_admin', 'qc_lead'] });
    expect(m.action).toHaveBeenNthCalledWith(2, USER, 'pre-open', 'preopen:manage-actions', {
      legacyRoles: ['super_admin', 'cce', 'admin_team'],
    });
    expect(m.view).not.toHaveBeenCalled();
  });

  it('actions → none held → 403', async () => {
    m.action.mockRejectedValue(new AuthError('Insufficient permissions', 403));
    const res = await preopenRoute(get(), 'x', { actions: ['preopen:qc-sign', 'preopen:override'] }, handler);
    expect(res.status).toBe(403);
    expect(m.action).toHaveBeenCalledTimes(2);
    expect(handler).not.toHaveBeenCalled();
  });

  it('a non-auth failure in the permission lookup is a logged 500', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.action.mockRejectedValue(new Error('db down: secret'));
    const res = await preopenRoute(get(), 'x', { actions: ['preopen:qc-sign'] }, handler);
    expect(res.status).toBe(500);
    expect(JSON.stringify(await body(res))).not.toContain('secret');
    spy.mockRestore();
  });

  it('write: rate limited per user → 429 with Retry-After', async () => {
    m.limit.mockResolvedValue({ allowed: false, resetIn: 12_300 });
    const res = await preopenRoute(post(), 'x', { actions: ['preopen:manage-actions'], write: true }, handler);
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('13');
    expect((await body(res)).code).toBe('RATE_LIMITED');
    expect(m.limit).toHaveBeenCalledWith('preopen-write:7', { max: 60, windowMs: 60_000 });
    expect(handler).not.toHaveBeenCalled();
  });

  it('reads are not rate limited', async () => {
    await preopenRoute(get(), 'x', { actions: [] }, handler);
    expect(m.limit).not.toHaveBeenCalled();
  });

  it('write passing every guard runs the handler', async () => {
    const res = await preopenRoute(post(), 'x', { actions: ['preopen:manage-actions'], write: true }, handler);
    expect(res.status).toBe(200);
    expect(await body(res)).toEqual({ success: true, data: { done: true } });
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('a handler PreopenError maps to its status and code', async () => {
    const res = await preopenRoute(get(), 'x', { actions: [] }, async () => {
      throw new PreopenError('WORKSHOP_ACTIVE', 'A workshop job is active', undefined, { jobId: 'J1' });
    });
    expect(res.status).toBe(409);
    expect(await body(res)).toEqual({ success: false, error: 'A workshop job is active', jobId: 'J1', code: 'WORKSHOP_ACTIVE' });
  });
});

describe('errorResponse', () => {
  it('PreopenError with issues', async () => {
    const res = errorResponse(new PreopenError('INVALID', 'Bad', [{ path: 'label', message: 'Required' }]), 'x');
    expect(res.status).toBe(400);
    expect(await body(res)).toEqual({ success: false, error: 'Bad', code: 'INVALID', issues: [{ path: 'label', message: 'Required' }] });
  });

  it('PreopenError without issues has no issues key', async () => {
    const json = await body(errorResponse(new PreopenError('CONFLICT', 'Stale'), 'x'));
    expect(json).toEqual({ success: false, error: 'Stale', code: 'CONFLICT' });
  });

  it('AuthError passes through', async () => {
    const res = errorResponse(new AuthError('Insufficient permissions', 403), 'x');
    expect(res.status).toBe(403);
    expect(await body(res)).toEqual({ success: false, error: 'Insufficient permissions' });
  });

  it('anything else → a logged 500 that never echoes the message', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = errorResponse(new Error('Login failed for user ReadUser'), 'list');
    expect(res.status).toBe(500);
    const json = await body(res);
    expect(JSON.stringify(json)).not.toContain('ReadUser');
    expect(spy).toHaveBeenCalledWith('[preopen] list failed:', expect.any(Error));
    spy.mockRestore();
  });
});

describe('helpers', () => {
  it('ok / fail are no-store envelopes', async () => {
    const created = ok({ id: 1 }, 201);
    expect(created.status).toBe(201);
    expect(created.headers.get('Cache-Control')).toBe('no-store');
    expect(await body(fail(400, 'No', { code: 'X' }))).toEqual({ success: false, error: 'No', code: 'X' });
  });

  it('invalid maps zod-like issues to a 400 INVALID', async () => {
    const res = invalid([{ path: ['actions', 0, 'label'], message: 'Too long' }]);
    expect(res.status).toBe(400);
    expect(await body(res)).toEqual({
      success: false, error: 'Too long', code: 'INVALID', issues: [{ path: 'actions.0.label', message: 'Too long' }],
    });
    expect((await body(invalid([]))).error).toBe('Invalid request');
  });

  it('jsonBody never throws', async () => {
    expect(await jsonBody(post())).toEqual({ a: 1 });
    const bad = new NextRequest(URL_, { method: 'POST', body: '{not json' });
    expect(await jsonBody(bad)).toBeNull();
  });

  it('actorOf keeps only id, email and name', () => {
    expect(actorOf(USER as never)).toEqual({ userId: 7, email: 'cce@gb.com', fullName: 'Cee Cee' });
  });

  it('handler responses pass through untouched', async () => {
    const raw = new NextResponse('pdf', { status: 200, headers: { 'content-type': 'application/pdf' } });
    const res = await preopenRoute(get(), 'x', { actions: [] }, async () => raw);
    expect(res).toBe(raw);
  });
});
