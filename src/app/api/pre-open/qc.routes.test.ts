import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(), flag: vi.fn(), schema: vi.fn(), limit: vi.fn(), readPool: vi.fn(), pool: vi.fn(),
  sign: vi.fn(), fail: vi.fn(), readHeader: vi.fn(), readPdf: vi.fn(),
}));
vi.mock('@/lib/db', () => ({ getReadPool: m.readPool, getPool: m.pool, sql: {} }));
vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth')>()),
  getUserFromRequest: () => m.user(),
}));
vi.mock('@/server/accessControl', async () => {
  const { AuthError } = await import('@/lib/auth');
  type Opts = { legacyRoles?: readonly string[] };
  type User = { roles: string[] };
  const legacy = (user: User, opts: Opts) => user.roles.some((r) => opts.legacyRoles?.includes(r));
  return {
    canViewModuleFor: async (user: User, _module: string, opts: Opts) => legacy(user, opts),
    requirePrincipalAction: async (user: User, _module: string, _action: string, opts: Opts) => {
      if (!legacy(user, opts)) throw new AuthError('Insufficient permissions', 403);
      return user;
    },
  };
});
vi.mock('@/lib/preopen/flag', () => ({ preopenQcEnabled: m.flag }));
vi.mock('@/server/preopen/schema', () => ({ hasPreopenQcSchema: m.schema }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.limit }));
vi.mock('@/server/preopen/qc', () => ({ signQc: m.sign, failQc: m.fail }));
vi.mock('@/server/preopen/rows', () => ({ readHeader: m.readHeader }));
vi.mock('@/server/preopen/qcPdfStore', () => ({ readQcPdf: m.readPdf }));

import { PreopenError } from '@/server/preopen/errors';
import { GET } from './[id]/pdf/route';
import { POST } from './[id]/qc/route';

const ID = '33333333-3333-4333-8333-333333333333';
const RV = '0x00000000000007D1';
const PDF_URL = `/uploads/preopen-qc/${ID}/0b7c2f4e-1111-4222-8333-444455556666.pdf`;
const WRITE_POOL = { tag: 'write', request: () => ({ tag: 'request' }) };
const DETAIL = { id: ID, rowVersion: '0x00000000000007D2', status: 'QC_PASSED' };
const PASS = { outcome: 'PASS', rowVersion: RV };
const FAIL = { outcome: 'FAIL', rowVersion: RV, note: 'Spare tyre still flat', actions: [{ category: 'TYRES', label: 'Inflate spare' }] };

const as = (role: string) =>
  m.user.mockResolvedValue({ userId: 5, email: `${role}@gb.com`, fullName: `The ${role}`, role, roles: [role], branchId: null });

const post = (body: unknown = PASS, id = ID) => POST(new NextRequest(`http://localhost/api/pre-open/${id}/qc`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: 'http://localhost', host: 'localhost' },
  body: JSON.stringify(body),
}), { params: Promise.resolve({ id }) });

const get = (id = ID) => GET(new NextRequest(`http://localhost/api/pre-open/${id}/pdf`), { params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  m.flag.mockReturnValue(true);
  m.schema.mockResolvedValue(true);
  m.readPool.mockResolvedValue({ tag: 'read' });
  m.pool.mockResolvedValue(WRITE_POOL);
  m.limit.mockResolvedValue({ allowed: true, resetIn: 0 });
  m.sign.mockResolvedValue(DETAIL);
  m.fail.mockResolvedValue({ ...DETAIL, status: 'QC_FAILED' });
  m.readHeader.mockResolvedValue({ id: ID, ref: 'POC-2026-00012', qcPdfUrl: PDF_URL });
  m.readPdf.mockResolvedValue(Buffer.from('%PDF-1.7 test'));
  as('qc_lead');
});

