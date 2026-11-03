import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { passwordProblems } from '@/lib/vendorPortal/password';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  class VendorUserError extends Error {
    constructor(message: string, public readonly status: number) {
      super(message);
    }
  }
  return {
    AuthError,
    VendorUserError,
    requireModuleAction: vi.fn(),
    hasVendorPortalSchema: vi.fn(),
    findActiveWorkshopVendor: vi.fn(),
    findVendorUserOfVendor: vi.fn(),
    listVendorUsers: vi.fn(),
    createVendorUser: vi.fn(),
    resetVendorPassword: vi.fn(),
    setVendorUserActive: vi.fn(),
    logActionAudit: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({})) }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/server/vendorPortal/schema', () => ({ hasVendorPortalSchema: m.hasVendorPortalSchema }));
vi.mock('@/server/vendorPortal/users', () => ({
  VendorUserError: m.VendorUserError,
  normaliseUsername: (s: string) => s.trim().toLowerCase(),
  listVendorUsers: m.listVendorUsers,
  createVendorUser: m.createVendorUser,
  resetVendorPassword: m.resetVendorPassword,
  setVendorUserActive: m.setVendorUserActive,
}));
vi.mock('@/server/vendorPortal/adminUsers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/vendorPortal/adminUsers')>();
  return {
    generateTempPassword: actual.generateTempPassword,
    findActiveWorkshopVendor: m.findActiveWorkshopVendor,
    findVendorUserOfVendor: m.findVendorUserOfVendor,
  };
});

import { GET, POST } from './route';
import { PATCH } from './[userId]/route';

const STAFF = { userId: 7, email: 'admin@gb.com', role: 'admin_team', fullName: 'Admin' };
const params = Promise.resolve({ id: 'vnd_1' });
const userParams = Promise.resolve({ id: 'vnd_1', userId: 'vu_1' });

function req(method: string, body?: unknown, headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost/api/workshop/vendors/vnd_1/users', {
    method,
    headers: { 'content-type': 'application/json', origin: 'http://localhost', host: 'localhost', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue(STAFF);
  m.hasVendorPortalSchema.mockResolvedValue(true);
  m.findActiveWorkshopVendor.mockResolvedValue({ id: 'vnd_1', name: 'Ace Motors' });
  m.findVendorUserOfVendor.mockResolvedValue({ id: 'vu_1', username: 'sam@ace.sg', displayName: 'Sam' });
  m.listVendorUsers.mockResolvedValue([{ id: 'vu_1', username: 'sam@ace.sg' }]);
  m.createVendorUser.mockResolvedValue({ id: 'vu_new' });
});

