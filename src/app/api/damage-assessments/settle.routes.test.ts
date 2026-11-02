import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(), flag: vi.fn(), schema: vi.fn(), limit: vi.fn(), mailer: vi.fn(),
  sign: vi.fn(), send: vi.fn(), outcome: vi.fn(), status: vi.fn(), workshop: vi.fn(), header: vi.fn(), readPdf: vi.fn(),
  denyModule: new Set<string>(),
}));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({})), getPool: vi.fn(async () => ({ request: () => ({}) })), sql: {} }));
vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth')>()),
  getUserFromRequest: () => m.user(),
}));
vi.mock('@/server/accessControl', async () => {
  const { AuthError } = await import('@/lib/auth');
  return {
    requirePrincipalAction: async (user: { roles: string[] }, module: string, action: string, opts: { legacyRoles?: string[] }) => {
      if (m.denyModule.has(`${module}:${action}`)) throw new AuthError('Insufficient permissions', 403);
      if (!user.roles.some((r) => opts.legacyRoles?.includes(r))) throw new AuthError('Insufficient permissions', 403);
      return user;
    },
  };
});
vi.mock('@/lib/damageBilling/flag', () => ({ damageBillingEnabled: m.flag }));
vi.mock('@/server/damageBilling/schema', () => ({ hasDamageBillingSchema: m.schema }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.limit }));
vi.mock('@/lib/mailer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/mailer')>()),
  getMailerStatus: () => ({ enabled: m.mailer() }),
}));
vi.mock('@/server/damageBilling/settle', () => ({ signAssessment: m.sign, sendSettlement: m.send, recordOutcome: m.outcome }));
vi.mock('@/server/damageBilling/vehicleFollowUp', () => ({ confirmVehicleStatus: m.status, startWorkshopJob: m.workshop }));
vi.mock('@/server/damageBilling/assessmentRows', () => ({ readHeader: m.header }));
vi.mock('@/server/damageBilling/settlementPdf', () => ({ readSettlementPdf: m.readPdf }));

import { MailAttachmentTooLarge } from '@/lib/mailer';
import { DamageBillingError } from '@/server/damageBilling/errors';
import { POST as SIGN } from './[id]/sign/route';
import { POST as SEND } from './[id]/send/route';
import { POST as OUTCOME } from './[id]/outcome/route';
import { POST as STATUS } from './[id]/vehicle-status/route';
import { POST as WORKSHOP } from './[id]/workshop/route';
import { GET as PDF } from './[id]/pdf/route';

const BASE = 'http://localhost/api/damage-assessments';
const ID = '33333333-3333-4333-8333-333333333333';
const RV = '0x00000000000007D1';
const as = (role: string) => m.user.mockResolvedValue({ userId: 5, email: `${role}@gb.com`, role, roles: [role], branchId: null });
const params = (id = ID) => ({ params: Promise.resolve({ id }) });
const write = (path: string, body: unknown, headers: Record<string, string> = {}) => new NextRequest(`${BASE}/${ID}/${path}`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: 'http://localhost', host: 'localhost', ...headers },
  body: JSON.stringify(body),
});

const BODIES = {
  sign: { rowVersion: RV },
  send: { rowVersion: RV, to: ['ops@acme.sg'], cc: ['fin@acme.sg'], message: 'Thanks' },
  outcome: { rowVersion: RV, outcome: 'WAIVED', note: 'Goodwill' },
  status: { rowVersion: RV, status: 'Pending Repair' },
  workshop: { rowVersion: RV, workshopName: 'Bodyshop A' },
};
type Call = () => Promise<Response>;
const ROUTES: Record<string, Call> = {
  sign: () => SIGN(write('sign', BODIES.sign), params()),
  send: () => SEND(write('send', BODIES.send), params()),
  outcome: () => OUTCOME(write('outcome', BODIES.outcome), params()),
  status: () => STATUS(write('vehicle-status', BODIES.status), params()),
  workshop: () => WORKSHOP(write('workshop', BODIES.workshop), params()),
  pdf: () => PDF(new NextRequest(`${BASE}/${ID}/pdf`), params()),
};