describe('POST /api/pre-open/[id]/qc', () => {
  it('a qc_lead signs off (PASS): 200 with the fresh detail, on the write pool, as the caller', async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual(DETAIL);
    expect(m.sign).toHaveBeenCalledWith(WRITE_POOL, ID, PASS, expect.objectContaining({ userId: 5, email: 'qc_lead@gb.com', fullName: 'The qc_lead' }));
    expect(m.fail).not.toHaveBeenCalled();
    expect(res.headers.get('cache-control')).toMatch(/no-store/);
  });

  it('a qc_lead fails the check (FAIL) with the note and QC actions', async () => {
    const res = await post(FAIL);
    expect(res.status).toBe(200);
    expect(m.fail).toHaveBeenCalledWith(WRITE_POOL, ID, FAIL, expect.objectContaining({ userId: 5 }));
    expect(m.sign).not.toHaveBeenCalled();
  });

  it('needs preopen:qc-sign (sensitive): a cce or a manager without the grant → 403; super_admin passes', async () => {
    for (const role of ['cce', 'manager', 'admin_team']) {
      as(role);
      expect((await post()).status).toBe(403);
    }
    expect(m.sign).not.toHaveBeenCalled();
    as('super_admin');
    expect((await post()).status).toBe(200);
  });

  it('maps the service errors: CONFLICT / BAD_STATUS / SELF_VERIFY → 409 with the code', async () => {
    m.sign.mockRejectedValueOnce(new PreopenError('BAD_STATUS', '1 actions not verified'));
    const res = await post();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ success: false, error: '1 actions not verified', code: 'BAD_STATUS' });
    m.sign.mockRejectedValueOnce(new PreopenError('SELF_VERIFY', 'Another QC Lead must verify an action you completed'));
    expect(await (await post()).json()).toMatchObject({ code: 'SELF_VERIFY' });
    m.sign.mockRejectedValueOnce(new PreopenError('CONFLICT', 'reload'));
    expect((await post()).status).toBe(409);
  });

  it('refuses a bad body (400) or a bad id (404) before the service', async () => {
    expect((await post({ ...PASS, extra: 1 })).status).toBe(400);
    expect((await post({ outcome: 'MAYBE', rowVersion: RV })).status).toBe(400);
    expect((await post({ ...FAIL, note: 'short' })).status).toBe(400);
    expect((await post({ ...FAIL, actions: [] })).status).toBe(400);
    expect((await post({ outcome: 'PASS' })).status).toBe(400);
    expect((await post(PASS, 'not-a-uuid')).status).toBe(404);
    expect(m.sign).not.toHaveBeenCalled();
    expect(m.fail).not.toHaveBeenCalled();
  });

  it('flag off → 404, no pool opened; schema absent → 404', async () => {
    m.flag.mockReturnValue(false);
    expect((await post()).status).toBe(404);
    expect(m.readPool).not.toHaveBeenCalled();
    expect(m.pool).not.toHaveBeenCalled();
    m.flag.mockReturnValue(true);
    m.schema.mockResolvedValue(false);
    expect((await post()).status).toBe(404);
    expect(m.sign).not.toHaveBeenCalled();
  });
});

describe('GET /api/pre-open/[id]/pdf', () => {
  it('any pre-open viewer gets the PDF inline, private, no-store; the header is read on the write pool', async () => {
    as('cce');
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toBe('inline; filename="POC-2026-00012.pdf"');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe('%PDF-1.7 test');
    expect(m.pool).toHaveBeenCalled();
    expect(m.readHeader).toHaveBeenCalledWith(expect.any(Function), ID);
    expect(m.readPdf).toHaveBeenCalledWith(ID, PDF_URL);
  });

  it('a role without module view → 403, nothing read', async () => {
    as('driver');
    expect((await get()).status).toBe(403);
    expect(m.readHeader).not.toHaveBeenCalled();
  });

  it('404s: unknown check, NOT_SIGNED, PDF_MISSING, bad id', async () => {
    m.readHeader.mockResolvedValueOnce(null);
    expect((await get()).status).toBe(404);
    m.readHeader.mockResolvedValueOnce({ id: ID, ref: 'POC-2026-00012', qcPdfUrl: null });
    let res = await get();
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: 'NOT_SIGNED' });
    m.readPdf.mockResolvedValueOnce(null);
    res = await get();
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: 'PDF_MISSING' });
    expect((await get('not-a-uuid')).status).toBe(404);
  });

  it('flag off → 404 with no pool opened', async () => {
    m.flag.mockReturnValue(false);
    expect((await get()).status).toBe(404);
    expect(m.readPool).not.toHaveBeenCalled();
    expect(m.pool).not.toHaveBeenCalled();
    expect(m.readHeader).not.toHaveBeenCalled();
  });
});