describe('vendor portal users API — guards', () => {
  it('403 without the manage-users action', async () => {
    m.requireModuleAction.mockRejectedValue(new m.AuthError('Insufficient permissions', 403));
    const res = await GET(req('GET'), { params });
    expect(res.status).toBe(403);
    expect(m.requireModuleAction).toHaveBeenCalledWith(expect.anything(), 'workshop', 'vendors:manage-users', {
      legacyRoles: ['super_admin', 'admin_team'],
    });
    expect(m.listVendorUsers).not.toHaveBeenCalled();
  });

  it('503 when the vendor portal schema is missing', async () => {
    m.hasVendorPortalSchema.mockResolvedValue(false);
    const res = await POST(req('POST', { username: 'a@b.sg', displayName: 'Al' }), { params });
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe('Vendor portal database not set up');
  });

  it('404 for a non-workshop (e.g. TOW) or inactive vendor', async () => {
    m.findActiveWorkshopVendor.mockResolvedValue(null);
    const res = await GET(req('GET'), { params });
    expect(res.status).toBe(404);
  });

  it('404 for a user of another vendor', async () => {
    m.findVendorUserOfVendor.mockResolvedValue(null);
    const res = await PATCH(req('PATCH', { action: 'reset' }), { params: userParams });
    expect(res.status).toBe(404);
    expect(m.findVendorUserOfVendor).toHaveBeenCalledWith('vu_1', 'vnd_1');
    expect(m.resetVendorPassword).not.toHaveBeenCalled();
  });

  it.each([
    ['POST', { username: 'a@b.sg', displayName: 'Al' }],
    ['PATCH', { action: 'reset' }],
  ])('%s with a foreign Origin → 403 before any work', async (method, body) => {
    const r = req(method, body, { origin: 'https://evil.example' });
    const res = method === 'POST' ? await POST(r, { params }) : await PATCH(r, { params: userParams });
    expect(res.status).toBe(403);
    expect(m.requireModuleAction).not.toHaveBeenCalled();
    expect(m.createVendorUser).not.toHaveBeenCalled();
    expect(m.resetVendorPassword).not.toHaveBeenCalled();
  });

  it('sets Cache-Control: no-store', async () => {
    const res = await GET(req('GET'), { params });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
});

describe('POST create', () => {
  it('creates with a policy-passing temp password and returns it once', async () => {
    const res = await POST(req('POST', { username: ' Sam@Ace.SG ', displayName: ' Sam Tan ' }), { params });
    expect(res.status).toBe(201);
    const body = await res.json();
    const arg = m.createVendorUser.mock.calls[0][0];
    expect(arg).toMatchObject({ vendorId: 'vnd_1', username: 'sam@ace.sg', displayName: 'Sam Tan', email: 'sam@ace.sg', createdBy: 7 });
    expect(arg.tempPassword.length).toBeGreaterThanOrEqual(16);
    expect(passwordProblems(arg.tempPassword, 'sam@ace.sg')).toEqual([]);
    expect(body.data.tempPassword).toBe(arg.tempPassword);
    expect(body.data.user).toMatchObject({ id: 'vu_new', mustChangePassword: true, active: true });
    expect(m.logActionAudit).toHaveBeenCalledWith(STAFF, expect.objectContaining({ fieldName: 'VENDOR_USER_CREATE', recordId: 'vu_new' }));
    expect(JSON.stringify(m.logActionAudit.mock.calls)).not.toContain(arg.tempPassword);
  });

  it('400 on a bad body', async () => {
    const res = await POST(req('POST', { username: 'not-an-email', displayName: 'S' }), { params });
    expect(res.status).toBe(400);
    expect(m.createVendorUser).not.toHaveBeenCalled();
  });

  it('maps VendorUserError status (duplicate username → 409)', async () => {
    m.createVendorUser.mockRejectedValue(new m.VendorUserError('Username already exists', 409));
    const res = await POST(req('POST', { username: 'a@b.sg', displayName: 'Al' }), { params });
    expect(res.status).toBe(409);
  });

  it('unexpected errors → generic 500', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.createVendorUser.mockRejectedValue(new Error('db down'));
    const res = await POST(req('POST', { username: 'a@b.sg', displayName: 'Al' }), { params });
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('Failed to create vendor user');
    spy.mockRestore();
  });
});

describe('PATCH user', () => {
  it('reset calls resetVendorPassword and returns the temp password', async () => {
    const res = await PATCH(req('PATCH', { action: 'reset' }), { params: userParams });
    expect(res.status).toBe(200);
    const [id, pw] = m.resetVendorPassword.mock.calls[0];
    expect(id).toBe('vu_1');
    expect(passwordProblems(pw, 'sam@ace.sg')).toEqual([]);
    expect((await res.json()).data.tempPassword).toBe(pw);
    expect(m.logActionAudit).toHaveBeenCalledWith(STAFF, expect.objectContaining({ fieldName: 'VENDOR_USER_RESET' }));
  });

  it.each([
    ['deactivate', false, 'VENDOR_USER_DEACTIVATE'],
    ['activate', true, 'VENDOR_USER_ACTIVATE'],
  ])('%s calls setVendorUserActive(%s)', async (action, active, event) => {
    const res = await PATCH(req('PATCH', { action }), { params: userParams });
    expect(res.status).toBe(200);
    expect(m.setVendorUserActive).toHaveBeenCalledWith('vu_1', active);
    expect(m.logActionAudit).toHaveBeenCalledWith(STAFF, expect.objectContaining({ fieldName: event }));
  });

  it('400 on an unknown action', async () => {
    const res = await PATCH(req('PATCH', { action: 'delete' }), { params: userParams });
    expect(res.status).toBe(400);
  });
});