beforeEach(() => {
  vi.clearAllMocks();
  m.denyModule.clear();
  m.flag.mockReturnValue(true);
  m.schema.mockResolvedValue(true);
  m.limit.mockResolvedValue({ allowed: true, resetIn: 0 });
  m.mailer.mockReturnValue(true);
  for (const fn of [m.sign, m.send, m.outcome, m.status]) fn.mockResolvedValue({ id: ID });
  m.workshop.mockResolvedValue({ assessment: { id: ID }, workshopJobId: 'w1', vendor: null });
  m.header.mockResolvedValue({ id: ID, ref: 'DMG-2026-00007', pdfUrl: `/uploads/damage-settlements/${ID}/x.pdf` });
  m.readPdf.mockResolvedValue(Buffer.from('%PDF-1.7'));
});

describe('permission matrix', () => {
  // [route, cce, admin_team, manager, ccr, super_admin]
  const MATRIX: [string, number, number, number, number, number][] = [
    ['sign', 200, 403, 403, 403, 200],
    ['send', 200, 403, 403, 403, 200],
    ['outcome', 200, 200, 403, 403, 200],
    ['status', 200, 200, 403, 403, 200],
    ['workshop', 201, 403, 403, 403, 201], // admin_team holds damage:assess but not workshop check-in
    ['pdf', 200, 200, 403, 403, 200],
  ];
  const ROLES = ['cce', 'admin_team', 'manager', 'ccr', 'super_admin'];
  it.each(MATRIX)('%s', async (route, ...expected) => {
    for (const [i, role] of ROLES.entries()) {
      as(role);
      expect([role, (await ROUTES[route]()).status]).toEqual([role, expected[i]]);
    }
  });

  it('unauthenticated → 401; flag off → 404 with nothing touched', async () => {
    m.user.mockResolvedValue(null);
    for (const call of Object.values(ROUTES)) expect((await call()).status).toBe(401);
    as('super_admin');
    m.flag.mockReturnValue(false);
    for (const call of Object.values(ROUTES)) expect((await call()).status).toBe(404);
    for (const fn of [m.sign, m.send, m.outcome, m.status, m.workshop, m.readPdf]) expect(fn).not.toHaveBeenCalled();
  });

  it('writes refuse cross-origin and non-JSON before auth', async () => {
    as('cce');
    expect((await SIGN(write('sign', BODIES.sign, { origin: 'https://evil.example' }), params())).status).toBe(403);
    expect((await SEND(write('send', BODIES.send, { 'content-type': 'text/plain' }), params())).status).toBe(415);
    expect(m.user).not.toHaveBeenCalled();
  });
});

describe('send', () => {
  it('passes the parsed body; 20/hour per user', async () => {
    as('cce');
    expect((await ROUTES.send()).status).toBe(200);
    expect(m.send).toHaveBeenCalledWith(expect.anything(), ID, { ...BODIES.send }, expect.objectContaining({ userId: 5 }));
    expect(m.limit).toHaveBeenCalledWith('damage-send:5', { max: 20, windowMs: 3_600_000 });
  });

  it.each([
    [{ rowVersion: RV, to: [] }],
    [{ rowVersion: RV, to: ['not-an-email'] }],
    [{ rowVersion: RV, to: Array.from({ length: 6 }, (_, i) => `a${i}@x.sg`) }],
    [{ rowVersion: RV, to: ['a@x.sg'], cc: Array.from({ length: 6 }, (_, i) => `c${i}@x.sg`) }],
    [{ rowVersion: RV, to: ['a@x.sg'], message: 'x'.repeat(2001) }],
    [{ rowVersion: 'stale', to: ['a@x.sg'] }],
  ])('bad body → 400', async (body) => {
    as('cce');
    expect((await SEND(write('send', body), params())).status).toBe(400);
    expect(m.send).not.toHaveBeenCalled();
  });

  it('rate limited → 429; mailer off → 503; attachment too large → 413', async () => {
    as('cce');
    m.limit.mockResolvedValueOnce({ allowed: false, resetIn: 1000 });
    expect((await ROUTES.send()).status).toBe(429);
    m.mailer.mockReturnValueOnce(false);
    expect((await ROUTES.send()).status).toBe(503);
    m.send.mockRejectedValueOnce(new MailAttachmentTooLarge());
    expect((await ROUTES.send()).status).toBe(413);
    expect(m.send).toHaveBeenCalledTimes(1);
  });

  it('email sent but not recorded → 500 with a retry code, internals not echoed', async () => {
    as('cce');
    m.send.mockRejectedValue(new DamageBillingError('SEND_NOT_RECORDED', 'The email went out but the charge was not recorded'));
    const res = await ROUTES.send();
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ code: 'SEND_NOT_RECORDED' });
  });
});

describe('sign / outcome / follow-ups', () => {
  it.each([
    ['CONFLICT', 409], ['BAD_STATUS', 409], ['PRICE_NEEDED', 409], ['NOT_SIGNED', 409],
  ] as const)('store %s → %i', async (code, status) => {
    as('cce');
    m.sign.mockRejectedValueOnce(new DamageBillingError(code, 'nope'));
    const res = await ROUTES.sign();
    expect(res.status).toBe(status);
    expect((await res.json()).code).toBe(code);
  });

  it('outcome: DISPUTED / WAIVED need a note; ACCEPTED does not; unknown outcome → 400', async () => {
    as('cce');
    for (const outcome of ['DISPUTED', 'WAIVED']) {
      expect((await OUTCOME(write('outcome', { rowVersion: RV, outcome, note: ' ' }), params())).status).toBe(400);
    }
    expect((await OUTCOME(write('outcome', { rowVersion: RV, outcome: 'PAID', note: 'x' }), params())).status).toBe(400);
    expect((await OUTCOME(write('outcome', { rowVersion: RV, outcome: 'ACCEPTED' }), params())).status).toBe(200);
    expect(m.outcome).toHaveBeenCalledWith(expect.anything(), ID, { rowVersion: RV, outcome: 'ACCEPTED', note: '' }, expect.anything());
  });

  it('vehicle status: only Available / Pending Repair', async () => {
    as('cce');
    expect((await STATUS(write('vehicle-status', { rowVersion: RV, status: 'Workshop' }), params())).status).toBe(400);
  });

  it('workshop: a vendor also needs workshop status-change; an active job surfaces its id', async () => {
    as('cce');
    m.denyModule.add('workshop:status-change');
    expect((await WORKSHOP(write('workshop', { ...BODIES.workshop, vendorId: 'v1' }), params())).status).toBe(403);
    expect((await ROUTES.workshop()).status).toBe(201);
    m.workshop.mockRejectedValueOnce(new DamageBillingError('WORKSHOP_ACTIVE', 'already active', undefined, { workshopJobId: 'w9' }));
    const res = await ROUTES.workshop();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'WORKSHOP_ACTIVE', workshopJobId: 'w9' });
  });

  it('a non-uuid id is 404 before any store call', async () => {
    as('cce');
    expect((await SIGN(write('sign', BODIES.sign), params('x'))).status).toBe(404);
    expect(m.sign).not.toHaveBeenCalled();
  });
});

describe('pdf', () => {
  it('serves the private PDF inline, no-store', async () => {
    as('cce');
    const res = await ROUTES.pdf();
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(res.headers.get('Content-Disposition')).toContain('DMG-2026-00007.pdf');
  });

  it('not signed / file missing → 404', async () => {
    as('cce');
    m.header.mockResolvedValueOnce({ id: ID, ref: 'R', pdfUrl: null });
    expect((await ROUTES.pdf()).status).toBe(404);
    m.readPdf.mockResolvedValueOnce(null);
    expect((await ROUTES.pdf()).status).toBe(404);
  });
});
